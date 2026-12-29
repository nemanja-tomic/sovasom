from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from office.accounts.models import Account
from office.accounts.routes import locked_office_member, office_member
from office.dependencies import Db
from office.menus.models import MenuItem
from office.requests.errors import (
    CoffeeChoiceMismatch,
    ItemUnavailable,
    RequestAlreadySubmitted,
    RequestChanged,
    RequestsClosed,
    SavedLineInvalid,
    UnavailableSelectionIncreased,
)
from office.requests.models import RequestLine, SubmittedRequest, withdraw_request
from office.runs.lifecycle import close_due_runs
from office.runs.models import Run

router = APIRouter(prefix="/api/office/runs")


class LineDetails(BaseModel):
    model_config = ConfigDict(extra="forbid")
    quantity: int = Field(strict=True, ge=1, le=2147483647)
    note: str = Field(default="", max_length=500)


class LineInput(LineDetails):
    item_id: UUID
    coffee_choice: Literal["blend", "specialty"] | None = None


class SavedLineInput(LineDetails):
    line_id: UUID


class Submission(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lines: list[LineInput] = Field(min_length=1, max_length=200)


class Edit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(strict=True, ge=1)
    lines: list[SavedLineInput | LineInput] = Field(min_length=1, max_length=200)


def own_request(db, run_id, account_id):
    return db.scalar(
        select(SubmittedRequest).where(
            SubmittedRequest.run_id == run_id, SubmittedRequest.account_id == account_id
        )
    )


def unavailable(item: MenuItem, coffee_choice: str | None) -> bool:
    return (
        not item.available or item.retired or (item.kind == "coffee") != (coffee_choice is not None)
    )


def load_request_summary(db, run_id, account_id):
    rows = db.execute(
        select(SubmittedRequest, RequestLine, MenuItem)
        .join(RequestLine, RequestLine.request_id == SubmittedRequest.id)
        .join(MenuItem, MenuItem.id == RequestLine.item_id)
        .where(SubmittedRequest.run_id == run_id, SubmittedRequest.account_id == account_id)
        .order_by(RequestLine.position)
    ).all()
    if not rows:
        return None
    saved = rows[0][0]
    return {
        "id": saved.id,
        "revision": saved.revision,
        "lines": [
            {
                "id": row.id,
                "item_id": row.item_id,
                "shop": row.shop,
                "name": row.name,
                "coffee_choice": row.coffee_choice,
                "quantity": row.quantity,
                "unavailable_quantity": row.unavailable_quantity,
                "note": row.note,
                "unit_price": format(row.unit_price, ".2f"),
                "unavailable": unavailable(item, row.coffee_choice),
            }
            for _, row, item in rows
        ],
        "estimated_total": format(
            sum((row.unit_price * row.quantity for _, row, _ in rows), Decimal(0)), ".2f"
        ),
    }


def require_open_run(db, run_id, request):
    # The caller holds the office lock shared by menu writes and run transitions.
    now = request.app.state.now()
    close_due_runs(db, now)
    run = db.get(Run, run_id)
    if not run or run.status != "accepting" or now >= run.closes_at:
        raise RequestsClosed


def require_current_request(db, run_id, account_id, request_id, revision):
    saved = own_request(db, run_id, account_id)
    if not saved or saved.id != request_id or saved.revision != revision:
        raise RequestChanged
    return saved


def add_line(db, saved, line, position):
    item = db.get(MenuItem, line.item_id)
    if not item or not item.available or item.retired:
        raise ItemUnavailable
    if (item.kind == "coffee") != (line.coffee_choice is not None):
        raise CoffeeChoiceMismatch
    price = getattr(item, f"{line.coffee_choice}_price") if line.coffee_choice else item.price
    db.add(
        RequestLine(
            request_id=saved.id,
            item_id=item.id,
            position=position,
            shop=item.shop,
            name=item.name,
            coffee_choice=line.coffee_choice,
            unit_price=price,
            quantity=line.quantity,
            note=line.note.strip(),
        )
    )


@router.get("/{run_id}/request")
def read_request(
    run_id: UUID,
    actor: Annotated[Account, Depends(office_member)],
    db: Db,
):
    return load_request_summary(db, run_id, actor.id)


@router.post("/{run_id}/request", status_code=201)
def submit(
    run_id: UUID,
    values: Submission,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Db,
):
    require_open_run(db, run_id, request)
    if own_request(db, run_id, actor.id):
        raise RequestAlreadySubmitted
    saved = SubmittedRequest(run_id=run_id, account_id=actor.id)
    db.add(saved)
    db.flush()
    for position, line in enumerate(values.lines):
        add_line(db, saved, line, position)
    return load_request_summary(db, run_id, actor.id)


@router.put("/{run_id}/request/{request_id}")
def edit(
    run_id: UUID,
    request_id: UUID,
    values: Edit,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Db,
):
    require_open_run(db, run_id, request)
    saved = require_current_request(db, run_id, actor.id, request_id, values.revision)
    remaining = {
        row.id: (row, item)
        for row, item in db.execute(
            select(RequestLine, MenuItem)
            .join(MenuItem, MenuItem.id == RequestLine.item_id)
            .where(RequestLine.request_id == saved.id)
        )
    }
    for position, line in enumerate(values.lines):
        if isinstance(line, LineInput):
            add_line(db, saved, line, position)
            continue
        previous = remaining.pop(line.line_id, None)
        if previous is None:
            raise SavedLineInvalid
        row, item = previous
        if unavailable(item, row.coffee_choice) and line.quantity > row.quantity:
            raise UnavailableSelectionIncreased
        row.position = position
        row.quantity = line.quantity
        row.note = line.note.strip()
    for row, _ in remaining.values():
        db.delete(row)
    saved.revision += 1
    return load_request_summary(db, run_id, actor.id)


@router.delete("/{run_id}/request/{request_id}", status_code=204)
def withdraw(
    run_id: UUID,
    request_id: UUID,
    revision: Annotated[int, Query(ge=1)],
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Db,
):
    require_open_run(db, run_id, request)
    saved = require_current_request(db, run_id, actor.id, request_id, revision)
    withdraw_request(db, saved)
