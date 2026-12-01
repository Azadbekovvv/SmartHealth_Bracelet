import os
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.database import SessionLocal
from backend.geofence_service import advance, distance_m, fresh, reliable_region
from backend.main import app
from backend.models import Geofence, Notification, User
from backend.security import create_access_token


def auth(user):
    return {"Authorization": "Bearer " + create_access_token(user.id, user.token_version)}


def test_accuracy_buffer_rejects_ambiguous_and_low_accuracy_fixes():
    assert reliable_region(20, 5, 100) == "inside"
    assert reliable_region(116, 10, 100) == "outside"
    assert reliable_region(115, 10, 100) is None
    for accuracy in (None, 0, 51, float("inf")):
        assert reliable_region(1000, accuracy, 100) is None
    assert 20_000 < distance_m(0, 179.9, 0, -179.9) < 23_000


def test_initial_position_duplicates_jitter_and_tracker_change():
    origin = datetime.now(timezone.utc) - timedelta(seconds=70)
    zone = Geofence()

    def record(seconds, region, tracker="active"):
        return advance(zone, tracker, region, origin + timedelta(seconds=seconds))

    assert record(0, "outside") is None
    assert record(6, "outside") is None
    assert record(12, "outside") is None
    assert zone.stable_region == "outside"
    assert record(18, "inside") is None
    assert record(18, "inside") is None
    assert record(16, "inside") is None
    assert record(24, None) is None
    assert record(30, "inside") is None
    assert record(36, "inside") is None
    assert record(42, "inside") == "enter"
    assert record(48, "inside") is None
    assert record(54, "outside") is None
    assert record(60, "outside") is None
    assert record(66, "outside") == "exit"
    assert record(72, "outside") is None
    assert record(78, "inside", "new") is None
    assert zone.stable_region is None
    assert not fresh(origin - timedelta(seconds=51), origin + timedelta(seconds=70))
    assert not fresh(origin + timedelta(seconds=16), origin)


@pytest.mark.skipif(os.getenv("SMARTHEALTH_POSTGRES_TEST") != "1", reason="Requires isolated PostgreSQL")
def test_zone_crud_history_and_phone_notification_are_account_scoped(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_SECRET", "synthetic-geofencing-test")
    with SessionLocal() as db:
        a = User(name="Zone owner", email="geofence-owner@gmail.com")
        b = User(name="Other profile", email="geofence-stranger@gmail.com")
        db.add_all([a, b])
        db.commit()
        owner, stranger, user_id = auth(a), auth(b), a.id
        existing = db.scalar(select(User).where(User.email == "migration-test@gmail.com"))
        legacy = auth(existing)
    start = datetime.now(timezone.utc) - timedelta(seconds=75)

    def position(second, latitude=0, accuracy=10):
        return {
            "latitude": latitude, "longitude": 0, "accuracy_m": accuracy,
            "recorded_at": (start + timedelta(seconds=second)).isoformat(),
        }

    body = {"name": "Home", "center_latitude": 0, "center_longitude": 0, "radius_m": 100, "enabled": True}
    with TestClient(app) as http:
        assert http.get("/geofences").status_code == 401
        saved_legacy = http.get("/geofences", headers=legacy).json()[0]
        assert saved_legacy["name"] == "Legacy safe zone"
        assert http.get(f"/bracelets/{saved_legacy['bracelet_id']}/geofence", headers=legacy).json()["id"] == saved_legacy["id"]
        response = http.post("/geofences", headers=owner, json=body)
        assert response.status_code == 201 and response.json()["bracelet_id"] is None
        zone_id = response.json()["id"]
        assert http.get("/geofences", headers=stranger).json() == []
        assert http.put(f"/geofences/{zone_id}", headers=stranger, json=body).status_code == 404
        assert http.delete(f"/geofences/{zone_id}", headers=stranger).status_code == 404
        assert http.put(f"/geofences/{zone_id}", headers=owner, json={**body, "name": "Renamed"}).status_code == 200
        tracker = http.post("/geofences/monitor", headers=owner, json={"source": "phone"}).json()["tracker_id"]

        def submit(*positions, heads=owner):
            return http.post("/geofences/positions", headers=heads, json={"tracker_id": tracker, "positions": positions})

        assert submit(position(0), heads=stranger).status_code == 409
        assert submit(position(-100), position(0), position(6), position(12)).json() == []
        assert submit(position(18, .01), position(24, .01, 200), position(30, .01), position(36, .01)).json() == []
        outgoing = submit(position(42, .01)).json()
        assert len(outgoing) == 1 and outgoing[0]["transition"] == "exit" and outgoing[0]["source"] == "phone"
        assert submit(position(42, .01), position(48, .01), position(120, 0)).json() == []
        returned = submit(position(66), position(54), position(60)).json()
        assert len(returned) == 1 and returned[0]["transition"] == "enter"
        history = http.get("/geofences/events", headers=owner).json()
        assert [event["transition"] for event in history] == ["enter", "exit"]
        assert http.get("/geofences/events", headers=stranger).json() == []
        replacement = http.post("/geofences/monitor", headers=owner, json={"source": "web"}).json()["tracker_id"]
        assert tracker != replacement and submit(position(72)).status_code == 409
        assert http.delete(f"/geofences/{zone_id}", headers=owner).status_code == 204
        assert http.get("/geofences", headers=owner).json() == []
        assert http.get("/geofences/events", headers=owner).json() == history
    with SessionLocal() as db:
        notification = db.scalar(select(Notification).where(Notification.user_id == user_id))
        assert notification.category == "geofence" and notification.push_status == "idle"
        assert notification.event_key == f"geofence:{outgoing[0]['id']}"


@pytest.mark.skipif(os.getenv("SMARTHEALTH_POSTGRES_TEST") != "1", reason="Requires isolated PostgreSQL")
def test_legacy_bracelet_route_still_stores_positions_and_queues_phone_push():
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == "migration-test@gmail.com"))
        bearer = auth(user)
        zone = db.scalar(select(Geofence).where(Geofence.user_id == user.id))
        bracelet_id, user_id = zone.bracelet_id, user.id
    start = datetime.now(timezone.utc) - timedelta(seconds=60)
    with TestClient(app) as http:
        for number, latitude in enumerate([44.9] * 3 + [44.91] * 3):
            point = {"latitude": latitude, "longitude": 65.5, "source": "bracelet", "accuracy_m": 8,
                     "recorded_at": (start + timedelta(seconds=number * 6)).isoformat()}
            assert http.post(f"/bracelets/{bracelet_id}/locations", headers=bearer, json=point).status_code == 201
        assert http.get(f"/bracelets/{bracelet_id}/locations/latest", headers=bearer).json()["latitude"] == 44.91
        event = http.get("/geofences/events", headers=bearer).json()[0]
        assert event["transition"] == "exit" and event["source"] == "bracelet"
    with SessionLocal() as db:
        notification = db.scalar(select(Notification).where(Notification.user_id == user_id, Notification.category == "geofence"))
        assert notification.push_status == "queued"
