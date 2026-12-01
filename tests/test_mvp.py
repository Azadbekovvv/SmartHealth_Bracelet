import os
from datetime import date, datetime, timedelta, timezone

import httpx
import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from starlette.requests import Request

from backend.database import SessionLocal
from backend.main import app
from backend.models import Bracelet, PasswordResetToken, PendingRegistration, RateLimit, User
from backend.rate_limiter import get_client_ip, make_rate_limit_key
from backend.routers import air_quality, assistant, device_events
from backend.routers.activity import compute_streaks
from backend.security import create_access_token, hash_password


def headers(user):
    return {"Authorization": "Bearer " + create_access_token(user.id, user.token_version)}


def test_streak_uses_local_calendar_boundaries():
    days = [date(2026, 11, 29), date(2026, 11, 30), date(2026, 12, 1), date(2026, 12, 4)]
    assert compute_streaks(days, date(2026, 12, 5)) == (1, 3)
    assert compute_streaks(days, date(2026, 12, 6)) == (0, 3)


def test_proxy_headers_untrusted_in_app():
    request = Request({
        "type": "http", "client": ("::ffff:127.0.0.1", 12000),
        "headers": [(b"x-forwarded-for", b"203.0.113.10")],
    })
    assert get_client_ip(request) == "127.0.0.1"


def test_air_quality_caches_estimate_without_sending_preference_data(monkeypatch):
    air_quality.cache.clear()
    requested = []

    def mock_get(url, *, params, timeout):
        requested.append((url, params, timeout))
        return httpx.Response(200, request=httpx.Request("GET", url), json={
            "current": {"us_aqi": 101, "pm2_5": 18, "pm10": 28, "time": "2026-12-01T10:00"},
        })

    monkeypatch.setattr(air_quality.httpx, "get", mock_get)
    result = air_quality.lookup((44.9, 65.5))
    assert result.category == "sensitive"
    assert air_quality.lookup((44.9, 65.5)).pm10 == 28
    assert len(requested) == 1
    assert set(requested[0][1]) == {"current", "latitude", "longitude", "timezone"}


def test_assistant_history_is_private(client, db_session, monkeypatch):
    monkeypatch.delenv("ASSISTANT_LOCAL_MODEL", raising=False)
    monkeypatch.setattr(assistant, "check_rate_limit", lambda *args, **kwargs: None)
    first = User(name="First", email="first-assistant@gmail.com")
    second = User(name="Second", email="second-assistant@gmail.com")
    db_session.add_all([first, second])
    db_session.commit()
    response = client.post("/assistant/messages", headers=headers(first), json={"text": "Explain SpO2", "language": "en"})
    assert response.status_code == 201
    assert "oxygen" in response.json()["messages"][1]["text"]
    assert client.get("/assistant/messages", headers=headers(second)).json() == []
    assert len(client.get("/assistant/messages", headers=headers(first)).json()) == 2


def test_assistant_local_model_gets_only_topic_labels(monkeypatch):
    requests = []

    class LocalModel:
        def __init__(self, **options):
            assert not options["trust_env"] and not options["follow_redirects"]

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, url, *, json):
            requests.append(json)
            assert url.startswith("http://127.0.0.1:")
            return httpx.Response(200, request=httpx.Request("POST", url), json={"message": {"content": "steps"}})

    monkeypatch.setenv("ASSISTANT_LOCAL_MODEL", "local-test-model")
    monkeypatch.setattr(assistant.httpx, "Client", LocalModel)
    assert assistant.classify("Steps from a fictional account user, 4212 steps") == ("steps", "local_model")
    assert requests[0]["messages"][1]["content"] == "Choose one of these topics: steps"


def test_signed_sos_is_idempotent_and_scoped(client, db_session, monkeypatch):
    monkeypatch.setattr(device_events, "check_rate_limit", lambda *args, **kwargs: None)
    monkeypatch.delenv("ENABLE_TEST_SOS", raising=False)
    monkeypatch.delenv("SOS_EMAIL_ENABLED", raising=False)
    private = ec.generate_private_key(ec.SECP256R1())
    public_pem = private.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    first = User(name="Owner", email="sos-owner@gmail.com")
    other = User(name="Other", email="sos-other@gmail.com")
    db_session.add_all([first, other])
    db_session.flush()
    bracelet = Bracelet(name="Bracelet", serial_number="sh-test-001", user_id=first.id,
                        device_key_hash="unused in test", device_public_key=public_pem.decode())
    db_session.add(bracelet)
    db_session.commit()
    first_headers = headers(first)
    assert client.post("/notifications/test-sos/" + str(bracelet.id), headers=first_headers, json={}).status_code == 404
    assert client.post("/sos/contacts", headers=first_headers,
                       json={"name": "Contact", "email": "sos-contact@gmail.com"}).status_code == 201
    payload = f"v1:{bracelet.serial_number}:{'1' * 32}:sos"
    signed = private.sign(payload.encode(), ec.ECDSA(hashes.SHA256())).hex()
    path = f"/bracelets/{bracelet.id}/device-events"
    assert client.post(path, headers=headers(other), json={"payload": payload, "signature": signed}).status_code == 404
    assert client.post(path, headers=first_headers,
                       json={"payload": payload.replace("1" * 32, "2" * 32), "signature": signed}).status_code == 403
    assert client.post(path, headers=first_headers, json={"payload": payload, "signature": signed}).json()["status"] == "received"
    assert client.post(path, headers=first_headers, json={"payload": payload, "signature": signed}).json()["status"] == "already_received"
    assert client.get("/sos/events", headers=headers(other)).json() == []
    events = client.get("/sos/events", headers=first_headers).json()
    assert len(events) == 1 and events[0]["deliveries"] == ["not_configured"]

    demo = client.post(path, headers=first_headers, json={"payload": "89,98,85", "signature": signed})
    assert demo.status_code == 422
    reading = f"v1:{bracelet.serial_number}:{'3' * 32}:sample:81,97.5,80"
    proof = private.sign(reading.encode(), ec.ECDSA(hashes.SHA256())).hex()
    assert client.post(path, headers=first_headers, json={"payload": reading, "signature": proof}).status_code == 200
    readings = client.get(f"/bracelets/{bracelet.id}/measurements", headers=first_headers).json()
    assert len(readings) == 1
    assert readings[0]["source"] == "ble_signed"


