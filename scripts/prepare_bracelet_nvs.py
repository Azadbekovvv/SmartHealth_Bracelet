"""Prepare an ignored NVS manifest and the public key for one device."""

import argparse
import csv
import re
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ec import EllipticCurvePrivateKey, SECP256R1


ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("serial")
    parser.add_argument("private_pem", type=Path)
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", args.serial):
        parser.error("Use the bracelet serial number from the local account")

    private_pem = args.private_pem.resolve()
    if private_pem.is_relative_to(ROOT):
        parser.error("Keep the private key outside the repository")
    try:
        key = serialization.load_pem_private_key(private_pem.read_bytes(), password=None)
    except (OSError, ValueError, TypeError):
        parser.error("Supply an unencrypted P-256 PEM file from your trusted provisioning environment")
    if not isinstance(key, EllipticCurvePrivateKey) or not isinstance(key.curve, SECP256R1):
        parser.error("The private key must use ECDSA P-256")

    output = ROOT / "firmware" / "provisioning" / args.serial
    output.mkdir(parents=True, exist_ok=False)
    with (output / "device.csv").open("x", newline="", encoding="utf-8") as stream:
        csv.writer(stream).writerows([
            ("key", "type", "encoding", "value"),
            ("smarthealth", "namespace", "", ""),
            ("serial", "data", "string", args.serial),
            ("signing_key", "file", "string", str(private_pem)),
        ])
    public_pem = key.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    (output / "device-public.pem").write_bytes(public_pem)
    print("Created NVS manifest and public key in:", output)


if __name__ == "__main__":
    main()
