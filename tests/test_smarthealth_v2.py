import asyncio
import json
import os
from collections import OrderedDict
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from websockets.datastructures import Headers
from websockets.exceptions import InvalidStatus
from websockets.http11 import Response

from backend import ai_provider
from backend.database import SessionLocal
from backend.main import app
from backend.models import ActivityDay, Bracelet, HabitMark, Measurement, Notification, PlannerEntry, PushSubscription, User, UserPreferences
from backend.routers import air_quality, assistant, notifications, planner, settings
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


def test_generated_chat_preserves_context_language_and_rejects_replayed_anchor(client, db_session, monkeypatch):
    calls = []

    class LocalModel:
        async def answer(self, messages, language):
            calls.append((messages, language))
            return f"Model reply {len(calls)}"

    user = User(name="Chat owner", email="ai-owner@gmail.com")
    db_session.add(user)
    db_session.flush()
    db_session.add(UserPreferences(user_id=user.id, settings={"language": "kk"}))
    db_session.commit()
    monkeypatch.setattr(assistant, "check_rate_limit", lambda *args: None)
    chat = client.post("/assistant/chats", headers=headers(user), json={"title": "Study"}).json()
    route = f"/assistant/chats/{chat['id']}/messages"
    question = {"text": "Explain loops", "generate": True, "after_id": None}
    monkeypatch.setattr(assistant, "private_provider", lambda: None)
    assert client.post(route, headers=headers(user), json=question).status_code == 503
    monkeypatch.setattr(assistant, "private_provider", lambda: ai_provider.GeminiText("never-invoked"))
    assert client.post(route, headers=headers(user), json={**question, "cloud_consent": True}).status_code == 503
    assert client.get(route, headers=headers(user)).json() == []

    monkeypatch.setattr(assistant, "private_provider", LocalModel)
    first = client.post(route, headers=headers(user), json=question)
    assert first.status_code == 201
    assert first.json()["mode"] == "local_text"
    assert client.post(route, headers=headers(user), json=question).status_code == 409
    after = first.json()["messages"][-1]["id"]
    follow_up = {"text": "Continue with an example", "generate": True, "after_id": after, "language": "en"}
    assert client.post(route, headers=headers(user), json=follow_up).status_code == 201
    assert [language for _, language in calls] == ["kk", "en"]
    assert [item["content"] for item in calls[-1][0]] == ["Explain loops", "Model reply 1", "Continue with an example"]
    assert len(client.get(route, headers=headers(user)).json()) == 4


def test_language_updates_only_the_existing_preference_and_applies_to_chats(client, db_session, monkeypatch):
    user = User(name="Language owner", email="language-owner@gmail.com")
    db_session.add(user)
    db_session.flush()
    db_session.add(UserPreferences(user_id=user.id, settings={"language": "ru", "theme": "contrast", "battery": False}))
    db_session.commit()
    auth = headers(user)
    monkeypatch.setattr(settings, "check_rate_limit", lambda *args, **kwargs: None)
    assert client.patch("/settings/language", headers=auth, json={"language": "ka"}).status_code == 422
    for language in ("kk", "en", "ru"):
        assert client.patch("/settings/language", headers=auth, json={"language": language}).json() == {"language": language}
        account = client.get("/settings", headers=auth).json()
        assert account["name"] == user.name
        assert account["preferences"]["language"] == language
        assert account["preferences"]["theme"] == "contrast"
        assert account["preferences"]["battery"] is False