@pytest.mark.skipif(os.getenv("SMARTHEALTH_POSTGRES_TEST") != "1", reason="Requires a disposable PostgreSQL database")
def test_postgresql_activity_limits_and_password_reset(monkeypatch):
    from backend.delivery import cleanup_expired_auth_records
    from backend.routers import auth

    result = []
    monkeypatch.setenv("PASSWORD_RESET_SECRET", "synthetic-only")
    monkeypatch.setenv("RATE_LIMIT_SECRET", "synthetic-test-only")
    monkeypatch.setattr(auth, "send_reset_email", lambda address, code: result.append((address, code)))
    email = "mvp-postgres-user@gmail.com"
    password = "synthetic first password"
    with SessionLocal() as db:
        user = User(name="Postgres", email=email, password_hash=hash_password(password))
        db.add(user)
        now = datetime.now(timezone.utc)
        expired_key = make_rate_limit_key("expired_test", "user")
        db.add(RateLimit(key=expired_key, request_count=1, window_started_at=now, expires_at=now - timedelta(seconds=1)))
        db.commit()
        bearer = headers(user)

    with TestClient(app) as http:
        assert http.put("/activity/settings", headers=bearer, json={"daily_goal": 5, "time_zone": "Asia/Qyzylorda"}).status_code == 200
        day = http.get("/activity", headers=bearer).json()["today"]
        first = {"day": day, "steps": 7, "source": "ios_pedometer"}
        assert http.put("/activity/steps", headers=bearer, json=first).status_code == 200
        assert http.put("/activity/steps", headers=bearer, json={**first, "steps": 3, "source": "android_foreground"}).json()["steps"] == 7
        stats = http.get("/activity", headers=bearer).json()
        assert stats["current_streak"] == stats["longest_streak"] == 1
        assert len(stats["history"]) == 1
        activity_notices = [row for row in http.get("/notifications", headers=bearer).json() if row["category"] == "activity"]
        assert len(activity_notices) == 1 and activity_notices[0]["bracelet_id"] is None

        generic = http.post("/auth/forgot-password", json={"email": email})
        unknown = http.post("/auth/forgot-password", json={"email": "mvp-postgres-unknown@gmail.com"})
        assert generic.status_code == unknown.status_code == 200
        assert generic.json() == unknown.json()
        assert len(result) == 1
        change = {"email": email, "code": result[0][1], "new_password": "synthetic new password"}
        with SessionLocal() as db:
            reset = db.query(PasswordResetToken).filter_by(user_id=user.id).one()
            original = reset.expires_at
            reset.expires_at = now - timedelta(seconds=1)
            db.commit()
        assert http.post("/auth/reset-password", json=change).status_code == 400
        with SessionLocal() as db:
            reset = db.query(PasswordResetToken).filter_by(user_id=user.id).one()
            reset.expires_at = original
            db.commit()
        assert http.post("/auth/reset-password", json=change).status_code == 200
        assert http.get("/auth/me", headers=bearer).status_code == 401
        assert http.post("/auth/reset-password", json=change).status_code == 400

        for _ in range(5):
            assert http.post("/auth/login", json={"email": email, "password": "wrong password"}).status_code == 401
        limited = http.post("/auth/login", json={"email": email, "password": change["new_password"]})
        assert limited.status_code == 429 and int(limited.headers["Retry-After"]) > 0

    cleanup_expired_auth_records()
    with SessionLocal() as db:
        assert db.get(RateLimit, expired_key) is None
        assert db.get(RateLimit, make_rate_limit_key("login_email", email)) is not None


