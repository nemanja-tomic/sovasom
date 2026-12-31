"""The guarded loop both worker commands share: see docs/reference/backend/worker.md."""

import logging
import time
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from typing import NoReturn

from office import heartbeat
from office.clock import ClockFunction
from office.config import Settings
from office.notifications.delivery import deliver_pending
from office.process import running
from office.runs.lifecycle import close_due_runs
from office.runtime import open_sessions

logger = logging.getLogger(__name__)

Step = Callable[[datetime], object]

# Seconds between ticks; failing ticks double it up to MAX_DELAY.
DELAY = 1.0
# Kept equal to heartbeat.MAX_AGE.
MAX_DELAY = 30.0


def serve(worker: str, settings: Settings, transport: Callable[..., int]) -> NoReturn:
    """Close due runs and deliver pending pushes through ``transport`` until stopped."""

    def now() -> datetime:
        return datetime.now(UTC)

    with open_sessions(settings) as sessions, running(worker):

        def close_runs(at: datetime) -> None:
            with sessions.begin() as db:
                close_due_runs(db, at)

        def deliver_pushes(at: datetime) -> None:
            deliver_pending(sessions, at, transport, clock=now)

        loop(
            {"close due runs": close_runs, "deliver pending pushes": deliver_pushes},
            heartbeat_path=heartbeat.PATH,
            sleep=time.sleep,
            clock=now,
        )


def loop(
    steps: Mapping[str, Step],
    *,
    heartbeat_path: Path,
    sleep: Callable[[float], object],
    clock: ClockFunction,
) -> NoReturn:
    """Run each step once per tick in its own guard; only KeyboardInterrupt and SystemExit end it.

    A fully successful tick touches the heartbeat and resets the delay.
    """
    delay = DELAY
    while True:
        now = clock()
        succeeded = [guarded(name, step, now) for name, step in steps.items()]
        if all(succeeded) and guarded(
            "heartbeat", partial(heartbeat.touch, heartbeat_path), clock()
        ):
            delay = DELAY
        else:
            delay = min(delay * 2, MAX_DELAY)
        sleep(delay)


def guarded(name: str, step: Step, now: datetime) -> bool:
    """Run one step; log any failure and return whether it succeeded."""
    try:
        step(now)
    except Exception:
        logger.exception("worker step failed", extra={"step": name})
        return False
    return True
