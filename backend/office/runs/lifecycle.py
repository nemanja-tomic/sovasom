"""Every change to a run. See docs/reference/backend/runs.md.

The functions work in the caller's transaction and never commit. Code that changes something reads
`now` once it holds the office lock, so a deadline that passes while it waits for the lock is
respected. A route that only reads doesn't hold the lock. It also passes `clock`, which is read
again after `close_due_runs` had to take the lock. The worker reads `now` at the start of its tick.
A run that falls due while the worker waits for the lock closes on the next tick.
"""

from datetime import datetime, timedelta
from uuid import UUID

from sqlalchemy import ColumnElement, select, update
from sqlalchemy.orm import Session

from office import constants
from office.accounts.access import Member, take_office_lock
from office.accounts.models import Role
from office.clock import ClockFunction
from office.database import constraint_errors
from office.notifications.delivery import (
    enqueue_joined_update,
    enqueue_new_run,
    reschedule_closing_reminders,
)
from office.requests.errors import RequestsClosed
from office.requests.models import RequestLine, SubmittedRequest, withdraw_request
from office.runs.errors import (
    RequestLineNotFound,
    RequestsStillOpen,
    RunAlreadyActive,
    RunChanged,
    RunEnded,
    RunnerOrAdministratorRequired,
    RunnerRequired,
    RunNotFound,
    UnavailableQuantityTooHigh,
)
from office.runs.models import ACTIVE_STATUSES, ENDED_STATUSES, Run, RunStatus
from office.runs.titles import generated_title


def active_run(db: Session, now: datetime, *, clock: ClockFunction | None = None) -> Run | None:
    close_due_runs(db, now, clock=clock)
    return db.scalar(select(Run).where(Run.status.in_(ACTIVE_STATUSES)))


def get_run(db: Session, run_id: UUID, now: datetime, *, clock: ClockFunction | None = None) -> Run:
    close_due_runs(db, now, clock=clock)
    run = db.get(Run, run_id)
    if not run:
        raise RunNotFound
    return run


def require_open_run(db: Session, run_id: UUID, now: datetime) -> Run:
    """Return the run while colleagues can still submit, change or withdraw requests."""
    close_due_runs(db, now)
    run = db.get(Run, run_id)
    if not run or run.status != RunStatus.ACCEPTING:
        raise RequestsClosed
    return run


def require_run(
    db: Session,
    run_id: UUID,
    actor: Member,
    revision: int,
    now: datetime,
    *,
    required_status: RunStatus | None = None,
    allow_admin: bool = False,
) -> Run:
    """Return the run if the actor may act on it as they last saw it."""
    run = get_run(db, run_id, now)
    administrator = allow_admin and Role.ADMINISTRATOR in actor.roles
    if actor.id != run.runner_id and not administrator:
        raise RunnerOrAdministratorRequired if allow_admin else RunnerRequired
    if run.status in ENDED_STATUSES:
        raise RunEnded
    if run.revision != revision:
        raise RunChanged
    if required_status and run.status != required_status:
        raise RequestsClosed if required_status == RunStatus.ACCEPTING else RequestsStillOpen
    return run


def announce(db: Session, runner: Member, duration_minutes: int, now: datetime) -> Run:
    if active_run(db, now):
        raise RunAlreadyActive
    closes_at = now + timedelta(minutes=duration_minutes)
    run = Run(
        runner_id=runner.id,
        title=generated_title(now),
        status=RunStatus.ACCEPTING,
        created_at=now,
        closes_at=closes_at,
        duration_minutes=duration_minutes,
        reminders_enabled=closes_at - now > constants.CLOSING_REMINDER_LEAD,
        request_cards=True,
    )
    db.add(run)
    with constraint_errors({"uq_runs_single_active": RunAlreadyActive}):
        db.flush()
    enqueue_new_run(db, run, now)
    db.flush()
    db.refresh(run)
    return run


def change_deadline(
    db: Session,
    run_id: UUID,
    actor: Member,
    revision: int,
    duration_minutes: int,
    now: datetime,
) -> Run:
    run = require_run(db, run_id, actor, revision, now, required_status=RunStatus.ACCEPTING)
    run.reminders_enabled = True
    run.closes_at = now + timedelta(minutes=duration_minutes)
    run.duration_minutes = duration_minutes
    run.revision += 1
    reschedule_closing_reminders(db, run, now)
    enqueue_joined_update(db, run, now, "deadline", actor.id)
    return run


def close_early(db: Session, run_id: UUID, actor: Member, revision: int, now: datetime) -> Run:
    run = require_run(db, run_id, actor, revision, now, required_status=RunStatus.ACCEPTING)
    run.closes_at = now
    close_requests(db, run)
    if run.status == RunStatus.SHOPPING:
        enqueue_joined_update(db, run, now, "closed", actor.id)
    return run


