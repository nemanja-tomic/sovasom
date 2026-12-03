from sqlalchemy import func, select

from office.accounts.models import Account
from office.requests.models import RequestLine, SubmittedRequest

DELETED_COLLEAGUE = "Deleted colleague"


def request_rows(db, run_id, *, account_id=None):
    query = (
        select(
            SubmittedRequest, func.coalesce(Account.display_name, DELETED_COLLEAGUE), RequestLine
        )
        .outerjoin(Account, Account.id == SubmittedRequest.account_id)
        .join(RequestLine, RequestLine.request_id == SubmittedRequest.id)
        .where(SubmittedRequest.run_id == run_id)
        .order_by(Account.display_name, SubmittedRequest.id, RequestLine.position)
    )
    if account_id is not None:
        query = query.where(SubmittedRequest.account_id == account_id)
    return db.execute(query)


def shopping_list(rows):
    groups = {}
    for request, name, line in rows:
        key = (line.shop, line.item_id, line.coffee_choice, line.note)
        group = groups.setdefault(
            key,
            {
                "shop": line.shop,
                "item_id": line.item_id,
                "name": line.name,
                "coffee_choice": line.coffee_choice,
                "note": line.note,
                "quantity": 0,
                "unavailable_quantity": 0,
                "collect_quantity": 0,
                "contributions": {},
            },
        )
        group["quantity"] += line.quantity
        group["unavailable_quantity"] += line.unavailable_quantity
        group["collect_quantity"] += line.quantity - line.unavailable_quantity
        contribution = group["contributions"].setdefault(
            request.id,
            {
                "request_id": request.id,
                "name": name,
                "quantity": 0,
                "unavailable_quantity": 0,
                "collect_quantity": 0,
                "lines": [],
                "submitted_names": {},
            },
        )
        contribution["quantity"] += line.quantity
        contribution["unavailable_quantity"] += line.unavailable_quantity
        contribution["collect_quantity"] += line.quantity - line.unavailable_quantity
        contribution["lines"].append(
            {
                "id": line.id,
                "name": line.name,
                "quantity": line.quantity,
                "unavailable_quantity": line.unavailable_quantity,
                "collect_quantity": line.quantity - line.unavailable_quantity,
            }
        )
        names = contribution["submitted_names"]
        names[line.name] = names.get(line.name, 0) + line.quantity
    return [
        {**group, "contributions": list(group["contributions"].values())}
        for group in groups.values()
    ]


def retained_requests(rows):
    requests = {}
    for request, name, line in rows:
        detail = requests.setdefault(request.id, {"id": request.id, "name": name, "lines": []})
        detail["lines"].append(
            {
                "id": line.id,
                "shop": line.shop,
                "name": line.name,
                "coffee_choice": line.coffee_choice,
                "note": line.note,
                "quantity": line.quantity,
                "unavailable_quantity": line.unavailable_quantity,
                "unit_price": format(line.unit_price, ".2f"),
            }
        )
    return list(requests.values())
