import logging
import os
from datetime import datetime, timedelta, timezone
from html import escape

import httpx
from sqlalchemy import delete, select, update

from backend.database import SessionLocal
from backend.email_service import send_email
from backend.models import (
    EmergencyContact, EmergencyDelivery, LoginChallenge, Notification, PendingRegistration,
    PushSubscription, User, UserPreferences,
)
from backend.rate_limiter import cleanup_expired_rate_limits


logger = logging.getLogger(__name__)
EXPO_SEND = "https://exp.host/--/api/v2/push/send"


def cleanup_expired_auth_records() -> None:
    cleanup_expired_rate_limits()
    with SessionLocal() as db:
        now = datetime.now(timezone.utc)
        db.execute(delete(LoginChallenge).where(LoginChallenge.expires_at <= now))
        db.execute(delete(PendingRegistration).where(PendingRegistration.expires_at <= now))
        stale = now - timedelta(minutes=2)
        db.execute(update(Notification).where(
            Notification.push_status == "sending", Notification.push_started_at < stale,
        ).values(push_status="unknown"))
        db.execute(update(EmergencyDelivery).where(
            EmergencyDelivery.status == "sending", EmergencyDelivery.started_at < stale,
        ).values(status="unknown"))
        db.commit()


def deliver_push() -> None:
    if os.getenv("EXPO_PUSH_ENABLED") != "1":
        return
    with SessionLocal() as db:
        notification = db.scalar(select(Notification).where(Notification.push_status == "queued").order_by(
            Notification.id,
        ).limit(1).with_for_update(skip_locked=True))
        if notification is None:
            return
        preferences = db.get(UserPreferences, notification.user_id)
        if preferences and not preferences.settings.get(notification.category, True):
            notification.push_status = "idle"
            db.commit()
            return
        tokens = db.scalars(select(PushSubscription.token).where(PushSubscription.user_id == notification.user_id).limit(5)).all()
        if not tokens:
            notification.push_status = "no_device"
            db.commit()
            return
        notification.push_status = "sending"
        notification.push_started_at = datetime.now(timezone.utc)
        db.commit()
        access_token = os.getenv("EXPO_PUSH_ACCESS_TOKEN")
        headers = {"Authorization": "Bearer " + access_token} if access_token else {}
        try:
            response = httpx.post(EXPO_SEND, json=[
                {"to": token, "title": "SmartHealth", "body": "Откройте приложение, чтобы прочитать уведомление.",
                 "channelId": "smarthealth",
                 **({"channelId": "smarthealth-zone-exit", "sound": "default",
                     "data": {"geofence": True, "audible": True}} if notification.category == "geofence" else {})}
                for token in tokens
            ], headers=headers, timeout=5)
            response.raise_for_status()
            tickets = response.json()["data"]
            accepted_count = sum(ticket.get("status") == "ok" for ticket in tickets)
            if accepted_count == len(tokens):
                notification.push_status = "submitted"
            elif accepted_count:
                notification.push_status = "partial"
            else:
                notification.push_status = "failed"
            for token, ticket in zip(tokens, tickets):
                if ticket.get("details", {}).get("error") == "DeviceNotRegistered":
                    db.execute(delete(PushSubscription).where(
                        PushSubscription.token == token, PushSubscription.user_id == notification.user_id,
                    ))
        except (httpx.HTTPError, KeyError, TypeError, ValueError, AttributeError):
            notification.push_status = "unknown"
            logger.warning("Push provider did not confirm submission")
        db.commit()


def deliver_sos_email() -> None:
    if os.getenv("SOS_EMAIL_ENABLED") != "1":
        return
    with SessionLocal() as db:
        delivery = db.scalar(select(EmergencyDelivery).where(EmergencyDelivery.status == "queued").order_by(
            EmergencyDelivery.id,
        ).limit(1).with_for_update(skip_locked=True))
        if delivery is None:
            return
        contact = db.get(EmergencyContact, delivery.contact_id) if delivery.contact_id else None
        if contact is None:
            delivery.status = "contact_removed"
            db.commit()
            return
        delivery.status = "sending"
        delivery.started_at = datetime.now(timezone.utc)
        owner = db.get(User, contact.user_id)
        db.commit()
        try:
            name = escape(owner.name) if owner else "SmartHealth"
            send_email(contact.email, "SmartHealth — событие SOS",
                       f"<p>Браслет пользователя {name} сообщил о нажатии физической кнопки SOS. Попробуйте связаться с пользователем.</p>")
            delivery.status = "submitted"
        except (httpx.HTTPStatusError, KeyError):
            delivery.status = "failed"
            logger.warning("SOS email provider rejected submission")
        except httpx.HTTPError:
            delivery.status = "unknown"
            logger.warning("SOS email provider did not confirm submission")
        db.commit()
