import hashlib
import hmac
import logging
import os
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from backend.database import SessionLocal, get_db
from backend.models import PendingRegistration, User, PasswordResetToken

from backend.schemas import (
    LoginRequest,
    RegisterRequest,
    ConfirmRegistration,
    TokenResponse,
    UserResponse,
    ForgotPasswordRequest,
    ResetPasswordRequest,
    MessageResponse,
)

from backend.security import (
    DUMMY_HASH,
    create_access_token,
    get_current_user,
    hash_password,
    verify_password,
)

from backend.email_service import send_email, send_reset_email

from backend.password_reset import (
    generate_reset_code,
    hash_reset_code,
    verify_reset_code,
    get_reset_expiration,
    RESET_CODE_MAX_ATTEMPTS,
    RESET_CODE_RESEND_SECONDS,
)

from backend.rate_limiter import (
    check_rate_limit,
    get_client_ip,
)


logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/auth",
    tags=["Авторизация"],
)


# ==========================================
# REGISTER
# ==========================================

def registration_hash(email: str, code: str) -> str:
    secret = os.environ["PASSWORD_RESET_SECRET"].encode()
    message = f"signup:{email}:{code}".encode()
    return hmac.new(secret, message, hashlib.sha256).hexdigest()


def issue_registration(email: str, name: str, password: str) -> None:
    try:
        with SessionLocal() as db:
            if db.scalar(select(User.id).where(User.email == email)) is not None:
                return
            pending = db.get(PendingRegistration, email, with_for_update=True)
            now = datetime.now(timezone.utc)
            if pending and (now - pending.created_at).total_seconds() < RESET_CODE_RESEND_SECONDS:
                return
            if pending is None:
                pending = PendingRegistration(email=email)
                db.add(pending)
            code = generate_reset_code()
            pending.name = name
            pending.password_hash = hash_password(password)
            pending.code_hash = registration_hash(email, code)
            pending.created_at = now
            pending.expires_at = get_reset_expiration()
            pending.attempts = 0
            db.flush()
            send_email(
                email, "SmartHealth — подтверждение email",
                f"<p>Код регистрации: <strong>{code}</strong>.</p><p>Код действует 10 минут. Если вы не запрашивали регистрацию, проигнорируйте письмо.</p>",
            )
            db.commit()
    except (httpx.HTTPError, SQLAlchemyError, KeyError):
        logger.warning("Registration code could not be prepared or delivered")


@router.post("/register", response_model=MessageResponse, status_code=status.HTTP_202_ACCEPTED)
def register(data: RegisterRequest, request: Request, tasks: BackgroundTasks):
    email = str(data.email).lower()
    check_rate_limit("register_ip", get_client_ip(request), limit=50, window_seconds=3600)
    check_rate_limit("register_email", email, limit=3, window_seconds=900)
    tasks.add_task(issue_registration, email, data.name, data.password)
    return MessageResponse(message="Если регистрация доступна, код будет отправлен на почту")


