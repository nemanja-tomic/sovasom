from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from office.accounts.models import Installation
from office.requests.models import SubmittedRequest
from office.runs.models import Run, RunCloseJob


def close_requests(db: Session, run: Run, now: datetime):
    populated = db.scalar(
        select(SubmittedRequest.id).where(SubmittedRequest.run_id == run.id).limit(1)
    )
    run.status = "shopping" if populated else "cancelled"
    run.revision += 1
    if not populated:
        run.ended_at = now


def cancel_active_run(db: Session, run: Run, now: datetime, reason: str | None, actor_id):
    run.status = "cancelled"
    run.cancelled_reason = reason
    run.ended_at = now
    run.revision += 1
    from office.notifications.delivery import enqueue_joined_update

    enqueue_joined_update(db, run, now, "cancelled", actor_id)
    job = db.scalar(select(RunCloseJob).where(RunCloseJob.run_id == run.id))
    if job and job.completed_at is None:
        job.completed_at = now


def close_due_runs(db: Session, now: datetime) -> int:
    """Apply persisted closing work in the caller's transaction, under the office lock.

    Safe to rerun after worker or host restarts, or after a failed request undid the closing.
    """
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
            close_requests(db, run, now)
        job.completed_at = now
    return len(jobs)
