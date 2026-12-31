"""The cookies of a sign-in. The database stores only a digest of each cookie's token."""

import hashlib

SESSION_COOKIE = "__Host-office_session"
CSRF_COOKIE = "__Host-office_csrf"


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()
