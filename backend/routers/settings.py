from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import LoginIdentity, PasswordResetToken, User, UserPreferences
from backend.rate_limiter import check_rate_limit, get_client_ip
from backend.schemas import MessageResponse
from backend.security import DUMMY_HASH, get_current_user, hash_password, verify_password


router = APIRouter(prefix="/settings", tags=["Настройки"])


class Preferences(BaseModel):
    language: Literal["ru", "kk", "en"] = "ru"
    theme: Literal["light", "contrast"] = "light"
    battery: bool = True
    connection: bool = True
    activity: bool = True
    measurement_alerts: bool = True
    sos: bool = True


class AccountSettings(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    preferences: Preferences = Field(default_factory=Preferences)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Укажите имя")
        return value


class AccountResponse(AccountSettings):
    has_password: bool
    google_linked: bool


class LanguagePreference(BaseModel):
    language: Literal["ru", "kk", "en"]


class ChangePassword(BaseModel):
    current_password: str = Field(min_length=1, max_length=128, repr=False)
    new_password: str = Field(min_length=8, max_length=128, repr=False)


def read_preferences(db: Session, user_id: int) -> Preferences:
    record = db.get(UserPreferences, user_id)
    return Preferences.model_validate(record.settings) if record else Preferences()


def account_response(db: Session, user: User) -> AccountResponse:
    linked = db.scalar(select(LoginIdentity.subject).where(
        LoginIdentity.user_id == user.id, LoginIdentity.provider == "google",
    ))
    return AccountResponse(
        name=user.name, has_password=user.password_hash is not None,
        google_linked=linked is not None, preferences=read_preferences(db, user.id),
    )


@router.get("", response_model=AccountResponse)
def account(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return account_response(db, user)


@router.put("", response_model=AccountResponse)
def save_account(data: AccountSettings, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True))
    user.name = data.name
    existing = db.get(UserPreferences, user.id)
    if not existing:
        db.add(UserPreferences(user_id=user.id, settings=data.preferences.model_dump()))
    else:
        existing.settings = data.preferences.model_dump()
    db.commit()
    return account_response(db, user)


@router.patch("/language", response_model=LanguagePreference)
def save_language(data: LanguagePreference, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    check_rate_limit("settings_language", str(user.id), limit=30, window_seconds=60)
    db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    record = db.get(UserPreferences, user.id)
    if record is None:
        db.add(UserPreferences(user_id=user.id, settings=Preferences(language=data.language).model_dump()))
    else:
        record.settings = {**record.settings, "language": data.language}
    db.commit()
    return data


@router.post("/password", response_model=MessageResponse)
def change_password(
    data: ChangePassword, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    check_rate_limit("change_password_ip", get_client_ip(request), limit=20, window_seconds=900)
    check_rate_limit("change_password_user", str(user.id), limit=5, window_seconds=900)
    user = db.scalar(select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True))
    matches = verify_password(data.current_password, user.password_hash or DUMMY_HASH)
    if not user.password_hash or not matches:
        raise HTTPException(403, "Не удалось подтвердить текущий пароль")
    user.password_hash = hash_password(data.new_password)
    user.token_version += 1
    reset = db.scalar(select(PasswordResetToken).where(PasswordResetToken.user_id == user.id))
    if reset:
        reset.used = True
        reset.expires_at = datetime.now(timezone.utc)
    db.commit()
    return MessageResponse(message="Пароль изменён. Войдите снова.")
