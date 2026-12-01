from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from office.accounts.models import Account
from office.accounts.routes import database, locked_office_member, office_member
from office.menus.models import MenuItem
from office.requests.models import RequestLine, SubmittedRequest
from office.runs.lifecycle import close_due_runs
from office.runs.models import Run
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

router = APIRouter(prefix="/api/office/runs")


class LineInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    item_id: UUID
    quantity: int = Field(strict=True, ge=1, le=2147483647)
    coffee_choice: Literal["blend", "specialty"] | None = None
    note: str = Field(default="", max_length=500)


class Submission(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lines: list[LineInput] = Field(min_length=1, max_length=200)


def own_request(db, run_id, account_id):
    return db.scalar(
        select(SubmittedRequest).where(
            SubmittedRequest.run_id == run_id, SubmittedRequest.account_id == account_id
        )
    )


def load_request_summary(db, saved):
    rows = list(
        db.scalars(
            select(RequestLine)
            .where(RequestLine.request_id == saved.id)
            .order_by(RequestLine.position)
        )
    )
    return {
        "id": saved.id,
        "lines": [
            {
                "item_id": row.item_id,
                "shop": row.shop,
                "name": row.name,
                "coffee_choice": row.coffee_choice,
                "quantity": row.quantity,
                "note": row.note,
                "unit_price": format(row.unit_price, ".2f"),
            }
            for row in rows
        ],
        "estimated_total": format(
            sum((row.unit_price * row.quantity for row in rows), Decimal(0)), ".2f"
        ),
    }


@router.get("/{run_id}/request")
def read_request(
    run_id: UUID,
    actor: Annotated[Account, Depends(office_member)],
    db: Annotated[Session, Depends(database)],
):
    saved = own_request(db, run_id, actor.id)
    return load_request_summary(db, saved) if saved else None


@router.post("/{run_id}/request", status_code=201)
def submit(
    run_id: UUID,
    values: Submission,
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    # The office lock also protects menu writes, cancellation, and worker closing.
    now = request.app.state.now()
    close_due_runs(db, now, commit=False)
    run = db.get(Run, run_id)
    if not run or run.status != "accepting" or now >= run.closes_at:
        db.commit()
        raise HTTPException(409, "Requests are closed for this run.")
    if own_request(db, run_id, actor.id):
        raise HTTPException(409, "You already submitted a request. Refresh to see it.")
    saved = SubmittedRequest(run_id=run_id, account_id=actor.id)
    db.add(saved)
    db.flush()
    for index, line in enumerate(values.lines):
        item = db.get(MenuItem, line.item_id)
        if not item or not item.available or item.retired:
            raise HTTPException(409, "An item is unavailable. Refresh the menus.")
        if (item.kind == "coffee") != (line.coffee_choice is not None):
            raise HTTPException(422, "Choose Blend or Specialty only for coffee items.")
        price = getattr(item, f"{line.coffee_choice}_price") if line.coffee_choice else item.price
        db.add(
            RequestLine(
                request_id=saved.id,
                item_id=item.id,
                position=index,
                shop=item.shop,
                name=item.name,
                coffee_choice=line.coffee_choice,
                unit_price=price,
                quantity=line.quantity,
                note=line.note.strip(),
            )
        )
    db.commit()
    return load_request_summary(db, saved)
