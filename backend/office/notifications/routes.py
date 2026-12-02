import base64
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from office.accounts.models import Account, LoginSession
from office.accounts.routes import current_session, database, locked_office_member, office_member
from office.notifications.models import Preferences, Subscription

router = APIRouter(prefix="/api/notifications")
DB = Annotated[Session, Depends(database)]
Member = Annotated[Account, Depends(office_member)]
LockedMember = Annotated[Account, Depends(locked_office_member)]
Login = Annotated[LoginSession, Depends(current_session)]


class Categories(BaseModel):
    model_config = ConfigDict(extra="forbid")
    new_runs: bool = True
    closing_reminders: bool = True
    joined_updates: bool = True


def categories(db, account_id):
    saved = db.get(Preferences, account_id)
    return {key: getattr(saved, key) if saved else True for key in Categories.model_fields}


@router.get("")
def status(request: Request, actor: Member, session: Login, db: DB):
    return {
        "preferences": categories(db, actor.id),
        "public_key": request.app.state.settings.vapid_public_key,
        "device_enabled": db.scalar(
            select(Subscription.id).where(Subscription.session_hash == session.token_hash)
        )
        is not None,
    }


@router.put("/preferences")
def preferences(values: Categories, actor: LockedMember, db: DB):
    saved = db.get(Preferences, actor.id)
    if saved is None:
        saved = Preferences(account_id=actor.id)
        db.add(saved)
    for key, value in values.model_dump().items():
        setattr(saved, key, value)
    db.commit()
    return categories(db, actor.id)


class Keys(BaseModel):
    p256dh: str = Field(max_length=128)
    auth: str = Field(max_length=64)

    @field_validator("p256dh", "auth")
    @classmethod
    def valid_key(cls, value, info):
        try:
            decoded = base64.b64decode(
                value + "=" * (-len(value) % 4), altchars=b"-_", validate=True
            )
            if len(decoded) != (65 if info.field_name == "p256dh" else 16):
                raise ValueError()
            if info.field_name == "p256dh":
                from cryptography.hazmat.primitives.asymmetric.ec import (
                    SECP256R1,
                    EllipticCurvePublicKey,
                )

                EllipticCurvePublicKey.from_encoded_point(SECP256R1(), decoded)
        except ValueError, TypeError:
            raise ValueError("Invalid subscription key") from None
        return value


class Device(BaseModel):
    model_config = ConfigDict(extra="forbid")
    endpoint: str = Field(max_length=2048)
    keys: Keys

    @field_validator("endpoint")
    @classmethod
    def push_service(cls, value):
        parsed = urlsplit(value)
        # Never turn authenticated subscription registration into an arbitrary URL fetch.
        allowed = {"fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"}
        if (
            parsed.scheme != "https"
            or parsed.hostname not in allowed
            or parsed.port not in (None, 443)
            or parsed.username
            or parsed.password
            or parsed.fragment
        ):
            raise ValueError("Unsupported push service")
        return value


@router.put("/device", status_code=204)
def register(values: Device, request: Request, actor: LockedMember, session: Login, db: DB):
    if not request.app.state.settings.vapid_public_key:
        raise HTTPException(503, "Notifications are not configured yet.")
    saved = db.scalar(select(Subscription).where(Subscription.endpoint == values.endpoint))
    if saved and saved.session_hash != session.token_hash:
        raise HTTPException(409, "This subscription belongs to another sign-in. Disable it first.")
    if saved is None:
        saved = Subscription(
            session_hash=session.token_hash,
            endpoint=values.endpoint,
            created_at=request.app.state.now(),
        )
        db.add(saved)
    saved.p256dh = values.keys.p256dh
    saved.auth = values.keys.auth
    db.commit()


@router.delete("/device", status_code=204)
def unregister(actor: LockedMember, session: Login, db: DB):
    for saved in db.scalars(
        select(Subscription).where(Subscription.session_hash == session.token_hash)
    ):
        db.delete(saved)
    db.commit()
