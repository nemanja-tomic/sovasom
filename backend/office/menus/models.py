"""Stable menu identities; retirement never removes historical references."""

import uuid
from decimal import Decimal

from sqlalchemy import Boolean, CheckConstraint, Integer, Numeric, String, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from office.database import Base

FAVOURITE_SLOTS = 6


class MenuItem(Base):
    __tablename__ = "menu_items"
    __table_args__ = (
        CheckConstraint("shop IN ('coffee', 'bakery')", name="menu_items_shop_known"),
        CheckConstraint(
            "kind IN ('coffee', 'other') AND (kind != 'coffee' OR shop = 'coffee')",
            name="menu_items_kind_matches_shop",
        ),
        CheckConstraint("length(trim(name)) > 0", name="menu_items_name_not_blank"),
        CheckConstraint("position >= 0", name="menu_items_position_not_negative"),
        CheckConstraint(
            f"favourite_position BETWEEN 0 AND {FAVOURITE_SLOTS - 1}", name="favourite_slot"
        ),
        UniqueConstraint(
            "favourite_position",
            name="unique_favourite_slot",
            deferrable=True,
            initially="DEFERRED",
        ),
        CheckConstraint(
            "(kind = 'coffee' AND price IS NULL AND blend_price >= 0 "
            "AND specialty_price >= 0 AND blend_price IS NOT NULL "
            "AND specialty_price IS NOT NULL) OR "
            "(kind = 'other' AND price >= 0 AND price IS NOT NULL "
            "AND blend_price IS NULL AND specialty_price IS NULL)",
            name="menu_items_prices_match_kind",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    shop: Mapped[str] = mapped_column(String(10), index=True)
    name: Mapped[str] = mapped_column(String(100))
    kind: Mapped[str] = mapped_column(String(10))
    price: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    blend_price: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    specialty_price: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    available: Mapped[bool] = mapped_column(Boolean, default=True)
    retired: Mapped[bool] = mapped_column(Boolean, default=False)
    position: Mapped[int] = mapped_column(Integer)
    favourite_position: Mapped[int | None] = mapped_column(Integer)