@pytest.mark.skipif(os.getenv("SMARTHEALTH_POSTGRES_TEST") != "1", reason="Requires a disposable PostgreSQL database")
def test_registration_is_neutral_and_requires_email_code(monkeypatch):
    from backend.routers import auth

    monkeypatch.setenv("PASSWORD_RESET_SECRET", "synthetic-test-only")
    monkeypatch.setenv("RATE_LIMIT_SECRET", "synthetic-test-only")
    sent = []
    monkeypatch.setattr(auth, "send_email", lambda email, subject, content: sent.append(email))
    monkeypatch.setattr(auth, "generate_reset_code", lambda: "647058")
    email = "new-registration-test@gmail.com"
    password = "synthetic registration password"
    details = {"email": email, "password": password, "name": "New registration"}
    with TestClient(app) as http:
        registered = http.post("/auth/register", json={**details, "email": "migration-test@gmail.com"})
        new = http.post("/auth/register", json=details)
        assert registered.status_code == new.status_code == 202 and registered.json() == new.json()
        assert sent == [email]
        assert http.post("/auth/login", json={"email": email, "password": password}).status_code == 401
        assert http.post("/auth/register/confirm", json={"email": email, "password": password, "code": "111222"}).status_code == 400
        correct = {"email": email, "password": password, "code": "647058"}
        assert http.post("/auth/register/confirm", json=correct).status_code == 201
        assert http.post("/auth/register/confirm", json=correct).status_code == 400
        assert http.post("/auth/login", json={"email": email, "password": password}).status_code == 200
    with SessionLocal() as db:
        assert db.get(PendingRegistration, email) is None


@pytest.mark.skipif(os.getenv("SMARTHEALTH_POSTGRES_TEST") != "1", reason="Requires a disposable PostgreSQL database")
def test_brevo_error_returns_neutral_message_and_rolls_back(monkeypatch):
    from backend.routers import auth

    def rejected(_email, _code):
        raise httpx.ConnectTimeout("Simulated Brevo failure")

    monkeypatch.setenv("PASSWORD_RESET_SECRET", "synthetic-test-only")
    monkeypatch.setenv("RATE_LIMIT_SECRET", "synthetic-test-only")
    monkeypatch.setattr(auth, "send_reset_email", rejected)
    email = "mvp-brevo-test@gmail.com"
    with SessionLocal() as db:
        user = User(name="Brevo", email=email, password_hash=hash_password("synthetic password for delivery"))
        db.add(user)
        db.commit()
        owner_id = user.id
    with TestClient(app) as http:
        attempted = http.post("/auth/forgot-password", json={"email": email})
        unknown = http.post("/auth/forgot-password", json={"email": "mvp-brevo-missing@gmail.com"})
        assert attempted.status_code == unknown.status_code == 200
        assert attempted.json() == unknown.json()
    with SessionLocal() as db:
        assert db.query(PasswordResetToken).filter_by(user_id=owner_id).one_or_none() is None


@pytest.mark.skipif(os.getenv("SMARTHEALTH_POSTGRES_TEST") != "1", reason="Requires a disposable PostgreSQL database")
def test_push_and_settings_use_private_notifications(monkeypatch):
    from backend import delivery
    from backend.event_notifications import add_notification

    password = "synthetic password for settings"
    monkeypatch.setenv("RATE_LIMIT_SECRET", "synthetic-test-only")
    monkeypatch.setenv("EXPO_PUSH_ENABLED", "1")
    sent = []

    def accepted(url, *, json, headers, timeout):
        sent.extend(json)
        return httpx.Response(200, request=httpx.Request("POST", url), json={"data": [{"status": "ok"}]})

    monkeypatch.setattr(delivery.httpx, "post", accepted)
    with SessionLocal() as db:
        user = User(name="Settings", email="settings-mvp@gmail.com", password_hash=hash_password(password))
        db.add(user)
        db.commit()
        owner_id = user.id
        bearer = headers(user)
    with TestClient(app) as http:
        settings = http.get("/settings", headers=bearer).json()
        updated = {"name": "Confirmed name", "preferences": {**settings["preferences"], "language": "kk"}}
        result = http.put("/settings", headers=bearer, json=updated)
        assert result.status_code == 200 and result.json()["preferences"]["language"] == "kk"
        token = "ExpoPushToken[synthetic_fixture_0000]"
        assert http.put("/notifications/push-token", headers=bearer, json={"token": token}).status_code == 204
        with SessionLocal() as db:
            add_notification(db, owner_id, "measurement_alerts", "Synthetic private measurement 147")
            db.commit()
        for _ in range(5):
            if sent:
                break
            delivery.deliver_push()
        assert len(sent) == 1 and sent[0]["to"] == token and "147" not in sent[0]["body"]
        history = http.get("/notifications", headers=bearer).json()
        assert len(history) == 1 and history[0]["push_status"] == "submitted"
        response = http.request("DELETE", "/notifications/push-token", headers=bearer, json={"token": token})
        assert response.status_code == 204
        changed = http.post("/settings/password", headers=bearer, json={
            "current_password": password, "new_password": "synthetic replacement password",
        })
        assert changed.status_code == 200
        assert http.get("/settings", headers=bearer).status_code == 401
