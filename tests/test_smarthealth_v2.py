import asyncio
import json
import os
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from websockets.datastructures import Headers
from websockets.exceptions import InvalidStatus
from websockets.http11 import Response

from backend import ai_provider
from backend.database import SessionLocal
from backend.main import app
from backend.models import Bracelet, Measurement, User
from backend.routers import assistant
from tests.test_mvp import headers


def test_gemini_live_serializes_only_a_fixed_preset(monkeypatch):
    frames = []
    responses = iter([
        {"setupComplete": {}},
        {"serverContent": {"outputTranscription": {"text": "Safe "}}},
        {"serverContent": {"outputTranscription": {"text": "example"}, "turnComplete": True}},
    ])

    class Socket:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def send(self, raw):
            frames.append(json.loads(raw))

        async def recv(self):
            return json.dumps(next(responses))

    def connect(url, **kwargs):
        assert url == ai_provider.LIVE_URL and "synthetic" not in url
        assert kwargs["additional_headers"] == {"x-goog-api-key": "synthetic"}
        return Socket()

    monkeypatch.setenv("GEMINI_DEMO_ENABLED", "1")
    monkeypatch.setenv("GEMINI_API_KEY", "synthetic")
    monkeypatch.setenv("GEMINI_LIVE_MODEL", "gemini-3.8-live")
    monkeypatch.setattr(ai_provider, "connect", connect)
    assert asyncio.run(ai_provider.gemini_demo("code", "kk")) == "Safe example"
    assert frames[0]["setup"]["model"] == "models/gemini-3.8-live"
    assert frames[1] == {"clientContent": {"turns": [{"role": "user", "parts": [
        {"text": ai_provider.LIVE_PRESETS["code"] + " Reply in Kazakh in under 80 words."},
    ]}], "turnComplete": True}}


def test_gemini_quota_is_mapped_without_provider_details(monkeypatch):
    class RateLimited:
        async def __aenter__(self):
            raise InvalidStatus(Response(429, "Too many requests", Headers()))

        async def __aexit__(self, *_):
            return None

    monkeypatch.setenv("GEMINI_DEMO_ENABLED", "1")
    monkeypatch.setenv("GEMINI_API_KEY", "synthetic")
    monkeypatch.setenv("GEMINI_LIVE_MODEL", "gemini-3.8-live")
    monkeypatch.setattr(ai_provider, "connect", lambda *_args, **_options: RateLimited())
    with pytest.raises(ai_provider.ProviderQuota):
        asyncio.run(ai_provider.gemini_demo("study", "ru"))


def test_gemini_endpoint_requires_consent_and_refuses_arbitrary_content(client, db_session, monkeypatch):
    captured = []

    async def fake_demo(topic, language):
        captured.append((topic, language))
        return "Synthetic answer"

    monkeypatch.setattr(assistant, "gemini_demo", fake_demo)
    monkeypatch.setattr(assistant, "demo_enabled", lambda: True)
    monkeypatch.setattr(assistant, "check_rate_limit", lambda *_args, **_kwargs: None)
    user = User(name="Gemini test", email="synthetic-gemini@gmail.com")
    db_session.add(user)
    db_session.commit()
    valid = {"topic": "code", "language": "en", "consent": True}
    for invalid in ({**valid, "consent": False}, {**valid, "text": "Private note"}, {**valid, "topic": "Private note"}):
        assert client.post("/assistant/gemini-demo", headers=headers(user), json=invalid).status_code == 422
    assert captured == []
    assert client.post("/assistant/gemini-demo", headers=headers(user), json=valid).json()["text"] == "Synthetic answer"
    assert captured == [("code", "en")]


