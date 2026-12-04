import logging
import time
from collections import OrderedDict
from datetime import datetime, timezone
from threading import Lock

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, ValidationError

from backend.models import User
from backend.rate_limiter import check_rate_limit, get_client_ip
from backend.security import get_current_user


router = APIRouter(prefix="/air-quality", tags=["Качество воздуха"])
logger = logging.getLogger(__name__)
UPSTREAM = "https://air-quality-api.open-meteo.com/v1/air-quality"
FRESH_SECONDS = 900
STALE_SECONDS = 3600
CACHE_CAPACITY = 256


class LocationQuery(BaseModel):
    latitude: float = Field(ge=-90, le=90, allow_inf_nan=False)
    longitude: float = Field(ge=-180, le=180, allow_inf_nan=False)


class AirEstimate(BaseModel):
    us_aqi: int = Field(ge=0)
    pm2_5: float = Field(ge=0, allow_inf_nan=False)
    pm10: float = Field(ge=0, allow_inf_nan=False)
    time: datetime
    category: str
    stale: bool = False


cache: OrderedDict[tuple[float, float], tuple[float, AirEstimate]] = OrderedDict()
cache_lock = Lock()


def category(aqi: int) -> str:
    for upper, label in (
        (50, "good"), (100, "moderate"), (150, "sensitive"),
        (200, "unhealthy"), (300, "very_unhealthy"),
    ):
        if aqi <= upper:
            return label
    return "hazardous"


def lookup(point: tuple[float, float]) -> AirEstimate:
    now = time.monotonic()
    with cache_lock:
        entry = cache.get(point)
        if entry and now - entry[0] < FRESH_SECONDS:
            cache.move_to_end(point)
            return entry[1]

    try:
        response = httpx.get(UPSTREAM, params={
            "latitude": point[0], "longitude": point[1],
            "current": "us_aqi,pm2_5,pm10", "timezone": "GMT",
        }, timeout=5.0)
        response.raise_for_status()
        values = response.json()["current"]
        measured_at = datetime.fromisoformat(values["time"])
        if measured_at.tzinfo is None:
            measured_at = measured_at.replace(tzinfo=timezone.utc)
        result = AirEstimate.model_validate({
            **values, "time": measured_at, "category": category(int(values["us_aqi"])),
        })
    except (httpx.HTTPError, ValueError, TypeError, KeyError, ValidationError) as exc:
        if entry and now - entry[0] < STALE_SECONDS:
            return entry[1].model_copy(update={"stale": True})
        logger.warning("Air quality provider returned no valid data")
        raise HTTPException(503, "Оценка качества воздуха временно недоступна") from exc

    with cache_lock:
        cache[point] = (time.monotonic(), result)
        cache.move_to_end(point)
        if len(cache) > CACHE_CAPACITY:
            cache.popitem(last=False)
    return result


@router.post("", response_model=AirEstimate)
def air_quality(data: LocationQuery, request: Request, user: User = Depends(get_current_user)):
    check_rate_limit("air_quality_ip", get_client_ip(request), limit=120, window_seconds=3600)
    check_rate_limit("air_quality_user", str(user.id), limit=20, window_seconds=3600)
    point = (round(data.latitude, 1), round(data.longitude, 1))
    return lookup(point)
