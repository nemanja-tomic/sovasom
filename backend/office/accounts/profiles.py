from sqlalchemy import select
from sqlalchemy.orm import Session

from office.accounts.models import Account, Grant


def account_profile(account: Account, db: Session) -> dict:
    roles = set(db.scalars(select(Grant.role).where(Grant.account_id == account.id)))
    return {
        "id": str(account.id),
        "display_name": account.display_name,
        "email": account.email,
        "is_administrator": "administrator" in roles,
        "is_menu_maintainer": "menu_maintainer" in roles,
    }
