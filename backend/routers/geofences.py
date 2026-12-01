from datetime import datetime, timezone
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, UUID4
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.geofence_service import distance_m, evaluate_zone, fresh, reliable_region, reset_tracking, utc
from backend.models import Bracelet, Geofence, GeofenceEvent, GeofenceMonitor, Location, User
from backend.rate_limiter import check_rate_limit
from backend.schemas import GeofenceResponse, GeofenceSave, GeofenceStatusResponse
from backend.security import get_current_user


router = APIRouter(
    tags=["Безопасные зоны"],
)


@router.put(
    "/bracelets/{bracelet_id}/geofence",
    response_model=GeofenceResponse,
)
def save_geofence(
    bracelet_id: int,
    data: GeofenceSave,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    lock_owner(db, current_user.id)
    bracelet = db.scalar(
        select(Bracelet)
        .where(
            Bracelet.id == bracelet_id,
            Bracelet.user_id == current_user.id,
        )
        .with_for_update()
    )

    if bracelet is None:
        raise HTTPException(
            status_code=404,
            detail="Браслет не найден",
        )

    geofence = db.scalar(
        select(Geofence).where(
            Geofence.bracelet_id == bracelet_id
        ).with_for_update()
    )

    if geofence is None:
        geofence = Geofence(
            bracelet_id=bracelet_id,
            user_id=current_user.id,
            **data.model_dump(),
        )
        db.add(geofence)
    else:
        update_zone(geofence, data)
        geofence.archived_at = None

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(geofence)

    return geofence



@router.get(
    "/bracelets/{bracelet_id}/geofence",
    response_model=GeofenceResponse,
)
def get_geofence(
    bracelet_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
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

    geofence = db.scalar(
        select(Geofence).where(
            Geofence.bracelet_id == bracelet_id, Geofence.archived_at.is_(None)
        )
    )

    if geofence is None:
        raise HTTPException(
            status_code=404,
            detail="Безопасная зона пока не настроена",
        )

    return geofence

@router.get(
    "/bracelets/{bracelet_id}/geofence/status",
    response_model=GeofenceStatusResponse,
)
def get_geofence_status(
    bracelet_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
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

    geofence = db.scalar(
        select(Geofence).where(
            Geofence.bracelet_id == bracelet_id, Geofence.archived_at.is_(None)
        )
    )

    if geofence is None:
        raise HTTPException(
            status_code=404,
            detail="Безопасная зона пока не настроена",
        )

    result = GeofenceStatusResponse(
        bracelet_id=bracelet_id,
        status="no_location",
        radius_m=geofence.radius_m,
    )

    if not geofence.enabled:
        result.status = "disabled"
        return result

    location = db.scalar(
        select(Location)
        .where(Location.bracelet_id == bracelet_id)
        .order_by(
            Location.recorded_at.desc(),
            Location.id.desc(),
        )
        .limit(1)
    )

    if location is None:
        return result

    distance = distance_m(
        geofence.center_latitude,
        geofence.center_longitude,
        location.latitude,
        location.longitude,
    )

    result.distance_m = round(distance, 2)
    result.accuracy_m = location.accuracy_m
    result.source = location.source
    result.recorded_at = location.recorded_at

    if not fresh(utc(location.recorded_at), datetime.now(timezone.utc)):
        result.status = "stale"
        return result

    result.status = reliable_region(distance, location.accuracy_m, geofence.radius_m) or "uncertain"
    return result


class ZoneInput(GeofenceSave):
    model_config = ConfigDict(extra="forbid")
    radius_m: float = Field(gt=0, le=100_000, allow_inf_nan=False)


class Position(BaseModel):
    model_config = ConfigDict(extra="forbid")
    latitude: float = Field(ge=-90, le=90, allow_inf_nan=False)
    longitude: float = Field(ge=-180, le=180, allow_inf_nan=False)
    accuracy_m: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    recorded_at: AwareDatetime


class PositionBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tracker_id: UUID4
    positions: list[Position] = Field(min_length=1, max_length=20)


class EventResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    zone_id: int
    zone_name: str
    transition: Literal["enter", "exit"]
    source: Literal["phone", "bracelet", "web"]
    distance_m: float
    accuracy_m: float
    recorded_at: AwareDatetime


class MonitorInput(BaseModel):
    source: Literal["phone", "web"]


def lock_owner(db: Session, user_id: int) -> None:
    db.scalar(select(User.id).where(User.id == user_id).with_for_update())


def active_zones(user_id: int):
    return select(Geofence).where(Geofence.user_id == user_id, Geofence.archived_at.is_(None))


def owned_zone(db: Session, user_id: int, zone_id: int) -> Geofence:
    zone = db.scalar(active_zones(user_id).where(Geofence.id == zone_id).with_for_update())
    if zone is None:
        raise HTTPException(404, "Безопасная зона не найдена.")
    return zone


def update_zone(zone: Geofence, data: GeofenceSave) -> None:
    settings = data.model_dump()
    if zone.archived_at or any(getattr(zone, key) != value for key, value in settings.items() if key != "name"):
        reset_tracking(zone)
    for key, value in settings.items():
        setattr(zone, key, value)


@router.get("/geofences", response_model=list[GeofenceResponse])
def list_zones(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.scalars(active_zones(user.id).order_by(Geofence.id)).all()


@router.post("/geofences", status_code=201, response_model=GeofenceResponse)
def create_zone(data: ZoneInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    lock_owner(db, user.id)
    if db.scalar(select(func.count()).select_from(active_zones(user.id).subquery())) >= 50:
        raise HTTPException(409, "Достигнут предел безопасных зон.")
    zone = Geofence(user_id=user.id, **data.model_dump())
    db.add(zone)
    db.commit()
    return zone


@router.get("/geofences/events", response_model=list[EventResponse])
def event_history(
    before: int | None = None, user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    query = select(GeofenceEvent).where(GeofenceEvent.user_id == user.id)
    if before is not None:
        query = query.where(GeofenceEvent.id < before)
    return db.scalars(query.order_by(GeofenceEvent.id.desc()).limit(50)).all()


@router.post("/geofences/monitor")
def start_monitor(data: MonitorInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    check_rate_limit("geofence_monitor", str(user.id), 12, 60)
    lock_owner(db, user.id)
    if db.scalar(active_zones(user.id).where(Geofence.enabled).with_only_columns(Geofence.id).limit(1)) is None:
        raise HTTPException(409, "Включи хотя бы одну безопасную зону.")
    tracker = str(uuid4())
    monitor = db.get(GeofenceMonitor, user.id)
    if monitor is None:
        monitor = GeofenceMonitor(user_id=user.id)
        db.add(monitor)
    monitor.tracker_id = tracker
    monitor.source = data.source
    monitor.last_seen_at = datetime.now(timezone.utc)
    db.commit()
    return {"tracker_id": tracker}


@router.delete("/geofences/monitor/{tracker}", status_code=204)
def stop_monitor(tracker: UUID4, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    lock_owner(db, user.id)
    monitor = db.get(GeofenceMonitor, user.id)
    if monitor is not None and monitor.tracker_id == str(tracker):
        db.delete(monitor)
        db.commit()


@router.post("/geofences/positions", response_model=list[EventResponse])
def observe_positions(data: PositionBatch, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    check_rate_limit("geofence_position", str(user.id), 30, 60)
    lock_owner(db, user.id)
    monitor = db.get(GeofenceMonitor, user.id)
    if monitor is None or monitor.tracker_id != str(data.tracker_id):
        raise HTTPException(409, "Отслеживание остановлено или запущено на другом устройстве.")
    now = datetime.now(timezone.utc)
    monitor.last_seen_at = now
    zones = db.scalars(active_zones(user.id).where(Geofence.enabled).order_by(Geofence.id).with_for_update()).all()
    if not zones:
        db.delete(monitor)
        db.commit()
        raise HTTPException(409, "Отслеживание остановлено. Включи хотя бы одну безопасную зону.")
    events = []
    for position in sorted(data.positions, key=lambda item: item.recorded_at):
        if not fresh(position.recorded_at, now):
            continue
        for zone in zones:
            event = evaluate_zone(
                db, zone, tracker=monitor.tracker_id, source=monitor.source, remote_alert=False,
                **position.model_dump(),
            )
            if event is not None:
                events.append(event)
    db.commit()
    return events


@router.put("/geofences/{zone_id}", response_model=GeofenceResponse)
def edit_zone(
    zone_id: int, data: ZoneInput, user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    zone = owned_zone(db, user.id, zone_id)
    update_zone(zone, data)
    db.commit()
    return zone


@router.delete("/geofences/{zone_id}", status_code=204)
def archive_zone(zone_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    zone = owned_zone(db, user.id, zone_id)
    if zone.archived_at is None:
        zone.archived_at = datetime.now(timezone.utc)
    db.commit()
