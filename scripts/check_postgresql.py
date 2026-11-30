"""Validate Alembic and API behavior in a fresh, local PostgreSQL database."""

import ipaddress
import os
import secrets
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from psycopg import sql


def main():
    load_dotenv(Path(__file__).resolve().parents[1] / ".env")
    host = os.environ.get("DB_HOST", "localhost")
    if host.lower() != "localhost" and not ipaddress.ip_address(host).is_loopback:
        raise SystemExit("PostgreSQL tests require a loopback database host")

    name = "smarthealth_mvp_test_" + secrets.token_hex(4)
    parameters = {
        "host": host, "port": int(os.environ.get("DB_PORT", "5432")),
        "user": os.environ["DB_USER"], "password": os.environ["DB_PASSWORD"],
        "connect_timeout": 5,
    }
    with psycopg.connect(dbname="postgres", autocommit=True, **parameters) as connection:
        connection.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))

    os.environ.update(DB_NAME=name, SMARTHEALTH_BACKGROUND="0", SMARTHEALTH_POSTGRES_TEST="1")
    from alembic import command
    from alembic.config import Config
    import pytest

    config = Config("alembic.ini")
    command.upgrade(config, "43072f014776")
    with psycopg.connect(dbname=name, **parameters) as connection:
        connection.execute(
            "INSERT INTO users (name, email, password_hash, created_at) VALUES (%s, %s, %s, now())",
            ("Legacy test user", "migration-test@gmail.com", "synthetic legacy fixture"),
        )
    command.upgrade(config, "head")
    with psycopg.connect(dbname=name, **parameters) as connection:
        row = connection.execute(
            "SELECT daily_step_goal, activity_time_zone FROM users WHERE email = %s",
            ("migration-test@gmail.com",),
        ).fetchone()
        assert row == (10_000, "UTC"), "Migration failed to preserve legacy user"
    print("Isolated test database:", name, flush=True)
    raise SystemExit(pytest.main(["-q", "-p", "no:cacheprovider"]))


if __name__ == "__main__":
    try:
        main()
    except psycopg.Error as exc:
        raise SystemExit(f"Could not create or access the local test database ({type(exc).__name__})") from None
