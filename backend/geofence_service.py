from datetime import datetime, timezone
from math import atan2, cos, radians, sin, sqrt
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.event_notifications import add_notification
from backend.models import Geofence, GeofenceEvent, GeofenceMonitor, Location, Notification, User

Region = Literal["inside", "outside"]


def distance_m(
    lat1: float,
    lon1: float,
    lat2: float,
    lon2: float,
) -> float:
    lat1_rad = radians(lat1)
    lat2_rad = radians(lat2)
    delta_lat = radians(lat2 - lat1)
    delta_lon = radians(lon2 - lon1)

    a = (
        sin(delta_lat / 2) ** 2
        + cos(lat1_rad)
        * cos(lat2_rad)
        * sin(delta_lon / 2) ** 2
    )

    a = max(0.0, min(1.0, a))

    return 6_371_000 * 2 * atan2(sqrt(a), sqrt(1 - a))


def utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def fresh(recorded_at: datetime, now: datetime) -> bool:
    return -15 <= (now - recorded_at).total_seconds() <= 120


def reliable_region(distance: float, accuracy: float | None, radius: float) -> Region | None:
    if accuracy is None or accuracy <= 0 or accuracy > min(100, radius / 2):
        return None
    margin = min(20, max(5, radius * 0.05), radius / 4)
    if distance + accuracy <= radius - margin:
        return "inside"
    if distance - accuracy > radius + margin:
        return "outside"
    return None


def clear_candidate(zone: Geofence) -> None:
    zone.candidate_region = None
    zone.candidate_since = None
    zone.outside_count = 0


def reset_tracking(zone: Geofence) -> None:
    clear_candidate(zone)
    zone.stable_region = None
    zone.is_outside = False
    zone.last_evaluated_at = None


def advance(zone: Geofence, tracker: str, region: Region | None, recorded_at: datetime) -> str | None:
    if zone.tracking_key != tracker:
        reset_tracking(zone)
        zone.tracking_key = tracker
    previous = utc(zone.last_evaluated_at) if zone.last_evaluated_at else None
    gap = (recorded_at - previous).total_seconds() if previous else None
    if gap is not None and gap < 4:
        return None
    if gap is not None and gap > 120:
        clear_candidate(zone)
    zone.last_evaluated_at = recorded_at
    if region is None or region == zone.stable_region:
        clear_candidate(zone)
        return None
    if zone.candidate_region != region or zone.candidate_since is None:
        zone.candidate_region = region
        zone.candidate_since = recorded_at
        zone.outside_count = 1
        return None
    zone.outside_count = min(3, zone.outside_count + 1)
    if zone.outside_count < 3 or (recorded_at - utc(zone.candidate_since)).total_seconds() < 12:
        return None
    was_known = zone.stable_region is not None
    zone.stable_region = region
    zone.is_outside = region == "outside"
    clear_candidate(zone)
    return ("exit" if region == "outside" else "enter") if was_known else None


def evaluate_zone(
    db: Session, zone: Geofence, *, tracker: str, source: str,
    latitude: float, longitude: float, accuracy_m: float | None, recorded_at: datetime,
    remote_alert: bool,
) -> GeofenceEvent | None:
    distance = distance_m(zone.center_latitude, zone.center_longitude, latitude, longitude)
    region = reliable_region(distance, accuracy_m, zone.radius_m)
    transition = advance(zone, tracker, region, recorded_at)
    if transition is None or accuracy_m is None:
        return None
    event = GeofenceEvent(
        user_id=zone.user_id, zone_id=zone.id, zone_name=zone.name, transition=transition, source=source,
        distance_m=round(distance, 1), accuracy_m=accuracy_m, recorded_at=recorded_at,
    )
    db.add(event)
    if transition == "exit":
        db.flush()
        message = f'Подтверждён выход из безопасной зоны «{zone.name}».'
        if remote_alert:
            add_notification(db, zone.user_id, "geofence", message, bracelet_id=zone.bracelet_id, event_key=f"geofence:{event.id}")
        else:
            db.add(Notification(user_id=zone.user_id, bracelet_id=zone.bracelet_id, category="geofence",
                                event_key=f"geofence:{event.id}", message=message))
    return event


def evaluate_location(db: Session, location: Location, user_id: int) -> None:
    now = datetime.now(timezone.utc)
    if not fresh(location.recorded_at, now):
        return
    db.scalar(select(User.id).where(User.id == user_id).with_for_update())
    monitor = db.get(GeofenceMonitor, user_id)
    if monitor and (now - utc(monitor.last_seen_at)).total_seconds() <= 120:
        return
    zone = db.scalar(select(Geofence).where(
        Geofence.bracelet_id == location.bracelet_id, Geofence.user_id == user_id,
        Geofence.enabled.is_(True), Geofence.archived_at.is_(None),
    ).with_for_update())
    if zone is not None:
        evaluate_zone(
            db, zone, tracker=f"legacy:{location.source}", source=location.source, latitude=location.latitude,
            longitude=location.longitude, accuracy_m=location.accuracy_m, recorded_at=location.recorded_at,
            remote_alert=True,
        )
