import base64
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select

from office.accounts.models import Account, LoginSession
from office.accounts.routes import current_session, locked_office_member, office_member
from office.dependencies import Db
from office.notifications.errors import NotificationsNotConfigured, SubscriptionInUse
from office.notifications.models import Preferences, Subscription

router = APIRouter(prefix="/api/notifications")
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
def status(request: Request, actor: Member, session: Login, db: Db):
    return {
        "preferences": categories(db, actor.id),
        "public_key": request.app.state.settings.vapid_public_key,
        "device_enabled": db.scalar(
            select(Subscription.id).where(Subscription.session_hash == session.token_hash)
        )
        is not None,
    }


@router.put("/preferences")
def preferences(values: Categories, actor: LockedMember, db: Db):
    saved = db.get(Preferences, actor.id)
    if saved is None:
        saved = Preferences(account_id=actor.id)
        db.add(saved)
    for key, value in values.model_dump().items():
        setattr(saved, key, value)
    return categories(db, actor.id)


def check_key(name: str, value: str) -> None:
    decoded = base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)
    if len(decoded) != (65 if name == "p256dh" else 16):
        raise ValueError(f"{name} has the wrong length.")
    if name == "p256dh":
        from cryptography.hazmat.primitives.asymmetric.ec import SECP256R1, EllipticCurvePublicKey

        EllipticCurvePublicKey.from_encoded_point(SECP256R1(), decoded)


class Keys(BaseModel):
    p256dh: str = Field(max_length=128)
    auth: str = Field(max_length=64)

    @field_validator("p256dh", "auth")
    @classmethod
    def valid_key(cls, value, info):
        try:
            check_key(info.field_name, value)
        except ValueError, TypeError:
            raise ValueError("The browser sent an invalid subscription key.") from None
        return value


class Device(BaseModel):
    model_config = ConfigDict(extra="forbid")
    endpoint: str = Field(max_length=2048)
    keys: Keys

    @field_validator("endpoint")
    @classmethod
    def push_service(cls, value):
        unsupported = "This browser's push service is not supported."
        try:
            parsed = urlsplit(value)
            port = parsed.port
        except ValueError:
            # The parser's own message quotes the address.
            raise ValueError(unsupported) from None
        # Never turn authenticated subscription registration into an arbitrary URL fetch.
        allowed = {"fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"}
        if (
            parsed.scheme != "https"
            or parsed.hostname not in allowed
            or port not in (None, 443)
            or parsed.username
            or parsed.password
            or parsed.fragment
        ):
            raise ValueError(unsupported)
        return value


@router.put("/device", status_code=204)
def register(values: Device, request: Request, actor: LockedMember, session: Login, db: Db):
    if not request.app.state.settings.vapid_public_key:
        raise NotificationsNotConfigured
    saved = db.scalar(select(Subscription).where(Subscription.endpoint == values.endpoint))
    if saved and saved.session_hash != session.token_hash:
        raise SubscriptionInUse
    if saved is None:
        saved = Subscription(
            session_hash=session.token_hash,
            endpoint=values.endpoint,
            created_at=request.app.state.now(),
        )
        db.add(saved)
    saved.p256dh = values.keys.p256dh
    saved.auth = values.keys.auth


@router.delete("/device", status_code=204)
def unregister(actor: LockedMember, session: Login, db: Db):
    for saved in db.scalars(
        select(Subscription).where(Subscription.session_hash == session.token_hash)
    ):
        db.delete(saved)
