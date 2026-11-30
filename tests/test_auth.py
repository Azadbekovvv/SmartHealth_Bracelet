from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from backend.models import LoginIdentity, User
from backend.routers import auth, google_auth
from backend.security import create_access_token, hash_password


WEB_CLIENT = "test-web-client.apps.googleusercontent.com"


@pytest.fixture
def google_signing_key(monkeypatch):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    monkeypatch.setenv("GOOGLE_WEB_CLIENT_ID", WEB_CLIENT)
    monkeypatch.setattr(google_auth, "check_rate_limit", lambda *args, **kwargs: None)
    monkeypatch.setattr(
        google_auth.google_keys, "get_signing_key_from_jwt",
        lambda token: SimpleNamespace(key=key.public_key()),
    )
    return key


def google_credential(client, key, *, challenge="/auth/google/challenge", headers=None, **overrides):
    response = client.post(challenge, headers=headers)
    assert response.status_code == 200
    nonce = response.json()["nonce"]
    now = datetime.now(timezone.utc)
    claims = {
        "iss": "https://accounts.google.com", "aud": WEB_CLIENT,
        "sub": "google-test-subject", "nonce": nonce,
        "iat": now, "exp": now + timedelta(minutes=2),
        "email": "testing.smarthealth@gmail.com", "email_verified": True,
        "name": "Test SmartHealth",
    }
    claims.update(overrides)
    return {"id_token": jwt.encode(claims, key, algorithm="RS256"), "nonce": nonce}


def test_google_registration_sign_in_and_challenge_replay(client, google_signing_key):
    credential = google_credential(client, google_signing_key)
    response = client.post("/auth/google", json=credential)
    assert response.status_code == 200
    bearer = {"Authorization": "Bearer " + response.json()["access_token"]}
    profile = client.get("/auth/me", headers=bearer)
    assert profile.json()["email"] == "testing.smarthealth@gmail.com"
    assert client.post("/auth/google", json=credential).status_code == 401

    second_credential = google_credential(client, google_signing_key, email="changed.email@gmail.com")
    second = client.post("/auth/google", json=second_credential)
    assert second.status_code == 200
    second_headers = {"Authorization": "Bearer " + second.json()["access_token"]}
    assert client.get("/auth/me", headers=second_headers).json()["id"] == profile.json()["id"]


@pytest.mark.parametrize("claims", [
    {"aud": "another-client"},
    {"iss": "https://untrusted.invalid"},
    {"nonce": "wrong-nonce"},
    {"email_verified": False},
    {"exp": datetime(2020, 1, 1, tzinfo=timezone.utc)},
])
def test_google_rejects_bad_claims(client, google_signing_key, claims):
    assert client.post("/auth/google", json=google_credential(client, google_signing_key, **claims)).status_code == 401


def test_google_does_not_link_by_email(client, db_session, google_signing_key, monkeypatch):
    monkeypatch.setattr(auth, "check_rate_limit", lambda *args, **kwargs: None)
    password = "standalone test password"
    user = User(email="testing.smarthealth@gmail.com", name="Existing", password_hash=hash_password(password))
    db_session.add(user)
    db_session.commit()
    data = google_credential(client, google_signing_key)
    assert client.post("/auth/google", json=data).status_code == 409
    assert db_session.get(LoginIdentity, ("google", "google-test-subject")) is None

    login = client.post("/auth/login", json={"email": user.email, "password": password})
    assert login.status_code == 200
    headers = {"Authorization": "Bearer " + login.json()["access_token"]}
    data = google_credential(client, google_signing_key, challenge="/auth/google/link/challenge", headers=headers)
    assert client.post("/auth/google/link", headers=headers, json={**data, "password": "wrong"}).status_code == 401
    data = google_credential(client, google_signing_key, challenge="/auth/google/link/challenge", headers=headers)
    assert client.post("/auth/google/link", headers=headers, json={**data, "password": password}).status_code == 200
    db_session.expire_all()
    assert db_session.get(LoginIdentity, ("google", "google-test-subject")).user_id == user.id


def test_jwt_revocation_and_validation_redaction(client, db_session):
    user = User(email="version@gmail.com", name="Version", token_version=2)
    db_session.add(user)
    db_session.commit()
    token = create_access_token(user.id, 1)
    assert client.get("/auth/me", headers={"Authorization": "Bearer " + token}).status_code == 401
    private_input = "SHOULD_NOT_ECHO"
    response = client.post("/auth/google", json={"nonce": private_input, "id_token": private_input})
    assert response.status_code == 422
    assert private_input not in response.text


def test_google_rejects_an_untrusted_browser_origin(client, google_signing_key):
    response = client.post("/auth/google/challenge", headers={"Origin": "https://not-smarthealth.invalid"})
    assert response.status_code == 403
