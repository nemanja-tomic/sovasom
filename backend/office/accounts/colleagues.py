"""Administrator access management, serialized through the installation row."""

import secrets
import uuid
from collections.abc import Callable
from datetime import datetime
from typing import Annotated

from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, StrictBool, field_validator
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from office import constants
from office.accounts.credentials import lock_account, revoke_sessions, temporary_credentials
from office.accounts.models import Account, Grant, Membership
from office.accounts.profiles import account_profile
from office.accounts.routes import database, locked_office_member, passwords
from office.requests.models import RequestLine, SubmittedRequest, withdraw_request
from office.runs.lifecycle import cancel_active_run, close_due_runs
from office.runs.models import Run

router = APIRouter(prefix="/api/office/colleagues")
membership_router = APIRouter(prefix="/api/office/membership")


def administrator(
    account: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    if not db.get(Grant, (account.id, "administrator")):
        raise HTTPException(403, "Only office administrators can manage colleagues.")
    return account


class Permissions(BaseModel):
    is_administrator: bool | None = None
    is_menu_maintainer: bool | None = None


class NewColleague(BaseModel):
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
    accounts = db.execute(
        select(Account, Membership)
        .join(Membership)
        .where(Account.enabled)
        .order_by(Account.display_name, Account.id)
    )
    return [
        account_profile(account, db) | {"membership_active": membership.active}
        for account, membership in accounts
    ]


@router.post("", status_code=201)
def create_colleague(
    values: NewColleague,
    request: Request,
    actor: Annotated[Account, Depends(administrator)],
    db: Annotated[Session, Depends(database)],
):
    temporary = secrets.token_urlsafe(24)
    expires = request.app.state.now() + constants.TEMPORARY_PASSWORD_LIFETIME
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
    if values.is_administrator is False:
        protect_last_administrator(db, account_id)
    assign_permissions(account_id, values, db)
    db.commit()
    return account_profile(account, db)


def protect_last_administrator(db, account_id):
    if db.get(Grant, (account_id, "administrator")):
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


def end_membership(
    db: Session, account_id: uuid.UUID, clock: Callable[[], datetime], actor_id: uuid.UUID
):
    # The caller holds the installation lock. The account lock also excludes
    # login, so a concurrent login cannot create a session after revocation.
    account = lock_account(db, account_id)
    membership = db.get(Membership, account_id)
    if not account or not account.enabled or not membership or not membership.active:
        raise HTTPException(404, "Active office membership not found.")
    apply_membership_removal(db, membership, clock, actor_id)
    return account


def apply_membership_removal(
    db: Session, membership: Membership, clock: Callable[[], datetime], actor_id: uuid.UUID
):
    account_id = membership.account_id
    protect_last_administrator(db, account_id)
    now = clock()
    close_due_runs(db, now, commit=False)
    run = db.scalar(select(Run).where(Run.status.in_(("accepting", "shopping"))))
    if run and run.runner_id == account_id:
        cancel_active_run(db, run, now, "The runner's office membership ended.", actor_id)
    elif run and run.status == "accepting":
        saved = db.scalar(
            select(SubmittedRequest).where(
                SubmittedRequest.run_id == run.id, SubmittedRequest.account_id == account_id
            )
        )
        if saved:
            withdraw_request(db, saved)
    membership.active = False
    assign_permissions(
        account_id, Permissions(is_administrator=False, is_menu_maintainer=False), db
    )
    revoke_sessions(db, account_id, now)


@membership_router.post("/leave", status_code=204)
def leave(
    request: Request,
    actor: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    end_membership(db, actor.id, request.app.state.now, actor.id)
    db.commit()


@router.post("/{account_id}/remove")
def remove(
    account_id: uuid.UUID,
    request: Request,
    actor: Annotated[Account, Depends(administrator)],
    db: Annotated[Session, Depends(database)],
):
    account = end_membership(db, account_id, request.app.state.now, actor.id)
    db.commit()
    return account_profile(account, db) | {"membership_active": False}


class AccountDeletion(BaseModel):
    request_confirmed: StrictBool


@router.post("/{account_id}/delete", status_code=204)
def delete_account(
    account_id: uuid.UUID,
    values: AccountDeletion,
    request: Request,
    actor: Annotated[Account, Depends(administrator)],
    db: Annotated[Session, Depends(database)],
):
    if not values.request_confirmed:
        raise HTTPException(422, "Confirm the account holder requested deletion.")
    account = lock_account(db, account_id)
    membership = db.get(Membership, account_id)
    if not account or not account.enabled or not membership:
        raise HTTPException(404, "Colleague not found.")
    if membership.active:
        apply_membership_removal(db, membership, request.app.state.now, actor.id)
    db.execute(
        update(Run)
        .where(
            Run.status == "shopping",
            Run.id.in_(
                select(SubmittedRequest.run_id).where(SubmittedRequest.account_id == account_id)
            ),
        )
        .values(revision=Run.revision + 1)
    )
    db.execute(
        update(RequestLine)
        .where(
            RequestLine.request_id.in_(
                select(SubmittedRequest.id).where(SubmittedRequest.account_id == account_id)
            )
        )
        .values(note="")
    )
    db.delete(account)
    db.commit()


@router.post("/{account_id}/restore")
def restore(
    account_id: uuid.UUID,
    actor: Annotated[Account, Depends(administrator)],
    db: Annotated[Session, Depends(database)],
):
    account = lock_account(db, account_id)
    membership = db.get(Membership, account_id)
    if not account or not account.enabled or not membership:
        raise HTTPException(404, "Colleague not found.")
    if not membership.active:
        assign_permissions(
            account_id, Permissions(is_administrator=False, is_menu_maintainer=False), db
        )
        membership.active = True
    db.commit()
    return account_profile(account, db) | {"membership_active": True}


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
