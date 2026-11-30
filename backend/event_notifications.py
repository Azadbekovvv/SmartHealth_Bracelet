from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.models import Notification, UserPreferences


def add_notification(
    db: Session, user_id: int, category: str, message: str, *,
    bracelet_id: int | None = None, measurement_id: int | None = None,
    alert_rule_id: int | None = None, event_key: str | None = None,
) -> None:
    if event_key and db.scalar(select(Notification.id).where(Notification.event_key == event_key)):
        return
    preferences = db.get(UserPreferences, user_id)
    enabled = preferences is None or preferences.settings.get(category, True)
    db.add(Notification(
        user_id=user_id, bracelet_id=bracelet_id, measurement_id=measurement_id,
        alert_rule_id=alert_rule_id, event_key=event_key, category=category,
        message=message, push_status="queued" if enabled else "idle",
    ))
