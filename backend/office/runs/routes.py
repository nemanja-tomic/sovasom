from datetime import datetime
from typing import Annotated, cast
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from office.accounts.models import Account, Grant
from office.accounts.routes import locked_office_member
from office.dependencies import Db
from office.runs import lifecycle
from office.runs.details import DELETED_COLLEAGUE, request_rows, retained_requests, shopping_list
from office.runs.errors import HistoryCursorIncomplete, HistoryPermissionRequired
from office.runs.models import ACTIVE_STATUSES, ENDED_STATUSES, Run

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
    if run.status in ACTIVE_STATUSES and actor.id == run.runner_id:
        return shopping_list(request_rows(db, run.id))
    return None


@router.post("", status_code=201)
def announce(
    values: Announcement,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Db,
):
    run = lifecycle.announce(db, actor, values.duration_minutes, request.app.state.now())
    return serialize_run(run, db)


@router.get("/active")
def active_run(
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Db,
):
    run = lifecycle.active_run(db, request.app.state.now())
    result = None
    if run:
        result = serialize_run(run, db)
        shopping = runner_shopping_list(db, run, actor)
        if shopping is not None:
            result["shopping"] = shopping
    return result


@router.put("/{run_id}/deadline")
def change_deadline(
    run_id: UUID,
    values: DeadlineChange,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Db,
):
    run = lifecycle.change_deadline(
        db, run_id, actor, values.revision, values.duration_minutes, request.app.state.now()
    )
    return serialize_run(run, db)


@router.post("/{run_id}/close")
def close_run(
    run_id: UUID,
    values: RunRevision,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Db,
):
    run = lifecycle.close_early(db, run_id, actor, values.revision, request.app.state.now())
    return serialize_run(run, db)


@router.post("/{run_id}/collect")
def collect_run(
    run_id: UUID,
    values: RunRevision,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Db,
):
    run = lifecycle.collect(db, run_id, actor, values.revision, request.app.state.now())
    return serialize_run(run, db)


@router.put("/{run_id}/requests/{request_id}/lines/{line_id}/unavailable")
def record_unavailable_quantity(
    run_id: UUID,
    request_id: UUID,
    line_id: UUID,
    values: UnavailableOutcome,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Db,
):
    run = lifecycle.record_unavailable(
        db,
        run_id,
        request_id,
        line_id,
        actor,
        values.revision,
        values.quantity,
        request.app.state.now(),
    )
    result = serialize_run(run, db)
    result["shopping"] = runner_shopping_list(db, run, actor)
    return result


@router.post("/{run_id}/cancel")
def cancel_run(
    run_id: UUID,
    values: Cancellation,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Db,
):
    run = lifecycle.cancel(
        db, run_id, actor, values.revision, values.reason, request.app.state.now()
    )
    return serialize_run(run, db)


@router.get("/history")
def history(
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Db,
    before_ended_at: Annotated[datetime | None, Query()] = None,
    before_id: Annotated[UUID | None, Query()] = None,
):
    if db.get(Grant, (actor.id, "administrator")) is None:
        raise HistoryPermissionRequired
    if (before_ended_at is None) != (before_id is None):
        raise HistoryCursorIncomplete
    query = select(Run).where(Run.status.in_(ENDED_STATUSES), Run.ended_at.is_not(None))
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
    db: Db,
):
    run = lifecycle.get_run(db, run_id, request.app.state.now())
    terminal = run.status in ENDED_STATUSES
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
    return detail
