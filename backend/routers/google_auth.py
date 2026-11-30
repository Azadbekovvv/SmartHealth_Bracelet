import hashlib
import os
import secrets
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, TypeAdapter, ValidationError
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import LoginChallenge, LoginIdentity, User
from backend.origins import allowed_origins
from backend.rate_limiter import check_rate_limit, get_client_ip
from backend.schemas import MessageResponse, TokenResponse
from backend.security import DUMMY_HASH, create_access_token, get_current_user, verify_password


router = APIRouter(prefix="/auth/google", tags=["Авторизация"])
google_keys = jwt.PyJWKClient("https://www.googleapis.com/oauth2/v3/certs", timeout=5)
google_issuers = ("https://accounts.google.com", "accounts.google.com")
email_type = TypeAdapter(EmailStr)


class ChallengeResponse(BaseModel):
    nonce: str


class GoogleCredential(BaseModel):
    id_token: str = Field(min_length=20, max_length=8192, repr=False)
    nonce: str = Field(pattern=r"^[a-f0-9]{64}$")


class GoogleLinkRequest(GoogleCredential):
    password: str = Field(min_length=1, max_length=128, repr=False)


def check_google_request(request: Request, action: str) -> str:
    client_id = os.getenv("GOOGLE_WEB_CLIENT_ID", "").strip()
    if not client_id:
        raise HTTPException(503, "Вход через Google пока не настроен")
    origin = request.headers.get("origin")
    if origin is not None and origin not in allowed_origins():
        raise HTTPException(403, "Недопустимый источник запроса")
    check_rate_limit(action, get_client_ip(request), limit=30, window_seconds=300)
    return client_id


def begin_challenge(db: Session, user_id: int | None = None) -> ChallengeResponse:
    nonce = secrets.token_hex(32)
    db.add(LoginChallenge(
        digest=hashlib.sha256(nonce.encode()).hexdigest(),
        user_id=user_id,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
    ))
    db.commit()
    return ChallengeResponse(nonce=nonce)


def verify_google_token(id_token: str, client_id: str) -> dict:
    try:
        if jwt.get_unverified_header(id_token).get("alg") != "RS256":
            raise jwt.InvalidAlgorithmError
        key = google_keys.get_signing_key_from_jwt(id_token)
        claims = jwt.decode(
            id_token, key.key, algorithms=["RS256"], audience=client_id,
            issuer=google_issuers, leeway=15,
            options={"require": ["aud", "exp", "iat", "iss", "sub", "nonce"], "strict_aud": True},
        )
        presenters = {
            client_id, os.getenv("GOOGLE_ANDROID_CLIENT_ID"), os.getenv("GOOGLE_IOS_CLIENT_ID"),
        } - {None, ""}
        if claims.get("azp", client_id) not in presenters:
            raise jwt.InvalidTokenError
        if not 1 <= len(claims["sub"]) <= 255 or claims.get("email_verified") is not True:
            raise jwt.InvalidTokenError
        claims["email"] = str(email_type.validate_python(claims.get("email"))).lower()
        return claims
    except (jwt.PyJWKClientConnectionError, NotImplementedError) as exc:
        raise HTTPException(503, "Проверка Google временно недоступна") from exc
    except (jwt.PyJWTError, ValidationError, TypeError, ValueError) as exc:
        raise HTTPException(401, "Недействительное подтверждение Google") from exc


def consume_google_credential(
    data: GoogleCredential, client_id: str, db: Session, user_id: int | None = None,
) -> dict:
    digest = hashlib.sha256(data.nonce.encode()).hexdigest()
    challenge = db.scalar(select(LoginChallenge.digest).where(
        LoginChallenge.digest == digest,
        LoginChallenge.user_id == user_id,
        LoginChallenge.expires_at > datetime.now(timezone.utc),
    ))
    if challenge is None:
        raise HTTPException(401, "Запрос Google истёк или уже использован")
    claims = verify_google_token(data.id_token, client_id)
    token_nonce = claims["nonce"]
    if not isinstance(token_nonce, str) or not secrets.compare_digest(token_nonce.encode(), data.nonce.encode()):
        raise HTTPException(401, "Недействительное подтверждение Google")
    consumed = db.execute(delete(LoginChallenge).where(
        LoginChallenge.digest == digest,
        LoginChallenge.user_id == user_id,
        LoginChallenge.expires_at > datetime.now(timezone.utc),
    ).returning(LoginChallenge.digest)).scalar_one_or_none()
    db.commit()
    if consumed is None:
        raise HTTPException(401, "Запрос Google истёк или уже использован")
    return claims


@router.post("/challenge", response_model=ChallengeResponse)
def create_google_challenge(request: Request, db: Session = Depends(get_db)):
    check_google_request(request, "google_challenge")
    return begin_challenge(db)


@router.post("", response_model=TokenResponse)
def google_sign_in(data: GoogleCredential, request: Request, db: Session = Depends(get_db)):
    client_id = check_google_request(request, "google_sign_in")
    claims = consume_google_credential(data, client_id, db)
    subject, email = claims["sub"], claims["email"]
    identity = db.get(LoginIdentity, ("google", subject))
    if identity is not None:
        user = db.get(User, identity.user_id)
        return TokenResponse(access_token=create_access_token(user.id, user.token_version))

    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise HTTPException(409, "Войдите с паролем и привяжите Google в настройках аккаунта")
    hosted_domain = claims.get("hd")
    if not email.endswith("@gmail.com") and not (isinstance(hosted_domain, str) and hosted_domain):
        raise HTTPException(409, "Зарегистрируйтесь с email и привяжите Google в настройках аккаунта")
    name = claims.get("name")
    name = name.strip()[:100] if isinstance(name, str) else ""
    user = User(email=email, name=name or email.split("@")[0][:100])
    try:
        db.add(user)
        db.flush()
        db.add(LoginIdentity(provider="google", subject=subject, user_id=user.id))
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Повторите вход или привяжите Google после входа с паролем") from exc
    return TokenResponse(access_token=create_access_token(user.id, user.token_version))


@router.post("/link/challenge", response_model=ChallengeResponse)
def create_google_link_challenge(
    request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    check_google_request(request, "google_link_challenge")
    return begin_challenge(db, user.id)


@router.post("/link", response_model=MessageResponse)
def link_google(
    data: GoogleLinkRequest, request: Request,
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    client_id = check_google_request(request, "google_link_ip")
    check_rate_limit("google_link_user", str(user.id), limit=5, window_seconds=300)
    claims = consume_google_credential(data, client_id, db, user.id)
    current_version = user.token_version
    locked_user = db.scalar(
        select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True)
    )
    stored_hash = locked_user.password_hash if locked_user else None
    password_ok = verify_password(data.password, stored_hash or DUMMY_HASH)
    if not locked_user or not stored_hash or not password_ok or locked_user.token_version != current_version:
        raise HTTPException(401, "Не удалось подтвердить текущий пароль")
    if claims["email"] != locked_user.email:
        raise HTTPException(409, "Email Google должен совпадать с email в SmartHealth")
    identity = db.get(LoginIdentity, ("google", claims["sub"]))
    if identity is not None and identity.user_id == locked_user.id:
        return MessageResponse(message="Google уже привязан")
    try:
        db.add(LoginIdentity(provider="google", subject=claims["sub"], user_id=locked_user.id))
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Не удалось привязать этот аккаунт Google") from exc
    return MessageResponse(message="Google привязан")
