"""Product policy, the same in every deployment. Read values as ``constants.NAME`` where used."""

from datetime import timedelta

TEMPORARY_PASSWORD_LIFETIME = timedelta(hours=24)
SESSION_LIFETIME = timedelta(days=30)

# A constant, not a setting, because the frontend hard-codes the same zone.
OFFICE_TIMEZONE = "Europe/Belgrade"

CLOSING_REMINDER_LEAD = timedelta(minutes=2)
PUSH_EXPIRY = timedelta(minutes=5)
MAX_DELIVERY_ATTEMPTS = 5
# A claimed delivery becomes available again after this delay unless it completes first.
DELIVERY_RETRY_DELAY = timedelta(minutes=1)
# A failed send retries after DELIVERY_BACKOFF_BASE * 2**attempts, capped at the expiry.
DELIVERY_BACKOFF_BASE = timedelta(seconds=5)
