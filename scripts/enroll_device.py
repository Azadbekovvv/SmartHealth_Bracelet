"""Register a provisioned device public key on a loopback development database."""

import argparse
import ipaddress
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ec import EllipticCurvePublicKey, SECP256R1
from sqlalchemy import select

from backend.database import SessionLocal, engine
from backend.models import Bracelet


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bracelet_id", type=int)
    parser.add_argument("public_pem", type=Path)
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
        bracelet = db.scalar(select(Bracelet).where(Bracelet.id == args.bracelet_id).with_for_update())
        if bracelet is None:
            parser.error("Bracelet record does not exist")
        if bracelet.device_public_key and bracelet.device_public_key != pem:
            parser.error("This bracelet already has a different public key")
        bracelet.device_public_key = pem
        db.commit()
        print("Registered public key for bracelet:", bracelet.serial_number)


if __name__ == "__main__":
    main()
