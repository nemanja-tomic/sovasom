"""Member browsing and explicitly granted menu maintenance."""

from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_serializer,
    field_validator,
    model_validator,
)
from sqlalchemy import select
from sqlalchemy.orm import Session

from office.accounts.models import Account, Grant
from office.accounts.routes import database, locked_office_member, office_member
from office.menus.models import MenuItem

router = APIRouter(prefix="/api/office/menus")
Shop = Literal["coffee", "bakery"]
Money = Annotated[Decimal, Field(ge=0, max_digits=10, decimal_places=2, allow_inf_nan=False)]


class ItemValues(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=100)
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

    @field_serializer("price", "blend_price", "specialty_price")
    def display_money(self, value):
        return format(value, ".2f") if value is not None else None


def maintainer(
    account: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    if not db.get(Grant, (account.id, "menu_maintainer")):
        raise HTTPException(403, "Only menu maintainers can change menus.")
    return account


def items(db, shop):
    return list(
        db.scalars(
            select(MenuItem).where(MenuItem.shop == shop).order_by(MenuItem.position, MenuItem.id)
        )
    )


@router.get("")
def browse(
    actor: Annotated[Account, Depends(office_member)],
    db: Annotated[Session, Depends(database)],
):
    return [
        {
            "id": shop,
            "name": name,
            "items": [ItemView.model_validate(row) for row in items(db, shop)],
        }
        for shop, name in [("coffee", "Coffee shop"), ("bakery", "Bakery")]
    ]


def validate_shop(shop, values):
    if shop == "bakery" and values.kind == "coffee":
        raise HTTPException(422, "Coffee choices belong to the coffee shop.")


@router.post("/{shop}/items", response_model=ItemView, status_code=201)
def add(
    shop: Shop,
    values: ItemValues,
    actor: Annotated[Account, Depends(maintainer)],
    db: Annotated[Session, Depends(database)],
):
    validate_shop(shop, values)
    rows = items(db, shop)
    row = MenuItem(
        shop=shop, position=max((r.position for r in rows), default=-1) + 1, **values.model_dump()
    )
    db.add(row)
    db.commit()
    return row


class Reorder(BaseModel):
    ids: list[UUID] = Field(max_length=10000)


@router.post("/{shop}/items/reorder")
def reorder(
    shop: Shop,
    values: Reorder,
    actor: Annotated[Account, Depends(maintainer)],
    db: Annotated[Session, Depends(database)],
):
    rows = items(db, shop)
    if len(set(values.ids)) != len(values.ids) or set(values.ids) != {row.id for row in rows}:
        raise HTTPException(409, "Menu changed. Refresh before reordering.")
    positions = {id: index for index, id in enumerate(values.ids)}
    for row in rows:
        row.position = positions[row.id]
    db.commit()
    return {"saved": True}


@router.post("/{shop}/items/{item_id}", response_model=ItemView)
def edit(
    shop: Shop,
    item_id: UUID,
    values: ItemValues,
    actor: Annotated[Account, Depends(maintainer)],
    db: Annotated[Session, Depends(database)],
):
    validate_shop(shop, values)
    row = db.get(MenuItem, item_id)
    if not row or row.shop != shop:
        raise HTTPException(404, "Menu item not found.")
    for key, value in values.model_dump().items():
        setattr(row, key, value)
    db.commit()
    return row
