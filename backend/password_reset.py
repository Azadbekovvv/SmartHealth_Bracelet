import hashlib
import hmac
import os
import secrets

from datetime import datetime, timedelta, timezone


RESET_CODE_EXPIRE_MINUTES = 10
RESET_CODE_MAX_ATTEMPTS = 5
RESET_CODE_RESEND_SECONDS = 60


def generate_reset_code() -> str:
    return f"{secrets.randbelow(1000000):06d}"


def hash_reset_code(code: str, user_id: int) -> str:
    secret = os.environ["PASSWORD_RESET_SECRET"]

    message = f"{user_id}:{code}".encode("utf-8")

    return hmac.new(
        secret.encode("utf-8"),
        message,
        hashlib.sha256,
    ).hexdigest()


def verify_reset_code(
    code: str,
    user_id: int,
    code_hash: str,
) -> bool:
    calculated_hash = hash_reset_code(code, user_id)

    return hmac.compare_digest(
        calculated_hash,
        code_hash,
    )


def get_reset_expiration() -> datetime:
    return datetime.now(timezone.utc) + timedelta(
        minutes=RESET_CODE_EXPIRE_MINUTES
    )