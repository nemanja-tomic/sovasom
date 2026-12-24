"""Durable requests and server-priced request line snapshots."""

import uuid
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    Uuid,
    delete,
)
from sqlalchemy.orm import Mapped, Session, mapped_column

from office.database import Base


class SubmittedRequest(Base):
    __tablename__ = "requests"
    __table_args__ = (UniqueConstraint("run_id", "account_id"),)
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("runs.id"))
    account_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("accounts.id", ondelete="SET NULL")
    )
    revision: Mapped[int] = mapped_column(Integer, server_default="1")


class RequestLine(Base):
    __tablename__ = "request_lines"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="request_lines_quantity_positive"),
        CheckConstraint(
            "unavailable_quantity >= 0 AND unavailable_quantity <= quantity",
            name="request_lines_unavailable_quantity_in_range",
        ),
        CheckConstraint("unit_price >= 0", name="request_lines_unit_price_not_negative"),
        CheckConstraint(
            "coffee_choice IS NULL OR coffee_choice IN ('blend', 'specialty')",
            name="request_lines_coffee_choice_known",
        ),
    )
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    request_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("requests.id"))
    item_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("menu_items.id"))
    position: Mapped[int] = mapped_column(Integer)
    shop: Mapped[str] = mapped_column(String(10))
    name: Mapped[str] = mapped_column(String(100))
    coffee_choice: Mapped[str | None] = mapped_column(String(10))
    unit_price: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    quantity: Mapped[int] = mapped_column(Integer)
    unavailable_quantity: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    note: Mapped[str] = mapped_column(String(500), default="")


def withdraw_request(db: Session, saved: SubmittedRequest):
    db.execute(delete(RequestLine).where(RequestLine.request_id == saved.id))
    db.delete(saved)
