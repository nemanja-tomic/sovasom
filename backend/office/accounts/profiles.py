from typing import Annotated

from pydantic import AfterValidator, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from office.accounts.models import Account, Grant, Role


def required_display_name(value: str) -> str:
    if not (name := value.strip()):
        raise ValueError("Enter a display name.")
    return name


# No min_length: Pydantic would check it first and hide our message for an empty name.
DisplayNameValue = Annotated[str, Field(max_length=100), AfterValidator(required_display_name)]


def account_profile(account: Account, db: Session) -> dict:
    roles = set(db.scalars(select(Grant.role).where(Grant.account_id == account.id)))
    return {
        "id": str(account.id),
        "display_name": account.display_name,
        "email": account.email,
        "is_administrator": Role.ADMINISTRATOR in roles,
        "is_menu_maintainer": Role.MENU_MAINTAINER in roles,
    }
