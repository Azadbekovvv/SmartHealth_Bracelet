import os
import re
from datetime import datetime, timedelta, timezone

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, EmailStr, Field, ValidationError, model_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.event_notifications import add_notification
from backend.models import Bracelet, DeviceEvent, EmergencyContact, EmergencyDelivery, Measurement, User
from backend.rate_limiter import check_rate_limit, get_client_ip
from backend.schemas import MeasurementCreate
from backend.security import get_current_user
from backend.services import create_measurement_notifications


router = APIRouter(tags=["Браслет и SOS"])


class ContactData(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr


class ContactResponse(ContactData):
    model_config = ConfigDict(from_attributes=True)
    id: int


class SignedEvent(BaseModel):
    payload: str = Field(max_length=240, pattern=r"^v1:[A-Za-z0-9_-]{1,100}:[a-f0-9]{32}:(sos|sample:[0-9.,]+)$")
    signature: str = Field(pattern=r"^[a-f0-9]{128,160}$", repr=False)
    latitude: float | None = Field(default=None, ge=-90, le=90, allow_inf_nan=False)
    longitude: float | None = Field(default=None, ge=-180, le=180, allow_inf_nan=False)
    observed_at: datetime | None = None

    @model_validator(mode="after")
    def coordinate_pair(self):
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Укажите обе координаты или оставьте их пустыми")
        if self.observed_at is not None and self.observed_at.utcoffset() is None:
            raise ValueError("Укажите время наблюдения с часовым поясом")
        return self


class SosResponse(BaseModel):
    event_id: str
    bracelet_id: int
    received_at: datetime
    latitude: float | None
    longitude: float | None
    deliveries: list[str]


class ConnectionStatus(BaseModel):
    connected: bool


def owned_bracelet(db: Session, bracelet_id: int, user_id: int) -> Bracelet:
    bracelet = db.scalar(select(Bracelet).where(
        Bracelet.id == bracelet_id, Bracelet.user_id == user_id,
    ).with_for_update())
    if bracelet is None or bracelet.detached_at:
        raise HTTPException(404, "Браслет не найден")
    return bracelet


def verify_device_report(bracelet: Bracelet, data: SignedEvent) -> tuple[str, str, str | None]:
    _, serial, event_id, kind, *sample = data.payload.split(":")
    if serial != bracelet.serial_number or not bracelet.device_public_key:
        raise HTTPException(403, "Устройство не подтверждено")
    try:
        key = serialization.load_pem_public_key(bracelet.device_public_key.encode())
        if not isinstance(key, ec.EllipticCurvePublicKey) or not isinstance(key.curve, ec.SECP256R1):
            raise ValueError("Unsupported key")
        key.verify(bytes.fromhex(data.signature), data.payload.encode(), ec.ECDSA(hashes.SHA256()))
    except (ValueError, InvalidSignature, TypeError) as exc:
        raise HTTPException(403, "Подпись устройства не подтверждена") from exc
    return event_id, kind, sample[0] if sample else None


def parse_measurement(value: str, observed_at: datetime) -> MeasurementCreate:
    if not re.fullmatch(r"[1-9][0-9]{0,2},[0-9]{1,3}(\.[0-9]{1,3})?,[0-9]{1,3}", value):
        raise HTTPException(422, "Недопустимый формат измерения")
    try:
        heart_rate, spo2, battery = value.split(",")
        return MeasurementCreate(
            heart_rate=int(heart_rate), spo2=float(spo2), battery_level=int(battery),
            measured_at=observed_at,
        )
    except (ValueError, ValidationError) as exc:
        raise HTTPException(422, "Недопустимый формат измерения") from exc


@router.post("/bracelets/{bracelet_id}/device-events")
def receive_device_event(
    bracelet_id: int, data: SignedEvent, request: Request,
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    check_rate_limit("device_event_ip", get_client_ip(request), limit=240, window_seconds=60)
    check_rate_limit("device_event_user", str(user.id), limit=120, window_seconds=60)
    bracelet = owned_bracelet(db, bracelet_id, user.id)
    event_id, kind, sample = verify_device_report(bracelet, data)
    if db.get(DeviceEvent, (bracelet_id, event_id)):
        return {"status": "already_received", "kind": kind}

    event = DeviceEvent(
        bracelet_id=bracelet_id, event_id=event_id, kind=kind,
        latitude=data.latitude if kind == "sos" else None,
        longitude=data.longitude if kind == "sos" else None,
    )
    now = datetime.now(timezone.utc)
    bracelet.last_seen_at = now
    db.add(event)
    db.flush()
    if kind == "sample":
        observed_at = data.observed_at or now
        if observed_at > now + timedelta(minutes=2) or observed_at < now - timedelta(days=7):
            raise HTTPException(422, "Время наблюдения выходит за допустимый интервал")
        reading = parse_measurement(sample or "", observed_at)
        measurement = Measurement(
            bracelet_id=bracelet_id, measured_at=reading.measured_at, heart_rate=reading.heart_rate,
            spo2=reading.spo2, battery_level=reading.battery_level,
            source="ble_signed",
        )
        db.add(measurement)
        db.flush()
        create_measurement_notifications(db, measurement, user.id)
    else:
        add_notification(db, user.id, "sos", "Браслет сообщил о нажатии физической кнопки SOS.", bracelet_id=bracelet_id)
        contacts = db.scalars(select(EmergencyContact).where(EmergencyContact.user_id == user.id)).all()
        enabled = os.getenv("SOS_EMAIL_ENABLED") == "1" and bool(os.getenv("BREVO_API_KEY"))
        db.add_all([
            EmergencyDelivery(
                bracelet_id=bracelet_id, event_id=event_id, contact_id=contact.id,
                status="queued" if enabled else "not_configured",
            )
            for contact in contacts
        ])
    db.commit()
    return {"status": "received", "kind": kind}


@router.post("/bracelets/{bracelet_id}/connection")
def bracelet_connection(
    bracelet_id: int, data: ConnectionStatus, request: Request,
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    check_rate_limit("device_connection_ip", get_client_ip(request), limit=120, window_seconds=60)
    bracelet = owned_bracelet(db, bracelet_id, user.id)
    if not data.connected and bracelet.device_public_key:
        bucket = int(datetime.now(timezone.utc).timestamp()) // 600
        add_notification(
            db, user.id, "connection", "Bluetooth-соединение с браслетом прервалось.",
            bracelet_id=bracelet_id, event_key=f"connection:{bracelet_id}:{bucket}",
        )
        db.commit()
    return {"status": "recorded"}


@router.get("/sos/events", response_model=list[SosResponse])
def sos_history(
    limit: int = Query(30, ge=1, le=100), user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    items = db.scalars(select(DeviceEvent).join(Bracelet, Bracelet.id == DeviceEvent.bracelet_id).where(
        Bracelet.user_id == user.id, DeviceEvent.kind == "sos",
    ).order_by(DeviceEvent.received_at.desc()).limit(limit)).all()
    return [
        SosResponse(
            event_id=event.event_id, bracelet_id=event.bracelet_id, received_at=event.received_at,
            latitude=event.latitude, longitude=event.longitude,
            deliveries=list(db.scalars(select(EmergencyDelivery.status).where(
                EmergencyDelivery.event_id == event.event_id, EmergencyDelivery.bracelet_id == event.bracelet_id,
            ).order_by(EmergencyDelivery.id))),
        )
        for event in items
    ]


@router.get("/sos/contacts", response_model=list[ContactResponse])
def contacts(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.scalars(select(EmergencyContact).where(EmergencyContact.user_id == user.id).order_by(EmergencyContact.id)).all()


@router.post("/sos/contacts", response_model=ContactResponse, status_code=201)
def add_contact(data: ContactData, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    ids = db.scalars(select(EmergencyContact.id).where(EmergencyContact.user_id == user.id)).all()
    if len(ids) >= 5:
        raise HTTPException(409, "Можно добавить до пяти экстренных контактов")
    name = data.name.strip()
    if not name:
        raise HTTPException(422, "Укажите имя")
    contact = EmergencyContact(user_id=user.id, name=name, email=str(data.email).lower())
    try:
        db.add(contact)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Этот контакт уже добавлен") from exc
    return contact


@router.delete("/sos/contacts/{contact_id}", status_code=204)
def remove_contact(contact_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    contact = db.scalar(select(EmergencyContact).where(
        EmergencyContact.id == contact_id, EmergencyContact.user_id == user.id,
    ))
    if contact is None:
        raise HTTPException(404, "Контакт не найден")
    db.delete(contact)
    db.commit()