def record_unavailable(
    db: Session,
    run_id: UUID,
    request_id: UUID,
    line_id: UUID,
    actor: Member,
    revision: int,
    quantity: int,
    now: datetime,
) -> Run:
    run = require_run(db, run_id, actor, revision, now, required_status=RunStatus.SHOPPING)
    line = db.scalar(
        select(RequestLine)
        .join(SubmittedRequest, SubmittedRequest.id == RequestLine.request_id)
        .where(
            RequestLine.id == line_id,
            SubmittedRequest.id == request_id,
            SubmittedRequest.run_id == run.id,
        )
    )
    if not line:
        raise RequestLineNotFound
    if quantity > line.quantity:
        raise UnavailableQuantityTooHigh
    line.unavailable_quantity = quantity
    run.revision += 1
    return run


def collect(db: Session, run_id: UUID, actor: Member, revision: int, now: datetime) -> Run:
    run = require_run(db, run_id, actor, revision, now, required_status=RunStatus.SHOPPING)
    run.status = RunStatus.COLLECTED
    run.ended_at = now
    run.revision += 1
    enqueue_joined_update(db, run, now, "collected", actor.id)
    return run


def cancel(
    db: Session,
    run_id: UUID,
    actor: Member,
    revision: int,
    reason: str | None,
    now: datetime,
) -> Run:
    run = require_run(db, run_id, actor, revision, now, allow_admin=True)
    apply_cancellation(db, run, now, reason, actor.id)
    return run


def member_left(db: Session, account_id: UUID, actor_id: UUID, now: datetime) -> None:
    """Apply the end of an office membership to the active run and the person's request on it."""
    run = active_run(db, now)
    if not run:
        return
    if run.runner_id == account_id:
        apply_cancellation(db, run, now, "The runner's office membership ended.", actor_id)
    elif run.status == RunStatus.ACCEPTING:
        saved = db.scalar(
            select(SubmittedRequest).where(
                SubmittedRequest.run_id == run.id, SubmittedRequest.account_id == account_id
            )
        )
        if saved:
            withdraw_request(db, saved)


def member_erased(db: Session, account_id: UUID) -> None:
    """Clear the person's request notes. Call it before their account is deleted.

    A shopping list may show those notes, so its run gets a new revision in the same transaction.
    """
    db.execute(
        update(Run)
        .where(
            Run.status == RunStatus.SHOPPING,
            Run.id.in_(
                select(SubmittedRequest.run_id).where(SubmittedRequest.account_id == account_id)
            ),
        )
        .values(revision=Run.revision + 1)
    )
    db.execute(
        update(RequestLine)
        .where(
            RequestLine.request_id.in_(
                select(SubmittedRequest.id).where(SubmittedRequest.account_id == account_id)
            )
        )
        .values(note="")
    )


def apply_cancellation(
    db: Session, run: Run, now: datetime, reason: str | None, actor_id: UUID
) -> None:
    """Cancel the run without checking anything. The caller makes sure that it is active."""
    run.status = RunStatus.CANCELLED
    run.cancelled_reason = reason
    run.ended_at = now
    run.revision += 1
    enqueue_joined_update(db, run, now, "cancelled", actor_id)


def close_requests(db: Session, run: Run) -> None:
    populated = db.scalar(
        select(SubmittedRequest.id).where(SubmittedRequest.run_id == run.id).limit(1)
    )
    run.status = RunStatus.SHOPPING if populated else RunStatus.CANCELLED
    run.revision += 1
    if not populated:
        run.ended_at = run.closes_at


def due_conditions(now: datetime) -> tuple[ColumnElement[bool], ...]:
    """The query conditions that select the runs past their closing deadline."""
    return Run.status == RunStatus.ACCEPTING, Run.closes_at <= now


def close_due_runs(db: Session, now: datetime, *, clock: ClockFunction | None = None) -> None:
    """Close runs past their closing deadline in the caller's transaction, under the office lock.

    It takes the lock only when a run is due. See docs/adr/0002. Safe to rerun after worker or host
    restarts, or after a failed request undid the closing.
    """
    # Only the ID: a `Run` loaded here would keep its values from before the wait for the lock.
    if db.scalar(select(Run.id).where(*due_conditions(now)).limit(1)) is None:
        return
    take_office_lock(db)
    if clock:
        now = clock()
    # Look again: someone may have extended, closed or cancelled the run during the wait.
    for run in db.scalars(select(Run).where(*due_conditions(now)).with_for_update()).all():
        close_requests(db, run)
