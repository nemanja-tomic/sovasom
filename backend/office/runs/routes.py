from datetime import datetime, timedelta
from typing import Annotated, cast
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import and_, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from office import constants
from office.accounts.models import Account, Grant
from office.accounts.routes import database, locked_office_member
from office.notifications.delivery import enqueue_joined_update, enqueue_new_run
from office.notifications.models import Delivery
from office.requests.models import RequestLine, SubmittedRequest
from office.runs.details import DELETED_COLLEAGUE, request_rows, retained_requests, shopping_list
from office.runs.lifecycle import cancel_active_run, close_due_runs, close_requests
from office.runs.models import Run, RunCloseJob

router = APIRouter(prefix="/api/office/runs")


class Announcement(BaseModel):
    model_config = ConfigDict(extra="forbid")
    duration_minutes: int = Field(ge=1, le=180, strict=True)


class RunRevision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=1, strict=True)


class UnavailableOutcome(RunRevision):
    quantity: int = Field(ge=0, le=2147483647, strict=True)


class DeadlineChange(Announcement, RunRevision):
    pass


class Cancellation(RunRevision):
    reason: str | None = Field(default=None, max_length=500)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, value):
        if value is not None:
            value = value.strip()
            return value or None
        return value


def serialize_run(run: Run, db: Session):
    runner = db.get(Account, run.runner_id) if run.runner_id is not None else None
    return {
        "id": run.id,
        "runner_id": runner.id if runner else None,
        "runner_name": runner.display_name if runner else DELETED_COLLEAGUE,
        "title": run.title,
        "status": run.status,
        "created_at": run.created_at.isoformat(),
        "closes_at": run.closes_at.isoformat(),
        "duration_minutes": run.duration_minutes,
        "revision": run.revision,
        "request_cards": run.request_cards,
        "cancelled_reason": run.cancelled_reason,
        "ended_at": run.ended_at.isoformat() if run.ended_at else None,
    }


def runner_shopping_list(db, run, actor):
    if run.status in {"accepting", "shopping"} and actor.id == run.runner_id:
        return shopping_list(request_rows(db, run.id))
    return None


def active_runs_query():
    return select(Run).where(Run.status.in_(["accepting", "shopping"])).order_by(Run.created_at)


def generated_title(now):
    local = now.astimezone(ZoneInfo(constants.OFFICE_TIMEZONE))
    period = "morning" if local.hour < 12 else "afternoon" if local.hour < 18 else "evening"
    weekday = (
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
    )[local.weekday()]
    choices = {
        "morning": [
            "The Caffeinated Crumb Expedition",
            "Operation: Pastry Sunrise",
            "The Early Bird Biscuit Bureau",
        ],
        "afternoon": [
            "The Biscuit Situation",
            "Operation: Midday Munch",
            "The Espresso Errand Society",
        ],
        "evening": [
            "The Twilight Tart Patrol",
            "Operation: Moonlit Muffin",
            "The Night Owl Nibble Run",
        ],
    }
    # Stable choice per instant means retries never create different preview titles;
    # only the successfully inserted title is persisted and displayed.
    index = (local.toordinal() + local.hour + local.minute) % len(choices[period])
    return f"{weekday} {period} — {choices[period][index]}"


@router.post("", status_code=201)
def announce(
    values: Announcement,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    now = request.app.state.now()
    close_due_runs(db, now, commit=False)
    active = db.scalar(active_runs_query())
    if active:
        db.commit()
        raise HTTPException(
            409, "A colleague already announced the active run. The latest run is shown below."
        )
    closes_at = now + timedelta(minutes=values.duration_minutes)
    run = Run(
        runner_id=actor.id,
        title=generated_title(now),
        status="accepting",
        created_at=now,
        closes_at=closes_at,
        duration_minutes=values.duration_minutes,
        reminders_enabled=closes_at - now > constants.CLOSING_REMINDER_LEAD,
        request_cards=True,
    )
    try:
        db.add(run)
        db.flush()
        db.add(RunCloseJob(run_id=run.id, due_at=closes_at))
        enqueue_new_run(db, run, now)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            409, "A colleague already announced the active run. Refresh to see it."
        ) from None
    db.refresh(run)
    return serialize_run(run, db)


