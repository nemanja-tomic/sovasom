import logging
import signal
from collections.abc import Generator
from contextlib import contextmanager

logger = logging.getLogger(__name__)


def _stop(_signum, _frame):
    raise SystemExit(0)


@contextmanager
def running(worker: str) -> Generator[None]:
    """Log the worker's start and stop. SIGTERM exits through ``finally``, closing connections."""
    previous = signal.signal(signal.SIGTERM, _stop)
    logger.info("worker started", extra={"worker": worker})
    try:
        yield
    finally:
        logger.info("worker stopped", extra={"worker": worker})
        signal.signal(signal.SIGTERM, signal.SIG_DFL if previous is None else previous)
