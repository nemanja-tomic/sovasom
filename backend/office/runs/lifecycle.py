from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from office.accounts.models import Installation
from office.runs.models import Run, RunCloseJob


def close_due_runs(db: Session, now: datetime, *, commit: bool = True) -> int:
    """Apply persisted closing work; safe to rerun after worker or host restarts."""
    db.scalar(select(Installation).where(Installation.id == 1).with_for_update())
    jobs = list(
        db.scalars(
            select(RunCloseJob)
            .where(RunCloseJob.completed_at.is_(None), RunCloseJob.due_at <= now)
            .order_by(RunCloseJob.due_at)
            .with_for_update(skip_locked=True)
        )
    )
    for job in jobs:
        run = db.scalar(select(Run).where(Run.id == job.run_id).with_for_update())
        if run and run.status == "accepting" and run.closes_at <= now:
            # Requests are introduced in the next implementation slice. At this
            # stage every run is request-free, so expiry cancels and frees the slot.
            run.status = "cancelled"
            run.ended_at = now
        job.completed_at = now
    if jobs and commit:
        db.commit()
    return len(jobs)
