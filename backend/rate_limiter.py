import hashlib
import hmac
import math
import os
from ipaddress import ip_address

from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, Request, status
from sqlalchemy import case, delete
from sqlalchemy.dialects.postgresql import insert

from backend.database import SessionLocal
from backend.models import RateLimit


def make_rate_limit_key(
    action: str,
    identifier: str,
) -> str:
    secret = os.environ["RATE_LIMIT_SECRET"]

    message = f"{action}:{identifier}".encode("utf-8")

    digest = hmac.new(
        secret.encode("utf-8"),
        message,
        hashlib.sha256,
    ).hexdigest()

    return f"{action}:{digest}"


def get_client_ip(request: Request) -> str:
    if request.client is None:
        return "unknown"

    try:
        address = ip_address(request.client.host)
    except ValueError:
        return "unknown"
    return str(getattr(address, "ipv4_mapped", None) or address)


def check_rate_limit(
    action: str,
    identifier: str,
    limit: int,
    window_seconds: int,
) -> None:

    key = make_rate_limit_key(action, identifier)

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(seconds=window_seconds)

    table = RateLimit.__table__

    expired = table.c.expires_at <= now

    statement = insert(table).values(
        key=key,
        request_count=1,
        window_started_at=now,
        expires_at=expires_at,
    )

    statement = statement.on_conflict_do_update(
        index_elements=[table.c.key],
        set_={
            "request_count": case(
                (expired, 1),
                (
                    table.c.request_count < limit,
                    table.c.request_count + 1,
                ),
                else_=table.c.request_count,
            ),
            "window_started_at": case(
                (expired, now),
                else_=table.c.window_started_at,
            ),
            "expires_at": case(
                (expired, expires_at),
                else_=table.c.expires_at,
            ),
        },
        where=(
            expired
            | (table.c.request_count < limit)
        ),
    ).returning(
        table.c.request_count,
    )

    with SessionLocal() as db:
        result = db.execute(statement).first()

        if result is None:
            record = db.get(RateLimit, key)

            retry_after = max(
                1,
                math.ceil(
                    (
                        (record.expires_at if record else now)
                        - datetime.now(timezone.utc)
                    ).total_seconds()
                ),
            )

            db.rollback()

            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Слишком много запросов. Попробуйте позже.",
                headers={
                    "Retry-After": str(retry_after),
                },
            )

        db.commit()


def cleanup_expired_rate_limits() -> int:
    now = datetime.now(timezone.utc)

    with SessionLocal() as db:
        result = db.execute(
            delete(RateLimit).where(
                RateLimit.expires_at <= now
            )
        )

        db.commit()

        return result.rowcount
