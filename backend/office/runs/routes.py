from datetime import timedelta
from typing import Annotated
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from office.accounts.models import Account, Grant
from office.accounts.routes import database, locked_office_member, office_member
from office.runs.lifecycle import close_due_runs
from office.runs.models import Run, RunCloseJob

router = APIRouter(prefix="/api/office/runs")
office_tz = ZoneInfo("Europe/Belgrade")


class Announcement(BaseModel):
    model_config = ConfigDict(extra="forbid")
    duration_minutes: int = Field(ge=1, le=180, strict=True)


class Cancellation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: str | None = Field(default=None, max_length=500)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, value):
        if value is not None:
            value = value.strip()
            return value or None
        return value


def serialize_run(run: Run, db: Session):
    runner = db.get(Account, run.runner_id)
    return {
        "id": run.id,
        "runner_id": run.runner_id,
        "runner_name": runner.display_name if runner else "Office colleague",
        "title": run.title,
        "status": run.status,
        "created_at": run.created_at.isoformat(),
        "closes_at": run.closes_at.isoformat(),
        "duration_minutes": run.duration_minutes,
        "cancelled_reason": run.cancelled_reason,
    }


def active_runs_query():
    return (
        select(Run)
        .where(Run.status.in_(["accepting", "shopping"]))
        .order_by(Run.created_at)
    )


def generated_title(now):
    local = now.astimezone(office_tz)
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
    )
    try:
        db.add(run)
        db.flush()
        db.add(RunCloseJob(run_id=run.id, due_at=closes_at))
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
    actor: Annotated[Account, Depends(office_member)],
    db: Annotated[Session, Depends(database)],
):
    close_due_runs(db, request.app.state.now())
    run = db.scalar(active_runs_query())
    return serialize_run(run, db) if run else None


@router.post("/{run_id}/cancel")
def cancel_run(
    run_id: UUID,
    values: Cancellation,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    now = request.app.state.now()
    close_due_runs(db, now, commit=False)
    run = db.scalar(select(Run).where(Run.id == run_id).with_for_update())
    if not run or run.status not in {"accepting", "shopping"}:
        db.commit()
        raise HTTPException(409, "This run has already ended. Refresh to see the latest state.")
    administrator = db.get(Grant, (actor.id, "administrator")) is not None
    if actor.id != run.runner_id and not administrator:
        raise HTTPException(403, "Only the runner or an office administrator can cancel this run.")
    run.status = "cancelled"
    run.cancelled_reason = values.reason
    run.ended_at = now
    job = db.scalar(select(RunCloseJob).where(RunCloseJob.run_id == run.id))
    if job:
        job.completed_at = now
    db.commit()
    return serialize_run(run, db)


@router.get("/history")
def history(
    actor: Annotated[Account, Depends(office_member)],
    db: Annotated[Session, Depends(database)],
):
    runs = db.scalars(
        select(Run)
        .where(Run.status.in_(["collected", "cancelled"]))
        .order_by(Run.ended_at.desc())
        .limit(10)
    )
    return [serialize_run(run, db) for run in runs]
