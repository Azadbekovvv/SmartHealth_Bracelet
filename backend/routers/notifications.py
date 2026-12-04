
import os

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.email_service import send_email
from backend.models import (
    Bracelet,
    EmergencyContact,
    Notification,
    PushSubscription,
    User,
)
from backend.rate_limiter import check_rate_limit, get_client_ip
from backend.schemas import NotificationResponse
from backend.security import get_current_user


router = APIRouter(
    prefix="/notifications",
    tags=["Уведомления"],
)


def visible_notifications(statement, exclude_spo2: bool):
    if exclude_spo2:
        return statement.where(
            ~Notification.message.ilike("spo₂:%"),
            ~Notification.message.ilike("spo2:%"),
        )
    return statement


class PushTokenRequest(BaseModel):
    token: str = Field(
        pattern=r"^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{10,120}\]$",
        repr=False,
    )


@router.put("/push-token", status_code=204)
def register_push_token(
    data: PushTokenRequest,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    check_rate_limit(
        "push_ip",
        get_client_ip(request),
        limit=30,
        window_seconds=900,
    )
    check_rate_limit(
        "push_user",
        str(user.id),
        limit=15,
        window_seconds=900,
    )

    db.scalar(
        select(User.id)
        .where(User.id == user.id)
        .with_for_update()
    )

    existing = db.get(PushSubscription, data.token)

    count = db.scalar(
        select(func.count())
        .select_from(PushSubscription)
        .where(PushSubscription.user_id == user.id)
    )

    if count >= 5 and (
        existing is None or existing.user_id != user.id
    ):
        raise HTTPException(
            409,
            "Для аккаунта уже зарегистрировано пять устройств",
        )

    db.execute(
        insert(PushSubscription)
        .values(
            token=data.token,
            user_id=user.id,
        )
        .on_conflict_do_update(
            index_elements=[PushSubscription.token],
            set_={"user_id": user.id},
        )
    )

    db.commit()


@router.delete("/push-token", status_code=204)
def unregister_push_token(
    data: PushTokenRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    db.execute(
        delete(PushSubscription).where(
            PushSubscription.token == data.token,
            PushSubscription.user_id == user.id,
        )
    )
    db.commit()


@router.get(
    "",
    response_model=list[NotificationResponse],
)
def get_notifications(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    exclude_spo2: bool = False,
):
    statement = (
        select(Notification)
        .where(Notification.user_id == current_user.id)
        .order_by(
            Notification.created_at.desc(),
            Notification.id.desc(),
        )
        .offset(offset)
        .limit(limit)
    )

    return db.scalars(
        visible_notifications(statement, exclude_spo2)
    ).all()


@router.get("/unread-count")
def unread_count(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
    exclude_spo2: bool = False,
):
    statement = (
        select(func.count())
        .select_from(Notification)
        .where(
            Notification.user_id == user.id,
            Notification.is_read.is_(False),
        )
    )

    return {
        "count": db.scalar(
            visible_notifications(statement, exclude_spo2)
        )
    }


@router.patch(
    "/{notification_id}/read",
    response_model=NotificationResponse,
)
def mark_notification_read(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    notification = db.scalar(
        select(Notification).where(
            Notification.id == notification_id,
            Notification.user_id == current_user.id,
        )
    )

    if notification is None:
        raise HTTPException(
            status_code=404,
            detail="Уведомление не найдено",
        )

    notification.is_read = True

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(notification)

    return notification


class TestSosCreate(BaseModel):
    latitude: float | None = Field(
        default=None,
        ge=-90,
        le=90,
    )

    longitude: float | None = Field(
        default=None,
        ge=-180,
        le=180,
    )

    @model_validator(mode="after")
    def validate_coordinates(self):
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError(
                "Укажи обе координаты или не указывай ни одной"
            )
        return self


@router.post(
    "/test-sos/{bracelet_id}",
    response_model=NotificationResponse,
    status_code=201,
)
def create_test_sos(
    bracelet_id: int,
    data: TestSosCreate,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if os.getenv("ENABLE_TEST_SOS") != "1":
        raise HTTPException(
            404,
            "Тестовый режим SOS выключен",
        )

    check_rate_limit(
        "test_sos_user",
        str(current_user.id),
        limit=3,
        window_seconds=3600,
    )

    check_rate_limit(
        "test_sos_ip",
        get_client_ip(request),
        limit=5,
        window_seconds=3600,
    )

    bracelet = db.scalar(
        select(Bracelet).where(
            Bracelet.id == bracelet_id,
            Bracelet.user_id == current_user.id,
        )
    )

    if bracelet is None:
        raise HTTPException(
            status_code=404,
            detail="Браслет не найден",
        )

    email_enabled = os.getenv("SOS_EMAIL_ENABLED") == "1"
    recipient_email = None

    if email_enabled:
        contact = db.scalar(
            select(EmergencyContact).where(
                EmergencyContact.user_id == current_user.id,
                EmergencyContact.email == current_user.email.lower(),
            )
        )

        if contact is None:
            raise HTTPException(
                409,
                "Добавьте свою почту в экстренные контакты",
            )

        recipient_email = contact.email

    if data.latitude is None or data.longitude is None:
        message = "Тестовый SOS. Местоположение недоступно."
    else:
        message = (
            f"Тестовый SOS. Координаты: "
            f"{data.latitude:.6f}, {data.longitude:.6f}"
        )

    notification = Notification(
        user_id=current_user.id,
        bracelet_id=bracelet.id,
        measurement_id=None,
        alert_rule_id=None,
        message=message,
        is_read=False,
        push_status="queued",
    )

    db.add(notification)

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(notification)

    if email_enabled and recipient_email:
        content = f"""
        <div style="
            background:#F3F7F6;
            padding:30px;
            font-family:Arial,sans-serif;
        ">
            <div style="
                max-width:480px;
                margin:auto;
                background:white;
                padding:30px;
                border-radius:20px;
            ">
                <h2 style="color:#087F73;">
                    SmartHealth
                </h2>

                <div style="
                    background:#FEE2E2;
                    padding:20px;
                    border-radius:12px;
                ">
                    <h2 style="color:#DC2626;">
                        Тестовое SOS-уведомление
                    </h2>

                    <p style="color:#143442;">
                        {message}
                    </p>
                </div>

                <p>
                    Браслет: #{bracelet.id}
                </p>

                <p>
                    Это тестовое уведомление для проверки
                    доставки сообщений SmartHealth.
                </p>

                <p style="color:#64748B;">
                    Реальной чрезвычайной ситуации нет.
                </p>

                <hr style="border:1px solid #E2E8F0;">

                <p style="color:#087F73;">
                    SmartHealth — забота о вашем здоровье.
                </p>
            </div>
        </div>
        """

        try:
            send_email(
                recipient_email,
                "SmartHealth — Тестовое SOS",
                content,
            )

        except (httpx.HTTPError, KeyError):
            raise HTTPException(
                status_code=502,
                detail="Не удалось отправить тестовое письмо",
            )

    return notification
