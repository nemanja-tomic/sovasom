"""Member browsing and explicitly granted menu maintenance."""

import asyncio
import hashlib
import json
from collections.abc import AsyncIterator
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from fastapi.sse import EventSourceResponse, ServerSentEvent
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_serializer,
    field_validator,
    model_validator,
)
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from office.accounts.access import has_office_access, require_office_access
from office.accounts.cookies import SESSION_COOKIE, digest
from office.accounts.models import Role
from office.clock import ClockFunction
from office.dependencies import Clock, Db, LockedMember, LockedMenuMaintainer, OfficeMember
from office.menus.errors import (
    CoffeeOutsideCoffeeShop,
    FavouritesInvalid,
    FavouritesPermissionRequired,
    MenuChanged,
    MenuItemNotFound,
)
from office.menus.models import FAVOURITE_SLOTS, MenuItem

router = APIRouter(prefix="/api/office/menus")
Shop = Literal["coffee", "bakery"]
Money = Annotated[Decimal, Field(ge=0, max_digits=10, decimal_places=2, allow_inf_nan=False)]


class ItemValues(BaseModel):
    model_config = ConfigDict(extra="forbid")
    # No min_length: Pydantic would check it first and hide our message for an empty name.
    name: str = Field(max_length=100)
    kind: Literal["coffee", "other"]
    price: Money | None = None
    blend_price: Money | None = None
    specialty_price: Money | None = None
    available: bool = True
    retired: bool = False

    @field_validator("name")
    @classmethod
    def name_required(cls, value):
        if not value.strip():
            raise ValueError("Enter an item name.")
        return value.strip()

    @model_validator(mode="after")
    def prices_match_kind(self):
        if self.kind == "coffee":
            valid = (
                self.price is None
                and self.blend_price is not None
                and self.specialty_price is not None
            )
        else:
            valid = (
                self.price is not None and self.blend_price is None and self.specialty_price is None
            )
        if not valid:
            raise ValueError("Supply the prices for this item kind.")
        return self


class ItemView(ItemValues):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    position: int
    favourite_position: int | None

    @field_serializer("price", "blend_price", "specialty_price")
    def display_money(self, value):
        return format(value, ".2f") if value is not None else None


def items(db, shop):
    return list(
        db.scalars(
            select(MenuItem).where(MenuItem.shop == shop).order_by(MenuItem.position, MenuItem.id)
        )
    )


def catalogue(db):
    return [
        {
            "id": shop,
            "name": name,
            "items": [ItemView.model_validate(row) for row in items(db, shop)],
        }
        for shop, name in [("coffee", "Coffee shop"), ("bakery", "Bakery")]
    ]


@router.get("")
def browse(
    actor: OfficeMember,
    db: Db,
):
    return catalogue(db)


def menu_version(db) -> str:
    shops = [
        {**shop, "items": [item.model_dump(mode="json") for item in shop["items"]]}
        for shop in catalogue(db)
    ]
    return hashlib.sha256(json.dumps(shops, sort_keys=True).encode()).hexdigest()


def read_state(
    sessions: sessionmaker[Session], clock: ClockFunction, token_hash: str
) -> str | None:
    """The current menu version, or None once the session no longer has office access."""
    with sessions() as db:
        if not has_office_access(db, token_hash, clock()):
            return None
        return menu_version(db)


async def menu_updates(
    sessions: sessionmaker[Session], clock: ClockFunction, token_hash: str, interval: float
) -> AsyncIterator[str]:
    """Yield the current menu version at once, then again after every change."""
    last = None
    while True:
        version = await asyncio.to_thread(read_state, sessions, clock, token_hash)
        if version is None:
            return
        if version != last:
            last = version
            yield version
        await asyncio.sleep(interval)


def stream_session(request: Request, clock: Clock) -> str:
    """Check office access and return the session's token hash, holding no connection afterwards.

    The session closes before the stream starts, whatever scope the request's own session has. A
    request-scoped session would keep a connection for as long as the screen stays open.
    """
    with request.app.state.sessions() as db:
        token_hash = digest(request.cookies.get(SESSION_COOKIE, ""))
        require_office_access(db, token_hash, clock())
        return token_hash


@router.get("/events", response_class=EventSourceResponse)
async def menu_events(
    request: Request,
    clock: Clock,
    token_hash: Annotated[str, Depends(stream_session)],
) -> AsyncIterator[ServerSentEvent]:
    """Announce menu versions only; clients fetch the menu through the authorised endpoint."""
    sessions = request.app.state.sessions
    async for version in menu_updates(sessions, clock, token_hash, interval=1.0):
        yield ServerSentEvent(event="menu", id=version, data=version)


def validate_shop(shop, values):
    if shop == "bakery" and values.kind == "coffee":
        raise CoffeeOutsideCoffeeShop


@router.post("/{shop}/items", response_model=ItemView, status_code=201)
def add(
    shop: Shop,
    values: ItemValues,
    actor: LockedMenuMaintainer,
    db: Db,
):
    validate_shop(shop, values)
    rows = items(db, shop)
    row = MenuItem(
        shop=shop, position=max((r.position for r in rows), default=-1) + 1, **values.model_dump()
    )
    db.add(row)
    # The response contains the new item's ID.
    db.flush()
    return row


class Reorder(BaseModel):
    ids: list[UUID] = Field(max_length=10000)


class Favourites(BaseModel):
    ids: list[UUID] = Field(max_length=FAVOURITE_SLOTS)


@router.post("/favourites")
def curate(
    values: Favourites,
    actor: LockedMember,
    db: Db,
) -> dict[str, bool]:
    if actor.roles.isdisjoint({Role.ADMINISTRATOR, Role.MENU_MAINTAINER}):
        raise FavouritesPermissionRequired
    positions = {id: index for index, id in enumerate(values.ids)}
    rows = db.scalars(
        select(MenuItem).where(
            MenuItem.favourite_position.is_not(None) | MenuItem.id.in_(values.ids)
        )
    ).all()
    eligible = {row.id for row in rows if not row.retired}
    if len(eligible.intersection(positions)) != len(values.ids):
        raise FavouritesInvalid
    for row in rows:
        row.favourite_position = positions.get(row.id)
    return {"saved": True}


@router.post("/{shop}/items/reorder")
def reorder(
    shop: Shop,
    values: Reorder,
    actor: LockedMenuMaintainer,
    db: Db,
):
    rows = items(db, shop)
    if len(set(values.ids)) != len(values.ids) or set(values.ids) != {row.id for row in rows}:
        raise MenuChanged
    positions = {id: index for index, id in enumerate(values.ids)}
    for row in rows:
        row.position = positions[row.id]
    return {"saved": True}


@router.post("/{shop}/items/{item_id}", response_model=ItemView)
def edit(
    shop: Shop,
    item_id: UUID,
    values: ItemValues,
    actor: LockedMenuMaintainer,
    db: Db,
):
    validate_shop(shop, values)
    row = db.get(MenuItem, item_id)
    if not row or row.shop != shop:
        raise MenuItemNotFound
    for key, value in values.model_dump().items():
        setattr(row, key, value)
    if row.retired:
        row.favourite_position = None
    return row
