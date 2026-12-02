"""Validate optional private host push inputs before uploading or writing configuration."""

import base64
from urllib.parse import urlsplit

from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from email_validator import EmailNotValidError, validate_email

FIELDS = ("vapid_public_key", "vapid_private_key", "vapid_subject")


def push_configuration(values):
    if not any(field in values for field in FIELDS):
        return {}
    if not all(isinstance(values.get(field), str) and values[field] for field in FIELDS):
        raise ValueError("Provide vapid_public_key, vapid_private_key and vapid_subject together.")
    try:

        def decode(value):
            return base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)

        public = decode(values["vapid_public_key"])
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), public)
        private = values["vapid_private_key"]
        if private.startswith("-----BEGIN"):
            key = serialization.load_pem_private_key(private.encode(), password=None)
        else:
            raw = decode(private)
            key = (
                ec.derive_private_key(int.from_bytes(raw, "big"), ec.SECP256R1())
                if len(raw) == 32
                else serialization.load_der_private_key(raw, password=None)
            )
        if not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(
            key.curve, ec.SECP256R1
        ):
            raise ValueError()
        if (
            key.public_key().public_bytes(
                serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
            )
            != public
        ):
            raise ValueError()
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
