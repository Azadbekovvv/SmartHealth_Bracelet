"""Register a provisioned device public key on a loopback development database."""

import argparse
import hashlib
import ipaddress
import re
import secrets
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ec import EllipticCurvePublicKey, SECP256R1
from sqlalchemy import select

from backend.database import SessionLocal, engine
from backend.models import Bracelet, User


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bracelet_id", type=int, nargs="?")
    parser.add_argument("public_pem", type=Path)
    parser.add_argument("--owner-id", type=int)
    parser.add_argument("--provision-serial")
    args = parser.parse_args()

    host = engine.url.host or ""
    if host.lower() != "localhost":
        try:
            if not ipaddress.ip_address(host).is_loopback:
                parser.error("Development enrollment requires a loopback database")
        except ValueError:
            parser.error("Development enrollment requires a loopback database")

    try:
        key = serialization.load_pem_public_key(args.public_pem.read_bytes())
    except (OSError, ValueError):
        parser.error("Supply a PEM public key")
    if not isinstance(key, EllipticCurvePublicKey) or not isinstance(key.curve, SECP256R1):
        parser.error("The public key must use ECDSA P-256")
    pem = key.public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode("ascii")
    with SessionLocal() as db:
        if args.provision_serial is not None or args.owner_id is not None:
            if args.bracelet_id is not None or args.owner_id is None or not re.fullmatch(
                r"[A-Za-z0-9_-]{1,50}", args.provision_serial or "",
            ):
                parser.error("Use a verified public key with --owner-id and --provision-serial")
            if db.get(User, args.owner_id, with_for_update=True) is None:
                parser.error("Account does not exist")
            if db.scalar(select(Bracelet.id).where(Bracelet.serial_number == args.provision_serial)):
                parser.error("This serial is already registered")
            bracelet = Bracelet(
                user_id=args.owner_id, serial_number=args.provision_serial, name="SmartHealth Bracelet",
                device_key_hash=hashlib.sha256(secrets.token_bytes(32)).hexdigest(), device_public_key=pem,
            )
            db.add(bracelet)
            db.commit()
            print("Registered public key for bracelet:", bracelet.serial_number)
            return
        if args.bracelet_id is None:
            parser.error("Supply an existing bracelet ID or provision an inspected device")
        bracelet = db.scalar(select(Bracelet).where(Bracelet.id == args.bracelet_id).with_for_update())
        if bracelet is None:
            parser.error("Bracelet record does not exist")
        if bracelet.detached_at:
            parser.error("Bracelet has been detached")
        if bracelet.device_public_key and bracelet.device_public_key != pem:
            parser.error("This bracelet already has a different public key")
        bracelet.device_public_key = pem
        db.commit()
        print("Registered public key for bracelet:", bracelet.serial_number)


if __name__ == "__main__":
    main()
