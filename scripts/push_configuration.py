"""Validate optional private host push inputs before uploading or writing configuration."""

import base64
from urllib.parse import urlsplit

from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from email_validator import EmailNotValidError, validate_email

FIELDS = ("vapid_public_key", "vapid_private_key", "vapid_subject")


def decode(value: str) -> bytes:
    return base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)


def matching_private_key(public_key: str, private_key: str) -> ec.EllipticCurvePrivateKey:
    """Load the private key; raise unless it is the P-256 partner of the public key."""
    public = decode(public_key)
    ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), public)
    if private_key.startswith("-----BEGIN"):
        key = serialization.load_pem_private_key(private_key.encode(), password=None)
    else:
        raw = decode(private_key)
        key = (
            ec.derive_private_key(int.from_bytes(raw, "big"), ec.SECP256R1())
            if len(raw) == 32
            else serialization.load_der_private_key(raw, password=None)
        )
    if not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(key.curve, ec.SECP256R1):
        raise TypeError("The private key is not a P-256 key.")
    if (
        key.public_key().public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
        )
        != public
    ):
        raise ValueError("The private key belongs to another public key.")
    return key


def push_configuration(values):
    if not any(field in values for field in FIELDS):
        return {}
    if not all(isinstance(values.get(field), str) and values[field] for field in FIELDS):
        raise ValueError("Provide vapid_public_key, vapid_private_key and vapid_subject together.")
    try:
        key = matching_private_key(values["vapid_public_key"], values["vapid_private_key"])
    except ValueError, TypeError, OverflowError, UnsupportedAlgorithm:
        raise ValueError("VAPID keys must be a matching P-256 public/private pair.") from None
    subject = values["vapid_subject"]
    parsed = urlsplit(subject)
    if any(char.isspace() or ord(char) < 32 or char in "'\"$\\" for char in subject) or not (
        (
            parsed.scheme == "https"
            and parsed.hostname
            and not parsed.username
            and not parsed.password
            and not parsed.fragment
        )
        or (
            parsed.scheme == "mailto"
            and "@" in parsed.path
            and not parsed.query
            and not parsed.fragment
        )
    ):
        raise ValueError("vapid_subject must be a single-line mailto: contact or HTTPS URL.")
    try:
        if parsed.scheme == "mailto":
            validate_email(parsed.path, check_deliverability=False)
        else:
            _ = parsed.port
    except ValueError, EmailNotValidError:
        raise ValueError(
            "vapid_subject must contain a valid contact address or HTTPS URL."
        ) from None
    encoded = base64.urlsafe_b64encode(key.private_numbers().private_value.to_bytes(32, "big"))
    return {
        "vapid_public_key": values["vapid_public_key"],
        "vapid_private_key": encoded.decode().rstrip("="),
        "vapid_subject": subject,
    }
