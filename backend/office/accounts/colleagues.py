"""Administrator access management, serialized through the installation row."""

import secrets
import uuid
from datetime import timedelta
from typing import Annotated

from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from office.accounts.models import Account, Grant, Installation, LoginSession, Membership
from office.accounts.profiles import account_profile
from office.accounts.routes import current_session, database, office_member, passwords

router = APIRouter(prefix="/api/office/colleagues")


def administrator(
    request: Request,
    account: Annotated[Account, Depends(office_member)],
    db: Annotated[Session, Depends(database)],
    session: Annotated[LoginSession, Depends(current_session)],
):
    # Serialize all grant mutations and recheck the actor after acquiring the lock.
    db.scalar(select(Installation).where(Installation.id == 1).with_for_update())
    db.refresh(session)
    db.refresh(account)
    membership = db.get(Membership, account.id)
    if session.revoked_at or session.expires_at <= request.app.state.now() or not account.enabled:
        raise HTTPException(401, "Please sign in again.")
    if not membership or not membership.active or account.temporary_password_expires_at:
        raise HTTPException(403, "Office access unavailable.")
    if not db.get(Grant, (account.id, "administrator")):
        raise HTTPException(403, "Only office administrators can manage colleagues.")
    return account


class Permissions(BaseModel):
    is_administrator: bool | None = None
    is_menu_maintainer: bool | None = None


class NewColleague(Permissions):
    is_administrator: bool = False
    is_menu_maintainer: bool = False
    email: str = Field(max_length=320)
    display_name: str = Field(min_length=1, max_length=100)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        try:
            return validate_email(value.strip(), check_deliverability=False).normalized.casefold()
        except EmailNotValidError:
            raise ValueError("Enter a valid email.") from None

    @field_validator("display_name")
    @classmethod
    def valid_name(cls, value):
        if not value.strip():
            raise ValueError("Enter a display name.")
        return value.strip()


def assign_permissions(account_id, permissions, db):
    for role, enabled in [
        ("administrator", permissions.is_administrator),
        ("menu_maintainer", permissions.is_menu_maintainer),
    ]:
        grant = db.get(Grant, (account_id, role))
        if enabled and not grant:
            db.add(Grant(account_id=account_id, role=role))
        elif grant and enabled is False:
            db.delete(grant)


@router.get("")
def colleagues(
    actor: Annotated[Account, Depends(administrator)], db: Annotated[Session, Depends(database)]
):
    accounts = db.scalars(
        select(Account)
        .join(Membership)
        .where(Membership.active)
        .order_by(Account.display_name, Account.id)
    )
    return [account_profile(account, db) for account in accounts]


@router.post("", status_code=201)
def create_colleague(
    values: NewColleague,
    request: Request,
    actor: Annotated[Account, Depends(administrator)],
    db: Annotated[Session, Depends(database)],
):
    temporary = secrets.token_urlsafe(24)
    expires = request.app.state.now() + timedelta(hours=24)
    account = Account(
        email=values.email,
        display_name=values.display_name,
        password_hash=passwords.hash(temporary),
        temporary_password_expires_at=expires,
    )
    db.add(account)
    try:
        db.flush()
        db.add(Membership(account_id=account.id))
        db.flush()
        assign_permissions(account.id, values, db)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "That email is already in use.") from None
    return {
        "colleague": account_profile(account, db),
        "temporary_password": temporary,
        "expires_at": expires,
    }


@router.post("/{account_id}/permissions")
def permissions(
    account_id: uuid.UUID,
    values: Permissions,
    actor: Annotated[Account, Depends(administrator)],
    db: Annotated[Session, Depends(database)],
):
    account = db.get(Account, account_id)
    membership = db.get(Membership, account_id)
    if not account or not membership or not membership.active:
        raise HTTPException(404, "Colleague not found.")
    if values.is_administrator is False and db.get(Grant, (account_id, "administrator")):
        administrators = list(
            db.scalars(
                select(Grant.account_id)
                .join(Membership)
                .join(Account)
                .where(Grant.role == "administrator", Membership.active, Account.enabled)
            )
        )
        if len(administrators) <= 1:
            raise HTTPException(409, "Keep at least one office administrator.")
    assign_permissions(account_id, values, db)
    db.commit()
    return account_profile(account, db)


class CredentialReset(BaseModel):
    email: str | None = Field(default=None, max_length=320)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        return NewColleague.valid_email(value) if value is not None else None


@router.post("/{account_id}/reset-credentials")
def reset_credentials(
    account_id: uuid.UUID,
    values: CredentialReset,
    request: Request,
    actor: Annotated[Account, Depends(administrator)],
    db: Annotated[Session, Depends(database)],
):
    from office.accounts.credentials import lock_account, temporary_credentials

    account = lock_account(db, account_id)
    membership = db.get(Membership, account_id)
    if not account or not account.enabled or not membership or not membership.active:
        raise HTTPException(404, "Colleague not found.")
    if values.email is not None:
        account.email = values.email
    try:
        temporary = temporary_credentials(db, account, request.app.state.now())
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "That email is already in use.") from None
    return {
        "colleague": account_profile(account, db),
        "temporary_password": temporary,
        "expires_at": account.temporary_password_expires_at,
    }
