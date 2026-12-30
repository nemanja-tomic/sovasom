import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from office.database import Base


class RunStatus(StrEnum):
    ACCEPTING = "accepting"
    SHOPPING = "shopping"
    COLLECTED = "collected"
    CANCELLED = "cancelled"


ACTIVE_STATUSES = frozenset({RunStatus.ACCEPTING, RunStatus.SHOPPING})
ENDED_STATUSES = frozenset({RunStatus.COLLECTED, RunStatus.CANCELLED})


class Run(Base):
    __tablename__ = "runs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('accepting', 'shopping', 'collected', 'cancelled')",
            name="runs_status_known",
        ),
        CheckConstraint("length(trim(title)) > 0", name="runs_title_not_blank"),
        CheckConstraint(
            "duration_minutes BETWEEN 1 AND 180", name="runs_duration_minutes_in_range"
        ),
        Index(
            "uq_runs_single_active",
            text("(1)"),
            unique=True,
            postgresql_where=text("status IN ('accepting', 'shopping')"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    runner_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("accounts.id", ondelete="SET NULL"), index=True
    )
    title: Mapped[str] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(16), index=True, default=RunStatus.ACCEPTING)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    closes_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    duration_minutes: Mapped[int] = mapped_column(Integer)
    reminders_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    # Announcing sets it true; rows from before the rollout stay false (draft-and-note workflow).
    request_cards: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    revision: Mapped[int] = mapped_column(Integer, server_default="1")
    cancelled_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