@router.post("/register/confirm", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def complete_registration(data: ConfirmRegistration, request: Request, db: Session = Depends(get_db)):
    email = str(data.email).lower()
    check_rate_limit("register_confirm_ip", get_client_ip(request), limit=30, window_seconds=900)
    check_rate_limit("register_confirm_email", email, limit=10, window_seconds=900)
    invalid = HTTPException(400, "Неверный или недействительный код регистрации")
    pending = db.get(PendingRegistration, email, with_for_update=True)
    if not pending or pending.attempts >= RESET_CODE_MAX_ATTEMPTS or pending.expires_at <= datetime.now(timezone.utc):
        raise invalid
    code_matches = hmac.compare_digest(registration_hash(email, data.code), pending.code_hash)
    if not code_matches or not verify_password(data.password, pending.password_hash):
        pending.attempts += 1
        db.commit()
        raise invalid
    user = User(name=pending.name, email=email, password_hash=pending.password_hash)
    db.add(user)
    db.delete(pending)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise invalid from exc
    return user



# ==========================================
# LOGIN
# ==========================================

@router.post(
    "/login",
    response_model=TokenResponse,
)
def login(
    data: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    email = str(data.email).lower()

    check_rate_limit(
        action="login_ip",
        identifier=get_client_ip(request),
        limit=30,
        window_seconds=300,
    )

    check_rate_limit(
        action="login_email",
        identifier=email,
        limit=5,
        window_seconds=300,
    )

    user = db.scalar(
        select(User).where(User.email == email)
    )

    stored_hash = (
        user.password_hash if user is not None and user.password_hash is not None else DUMMY_HASH
    )

    password_is_valid = verify_password(
        data.password,
        stored_hash,
    )

    if user is None or user.password_hash is None or not password_is_valid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный email или пароль",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return TokenResponse(
        access_token=create_access_token(
            user.id,
            user.token_version,
        )
    )


# ==========================================
# USER PROFILE
# ==========================================

@router.get(
    "/me",
    response_model=UserResponse,
)
def get_my_profile(
    current_user: User = Depends(get_current_user),
):
    return current_user


# ==========================================
# FORGOT PASSWORD
# ==========================================

@router.post(
    "/forgot-password",
    response_model=MessageResponse,
)
def forgot_password(
    data: ForgotPasswordRequest,
    request: Request,
    tasks: BackgroundTasks,
):
    email = str(data.email).lower()

    check_rate_limit(
        action="forgot_password_ip",
        identifier=get_client_ip(request),
        limit=10,
        window_seconds=900,
    )

    check_rate_limit(
        action="forgot_password_email",
        identifier=email,
        limit=3,
        window_seconds=900,
    )

    tasks.add_task(issue_reset_code, email)
    return MessageResponse(message="Если аккаунт поддерживает восстановление, код будет отправлен на почту")


def issue_reset_code(email: str) -> None:
    try:
        with SessionLocal() as db:
            save_and_send_reset_code(email, db)
    except (httpx.HTTPError, SQLAlchemyError, KeyError):
        logger.warning("Password reset email could not be prepared or delivered")


def save_and_send_reset_code(email: str, db: Session) -> None:
    user = db.scalar(
        select(User)
        .where(User.email == email)
        .with_for_update()
    )

    if user is None or user.password_hash is None:
        return

    now = datetime.now(timezone.utc)

    reset_token = db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id
        )
    )

    if reset_token is not None:
        elapsed = (
            now - reset_token.created_at
        ).total_seconds()

        if elapsed < RESET_CODE_RESEND_SECONDS:
            return

    code = generate_reset_code()

    if reset_token is None:
        reset_token = PasswordResetToken(
            user_id=user.id,
        )

        db.add(reset_token)

    reset_token.code_hash = hash_reset_code(
        code,
        user.id,
    )

    reset_token.expires_at = get_reset_expiration()
    reset_token.attempts = 0
    reset_token.used = False
    reset_token.created_at = now

    db.flush()
    send_reset_email(user.email, code)
    db.commit()


# ==========================================
# RESET PASSWORD
# ==========================================

@router.post(
    "/reset-password",
    response_model=MessageResponse,
)
def reset_password(
    data: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    email = str(data.email).lower()

    check_rate_limit(
        action="reset_password_ip",
        identifier=get_client_ip(request),
        limit=30,
        window_seconds=900,
    )

    check_rate_limit(
        action="reset_password_email",
        identifier=email,
        limit=10,
        window_seconds=900,
    )

    invalid_code = HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Неверный или недействительный код",
    )

    user = db.scalar(
        select(User)
        .where(User.email == email)
        .with_for_update()
    )

    if user is None or user.password_hash is None:
        raise invalid_code

    reset_token = db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id
        )
    )

    now = datetime.now(timezone.utc)

    if (
        reset_token is None
        or reset_token.used
        or reset_token.expires_at <= now
        or reset_token.attempts >= RESET_CODE_MAX_ATTEMPTS
    ):
        raise invalid_code

    if not verify_reset_code(
        data.code,
        user.id,
        reset_token.code_hash,
    ):
        reset_token.attempts += 1

        if reset_token.attempts >= RESET_CODE_MAX_ATTEMPTS:
            reset_token.used = True

        db.commit()

        raise invalid_code

    user.password_hash = hash_password(
        data.new_password
    )

    user.token_version += 1

    reset_token.used = True

    db.commit()

    return MessageResponse(
        message="Пароль успешно изменён"
    )