@router.get("/active")
def active_run(
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    close_due_runs(db, request.app.state.now(), commit=False)
    run = db.scalar(active_runs_query())
    result = None
    if run:
        result = serialize_run(run, db)
        shopping = runner_shopping_list(db, run, actor)
        if shopping is not None:
            result["shopping"] = shopping
    db.commit()
    return result


def require_run(db, request, actor, run_id, revision, *, required_status=None, allow_admin=False):
    # The membership dependency already holds the office lock shared by requests and the worker.
    now = request.app.state.now()
    close_due_runs(db, now, commit=False)
    run = db.get(Run, run_id)
    if not run:
        db.commit()
        raise HTTPException(404, "This run could not be found.")
    administrator = allow_admin and db.get(Grant, (actor.id, "administrator")) is not None
    if actor.id != run.runner_id and not administrator:
        db.commit()
        permission = "the runner or an office administrator" if allow_admin else "the runner"
        raise HTTPException(403, f"Only {permission} can take this action.")
    if run.status in {"cancelled", "collected"}:
        db.commit()
        raise HTTPException(409, "This run has already ended. Refresh to see the latest state.")
    if run.revision != revision:
        db.commit()
        raise HTTPException(409, "This run changed. Review the latest state and try again.")
    if required_status and run.status != required_status:
        db.commit()
        messages = {
            "accepting": "Requests are closed for this run.",
            "shopping": "Close requests before marking the run collected.",
        }
        raise HTTPException(409, messages[required_status])
    return run, now


def close_job(db, run_id):
    return db.scalar(select(RunCloseJob).where(RunCloseJob.run_id == run_id))


@router.put("/{run_id}/deadline")
def change_deadline(
    run_id: UUID,
    values: DeadlineChange,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    run, now = require_run(db, request, actor, run_id, values.revision, required_status="accepting")
    run.reminders_enabled = True
    run.closes_at = now + timedelta(minutes=values.duration_minutes)
    run.duration_minutes = values.duration_minutes
    run.revision += 1
    close_job(db, run.id).due_at = run.closes_at
    for delivery in db.scalars(
        select(Delivery)
        .where(
            Delivery.run_id == run.id,
            Delivery.category == "closing_reminders",
            Delivery.completed_at.is_(None),
        )
        .with_for_update()
    ):
        delivery.due_at = max(now, run.closes_at - constants.CLOSING_REMINDER_LEAD)
        delivery.expires_at = run.closes_at
    enqueue_joined_update(db, run, now, "deadline", actor.id)
    db.commit()
    return serialize_run(run, db)


@router.post("/{run_id}/close")
def close_run(
    run_id: UUID,
    values: RunRevision,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    run, now = require_run(db, request, actor, run_id, values.revision, required_status="accepting")
    run.closes_at = now
    close_requests(db, run, now)
    close_job(db, run.id).completed_at = now
    if run.status == "shopping":
        enqueue_joined_update(db, run, now, "closed", actor.id)
    db.commit()
    return serialize_run(run, db)


@router.post("/{run_id}/collect")
def collect_run(
    run_id: UUID,
    values: RunRevision,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    run, now = require_run(db, request, actor, run_id, values.revision, required_status="shopping")
    run.status = "collected"
    run.ended_at = now
    run.revision += 1
    enqueue_joined_update(db, run, now, "collected", actor.id)
    db.commit()
    return serialize_run(run, db)


@router.put("/{run_id}/requests/{request_id}/lines/{line_id}/unavailable")
def record_unavailable_quantity(
    run_id: UUID,
    request_id: UUID,
    line_id: UUID,
    values: UnavailableOutcome,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    run, _ = require_run(db, request, actor, run_id, values.revision, required_status="shopping")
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
        db.commit()
        raise HTTPException(404, "This request line could not be found.")
    if values.quantity > line.quantity:
        db.commit()
        raise HTTPException(422, "Unavailable quantity cannot exceed the requested quantity.")
    line.unavailable_quantity = values.quantity
    run.revision += 1
    db.commit()
    result = serialize_run(run, db)
    result["shopping"] = runner_shopping_list(db, run, actor)
    return result


@router.post("/{run_id}/cancel")
def cancel_run(
    run_id: UUID,
    values: Cancellation,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    run, now = require_run(db, request, actor, run_id, values.revision, allow_admin=True)
    cancel_active_run(db, run, now, values.reason, actor.id)
    db.commit()
    return serialize_run(run, db)


@router.get("/history")
def history(
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
    before_ended_at: Annotated[datetime | None, Query()] = None,
    before_id: Annotated[UUID | None, Query()] = None,
):
    if db.get(Grant, (actor.id, "administrator")) is None:
        raise HTTPException(403, "Only office administrators can browse run history.")
    if (before_ended_at is None) != (before_id is None):
        raise HTTPException(422, "Both history cursor fields are required.")
    query = select(Run).where(Run.status.in_(["collected", "cancelled"]), Run.ended_at.is_not(None))
    if before_ended_at is not None and before_id is not None:
        query = query.where(
            or_(
                Run.ended_at < before_ended_at,
                and_(Run.ended_at == before_ended_at, Run.id < before_id),
            )
        )
    rows = list(db.scalars(query.order_by(Run.ended_at.desc(), Run.id.desc()).limit(11)))
    has_more = len(rows) > 10
    page = rows[:10]
    next_cursor = None
    if has_more:
        last = page[-1]
        ended_at = cast(datetime, last.ended_at)
        next_cursor = {"before_ended_at": ended_at.isoformat(), "before_id": str(last.id)}
    return {"runs": [serialize_run(run, db) for run in page], "next_cursor": next_cursor}


@router.get("/{run_id}")
def run_detail(
    run_id: UUID,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    close_due_runs(db, request.app.state.now(), commit=False)
    run = db.get(Run, run_id)
    if not run:
        db.commit()
        raise HTTPException(404, "This run could not be found.")
    terminal = run.status in {"collected", "cancelled"}
    administrator = db.get(Grant, (actor.id, "administrator")) is not None
    rows = (
        list(request_rows(db, run.id, account_id=None if administrator else actor.id))
        if terminal
        else []
    )
    detail = {
        "run": serialize_run(run, db),
        "shopping": shopping_list(rows)
        if terminal and administrator
        else (None if terminal else runner_shopping_list(db, run, actor)),
        "requests": retained_requests(rows) if terminal else None,
    }
    db.commit()
    return detail