@pytest.mark.skipif(os.getenv("SMARTHEALTH_POSTGRES_TEST") != "1", reason="Requires isolated PostgreSQL")
def test_accounts_are_isolated_and_measurements_survive_detach(monkeypatch):
    monkeypatch.delenv("AI_PROVIDER", raising=False)
    monkeypatch.delenv("ASSISTANT_LOCAL_MODEL", raising=False)
    monkeypatch.delenv("SMARTHEALTH_TEST_BRACELETS", raising=False)
    monkeypatch.setenv("RATE_LIMIT_SECRET", "synthetic-redesign-test")
    with SessionLocal() as db:
        owner = User(name="Planner owner", email="planner-owner@gmail.com", activity_time_zone="Asia/Qyzylorda")
        stranger = User(name="Another account", email="planner-stranger@gmail.com")
        db.add_all([owner, stranger])
        db.flush()
        # Choose the middle of the user's day so the bucket and timezone are stable at midnight.
        from zoneinfo import ZoneInfo
        from hashlib import sha256

        instant = datetime.now(ZoneInfo("Asia/Qyzylorda")) - timedelta(days=1)
        device = Bracelet(user_id=owner.id, name="Fixture", serial_number="TEST-V2-DEVICE",
                          device_key_hash=sha256(b"synthetic-only").hexdigest())
        db.add(device)
        db.flush()
        db.add(Measurement(bracelet_id=device.id, measured_at=instant.astimezone(timezone.utc), heart_rate=75, spo2=98))
        db.commit()
        first, second, device_id = headers(owner), headers(stranger), device.id
    with TestClient(app) as http:
        day = http.get("/planner/day", headers=first).json()["day"]
        assert http.get("/planner/day").status_code == 401
        task = {"day": day, "data": {"kind": "task", "title": "Plan", "completed": True}}
        created = http.post("/planner/entries", headers=first, json=task)
        assert created.status_code == 201
        task_id = created.json()["id"]
        task["version"] = created.json()["version"]
        assert http.put(f"/planner/entries/{task_id}", headers=second, json=task).status_code == 404
        assert http.put(f"/planner/entries/{task_id}", headers=first, json=task).status_code == 200
        assert http.put(f"/planner/entries/{task_id}", headers=first, json=task).status_code == 409
        journal = {"day": day, "data": {"kind": "journal", "text": "Private content"}}
        assert http.post("/planner/entries", headers=first, json=journal).status_code == 201
        assert http.get("/planner/day", headers=second).json()["entries"] == []
        habit = http.post("/planner/entries", headers=first, json={"day": day, "data": {"kind": "habit", "title": "Read"}}).json()
        mark = f"/planner/habits/{habit['id']}/days/{day}"
        assert http.put(mark, headers=second, json={"completed": True}).status_code == 404
        for _ in range(2):
            assert http.put(mark, headers=first, json={"completed": True}).status_code == 204
        assert http.get("/planner/day", headers=first).json()["habits"][0]["streak"] == 1
        overview = http.get("/planner/overview", headers=first).json()
        assert overview["days"][-1]["habits"] == overview["days"][-1]["done"] == 1
        chat = http.post("/assistant/chats", headers=first, json={"title": "Private chat"}).json()
        chat_url = f"/assistant/chats/{chat['id']}"
        message = {"text": "What is oxygen?", "language": "en"}
        assert http.post(chat_url + "/messages", headers=second, json=message).status_code == 404
        assert http.post(chat_url + "/messages", headers=first, json=message).status_code == 201
        assert http.get("/assistant/messages", headers=first).json() == []
        assert len(http.get(chat_url + "/messages", headers=first).json()) == 2
        assert http.delete(chat_url, headers=second).status_code == 404
        assert http.delete(chat_url, headers=first).status_code == 204
        assert http.get(chat_url + "/messages", headers=first).status_code == 404

        summary = f"/bracelets/{device_id}/health-summary?day={instant.date()}"
        assert http.get(summary, headers=second).status_code == 404
        assert http.get(summary, headers=first).json()["average"] == 75
        assert http.post("/bracelets", headers=first, json={"name": "Unauthorized fake"}).status_code == 404
        assert http.post(f"/bracelets/{device_id}/detach", headers=second).status_code == 404
        assert http.post(f"/bracelets/{device_id}/detach", headers=first).json()["detached_at"]
        assert http.post(f"/bracelets/{device_id}/rotate-key", headers=first).status_code == 404
        assert http.get(summary, headers=first).json()["count"] == 1