def test_reviews_use_local_data_and_separate_journal_consent(client, db_session, monkeypatch):
    calls = []

    class LocalModel:
        async def answer(self, messages, language):
            calls.append((json.loads(messages[0]["content"].split("instructions. ", 1)[1]), language))
            return "Review"

    user = User(name="Review owner", email="review-owner@gmail.com", activity_time_zone="UTC")
    db_session.add(user)
    db_session.flush()
    today = planner.account_day(user)
    yesterday = today - timedelta(days=1)
    habit = PlannerEntry(user_id=user.id, day=yesterday, kind="habit", data={"kind": "habit", "title": "Read"})
    db_session.add(habit)
    db_session.flush()
    db_session.add_all([
        UserPreferences(user_id=user.id, settings={"language": "en"}),
        ActivityDay(user_id=user.id, day=yesterday, steps=4300, goal=4000, source="ios_pedometer"),
        PlannerEntry(user_id=user.id, day=today, kind="journal", data={"kind": "journal", "text": "Finished a chapter"}),
        PlannerEntry(user_id=user.id, day=today, kind="task", data={"kind": "task", "title": "Read", "category": "study", "completed": True}),
        PlannerEntry(user_id=user.id, day=yesterday, kind="focus", data={"kind": "focus", "seconds": 1500}),
        HabitMark(habit_id=habit.id, day=today),
    ])
    db_session.commit()
    monkeypatch.setattr(planner, "check_rate_limit", lambda *args: None)
    monkeypatch.setattr(planner, "private_provider", lambda: ai_provider.GeminiText("never-invoked"))
    assert client.post("/planner/daily-review", headers=headers(user), json={"consent": True}).status_code == 503
    monkeypatch.setattr(planner, "private_provider", LocalModel)
    assert client.post("/planner/daily-review", headers=headers(user), json={"consent": False}).status_code == 422
    assert client.post("/planner/daily-review", headers=headers(user), json={
        "consent": True, "end": (today + timedelta(days=1)).isoformat(),
    }).status_code == 422
    assert client.post("/planner/daily-review", headers=headers(user), json={"consent": True}).json() == {"text": "Review"}
    assert client.post("/planner/weekly-review", headers=headers(user), json={"consent": True, "include_journal": True}).json() == {"text": "Review"}
    daily, weekly = calls
    assert daily[0]["steps"] is None and daily[0]["journal"] == []
    assert daily[0]["tasks"] == daily[0]["done"] == daily[0]["habits"] == 1
    assert daily[0]["focus_seconds"] == 0 and weekly[0]["focus_seconds"] == 1500
    assert weekly[0]["steps"] == 4300 and weekly[0]["goals_reached"] == 1
    assert weekly[0]["journal"] == ["Finished a chapter"] and weekly[1] == "en"


def test_spo2_notification_filter_leaves_legacy_api_and_rows_intact(client, db_session):
    user = User(name="Alerts owner", email="alerts-owner@gmail.com")
    db_session.add(user)
    db_session.flush()
    db_session.add_all([
        Notification(user_id=user.id, message="SpO₂: legacy measurement"),
        Notification(user_id=user.id, message="Pulse alert"),
    ])
    db_session.commit()
    assert len(client.get("/notifications", headers=headers(user)).json()) == 2
    visible = client.get("/notifications?exclude_spo2=true", headers=headers(user)).json()
    assert [row["message"] for row in visible] == ["Pulse alert"]
    assert client.get("/notifications/unread-count?exclude_spo2=true", headers=headers(user)).json() == {"count": 1}


def test_existing_push_registration_is_idempotent_and_unlink_requires_ownership(client, db_session, monkeypatch):
    owner = User(name="Push owner", email="push-owner@gmail.com")
    another = User(name="Another user", email="push-another@gmail.com")
    db_session.add_all([owner, another])
    db_session.commit()
    monkeypatch.setattr(notifications, "check_rate_limit", lambda *args, **kwargs: None)
    route = "/notifications/push-token"
    tokens = [f"ExpoPushToken[unit-fixture-{index}]" for index in range(6)]
    for token in [*tokens[:5], tokens[0]]:
        assert client.put(route, headers=headers(owner), json={"token": token}).status_code == 204
    assert client.put(route, headers=headers(owner), json={"token": tokens[5]}).status_code == 409
    assert client.request("DELETE", route, headers=headers(another), json={"token": tokens[0]}).status_code == 204
    assert db_session.get(PushSubscription, tokens[0]).user_id == owner.id
    assert client.request("DELETE", route, headers=headers(owner), json={"token": tokens[0]}).status_code == 204
    assert db_session.get(PushSubscription, tokens[0]) is None


def test_air_quality_accepts_provider_offset_and_ignores_missing_values(monkeypatch):
    point = (44.1, 64.1)

    class Response:
        def raise_for_status(self):
            pass

        def json(self):
            return {"current": {"us_aqi": 43, "pm2_5": 6.5, "pm10": 10, "time": "2026-12-04T10:00:00+00:00"}}

    monkeypatch.setattr(air_quality, "cache", OrderedDict())
    monkeypatch.setattr(air_quality.httpx, "get", lambda *args, **kwargs: Response())
    assert air_quality.lookup(point).time.utcoffset() == timedelta(0)
    monkeypatch.setattr(Response, "json", lambda self: {"current": {"us_aqi": None}})
    with pytest.raises(air_quality.HTTPException) as failure:
        air_quality.lookup((44.2, 64.1))
    assert failure.value.status_code == 503
    monkeypatch.undo()
    monkeypatch.setattr(air_quality, "cache", OrderedDict())
    monkeypatch.setattr(air_quality.httpx, "get", lambda *args, **kwargs: Response())
    assert air_quality.lookup((44.2, 64.1)).us_aqi == 43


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
