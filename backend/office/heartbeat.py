"""The worker's heartbeat file, read by the Compose healthcheck.

Standard library only, so the check starts fast and never touches the database.
"""

import os
import tempfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

# /tmp in the container (no TMPDIR set).
PATH = Path(tempfile.gettempdir()) / "office-worker-heartbeat"
MAX_AGE = timedelta(seconds=30)


def touch(path: Path, now: datetime) -> None:
    """Record ``now`` as the time of the last fully successful tick."""
    path.touch()
    # An explicit time, so tests can drive it.
    os.utime(path, (now.timestamp(), now.timestamp()))


def fresh(path: Path = PATH, now: datetime | None = None) -> bool:
    """Whether the heartbeat exists and is at most MAX_AGE old."""
    now = now if now is not None else datetime.now(UTC)
    try:
        modified = path.stat().st_mtime
    except FileNotFoundError:
        return False
    return now.timestamp() - modified <= MAX_AGE.total_seconds()
