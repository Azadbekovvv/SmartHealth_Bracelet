import logging
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import User, PasswordResetToken

from backend.schemas import (
    LoginRequest,
    RegisterRequest,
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

from backend.email_service import send_reset_email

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

@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
def register(
    data: RegisterRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    email = str(data.email).lower()

    check_rate_limit(
        action="register_ip",
        identifier=get_client_ip(request),
        limit=5,
        window_seconds=3600,
    )

    existing_user = db.scalar(
        select(User).where(User.email == email)
    )

    if existing_user is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Пользователь с таким email уже существует",
        )

    user = User(
        name=data.name,
        email=email,
        password_hash=hash_password(data.password),
    )

    db.add(user)

    try:
        db.commit()

    except IntegrityError:
        db.rollback()

        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Не удалось создать пользователя: конфликт данных",
        )

    db.refresh(user)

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
        user.password_hash if user is not None else DUMMY_HASH
    )

    password_is_valid = verify_password(
        data.password,
        stored_hash,
    )

    if user is None or not password_is_valid:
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
    db: Session = Depends(get_db),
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

    response = MessageResponse(
        message="Если аккаунт существует, код отправлен на почту"
    )

    user = db.scalar(
        select(User)
        .where(User.email == email)
        .with_for_update()
    )

    if user is None:
        return response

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
            return response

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

    try:
        db.flush()

        send_reset_email(
            user.email,
            code,
        )

        db.commit()

    except httpx.HTTPError:
        db.rollback()

        logger.warning(
            "Password reset email delivery failed"
        )

    return response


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

    if user is None:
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