from uuid import uuid4

import pytest
from conftest import assert_rejected, sign_in
from sqlalchemy import delete, func, update
from test_colleagues import activate, mutate

from office.accounts.models import Account, LoginSession, Membership


def item(name="Flat white", **changes):
    return {
        "name": name,
        "kind": "coffee",
        "blend_price": "190.00",
        "specialty_price": "240.00",
        "price": None,
        "available": True,
        "retired": False,
        **changes,
    }


def test_maintainer_changes_persist_with_stable_identity_and_order(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    path = "/api/office/menus/coffee/items"
    response = mutate(client, token, path, item(blend_price="190", specialty_price="240"))
    assert response.status_code == 201
    first = response.json()
    assert first["blend_price"] == "190.00"
    assert first["specialty_price"] == "240.00"
    reloaded = client.get("/api/office/menus").json()[0]["items"][0]
    assert reloaded == first
    second = mutate(client, token, path, item("Espresso")).json()
    assert (
        mutate(client, token, path + "/reorder", {"ids": [second["id"], first["id"]]}).status_code
        == 200
    )
    saved = mutate(client, token, f"{path}/{first['id']}", item("Renamed", available=False)).json()
    assert saved["id"] == first["id"]
    assert saved["blend_price"] == "190.00"
    assert saved["specialty_price"] == "240.00"
    rows = client.get("/api/office/menus").json()[0]["items"]
    assert [row["id"] for row in rows] == [second["id"], first["id"]]
    assert rows[1]["available"] is False
    assert mutate(client, token, f"{path}/{first['id']}", item(retired=True)).status_code == 200
    assert client.get("/api/office/menus").json()[0]["items"][1]["retired"] is True
    assert (
        client.delete(
            f"{path}/{first['id']}", headers={"Origin": "https://testserver", "X-CSRF-Token": token}
        ).status_code
        == 405
    )


def test_menu_validation_and_permission_denial(office):
    client, _, _ = office
    assert client.get("/api/office/menus").status_code == 401
    token = sign_in(client).json()["csrf_token"]
    path = "/api/office/menus/bakery/items"
    for invalid in [
        item(),
        item(kind="other", price="-1"),
        item(name="  "),
        item(kind="other", price="1", blend_price=None, specialty_price="2"),
        item(kind="other", price="1.001", blend_price=None, specialty_price=None),
    ]:
        assert mutate(client, token, path, invalid).status_code == 422
    bread = item("Bread", kind="other", price="120", blend_price=None, specialty_price=None)
    created = mutate(client, token, path, bread)
    assert created.status_code == 201
    assert created.json()["price"] == "120.00"
    assert client.get("/api/office/menus").json()[1]["items"][0] == created.json()
    assert mutate(client, token, path + "/reorder", {"ids": []}).status_code == 409
    activate(client, token, "member@example.com")
    token = sign_in(
        client, email="member@example.com", password="personal synthetic password"
    ).json()["csrf_token"]
    assert client.get("/api/office/menus").status_code == 200
    assert mutate(client, token, path, bread).status_code == 403
    assert (
        mutate(client, token, path + "/reorder", {"ids": [created.json()["id"]]}).status_code == 403
    )
    assert mutate(client, token, path + "/" + created.json()["id"], bread).status_code == 403


def test_maintainer_grant_is_independent_and_revocation_applies_to_existing_session(office):
    from httpx import Cookies

    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    colleague = activate(client, token, "maintainer@example.com")
    assert (
        mutate(
            client,
            token,
            f"/api/office/colleagues/{colleague}/permissions",
            {"is_menu_maintainer": True},
        ).status_code
        == 200
    )
    admin_cookies = Cookies(client.cookies)
    client.cookies.clear()
    identity = sign_in(
        client, email="maintainer@example.com", password="personal synthetic password"
    ).json()
    member_cookies = Cookies(client.cookies)
    path = "/api/office/menus/coffee/items"
    added = mutate(client, identity["csrf_token"], path, item())
    assert added.status_code == 201
    ids = [added.json()["id"]]
    assert mutate(client, identity["csrf_token"], FAVOURITES, {"ids": ids}).status_code == 200
    assert client.get("/api/office/colleagues").status_code == 403
    for invalid in [
        item(blend_price=None),
        item(price="100"),
        item(specialty_price="1.001"),
        item(specialty_price="NaN"),
        item(blend_price="-1"),
        item(kind="unknown"),
    ]:
        assert mutate(client, identity["csrf_token"], path, invalid).status_code == 422
    client.cookies.clear()
    client.cookies.update(admin_cookies)
    assert (
        mutate(
            client,
            token,
            f"/api/office/colleagues/{colleague}/permissions",
            {"is_menu_maintainer": False},
        ).status_code
        == 200
    )
    client.cookies.clear()
    client.cookies.update(member_cookies)
    assert mutate(client, identity["csrf_token"], path, item()).status_code == 403
    assert mutate(client, identity["csrf_token"], FAVOURITES, {"ids": []}).status_code == 403
    assert favourites(client) == ids
    assert client.get("/api/office/menus").status_code == 200


FAVOURITES = "/api/office/menus/favourites"
COFFEE = "/api/office/menus/coffee/items"


def favourites(client):
    rows = [
        row
        for shop in client.get("/api/office/menus").json()
        for row in shop["items"]
        if row["favourite_position"] is not None
    ]
    return [row["id"] for row in sorted(rows, key=lambda row: row["favourite_position"])]


def test_office_favourites_persist_in_curated_order_across_shops(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    coffee = mutate(client, token, COFFEE, item()).json()["id"]
    bread = item("Bread", kind="other", price="120", blend_price=None, specialty_price=None)
    bakery = mutate(client, token, "/api/office/menus/bakery/items", bread).json()["id"]
    for ids in [[bakery, coffee], [coffee, bakery], []]:
        assert mutate(client, token, FAVOURITES, {"ids": ids}).status_code == 200
        assert favourites(client) == ids


def test_invalid_favourites_leave_all_six_slots_intact(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    ids = [mutate(client, token, COFFEE, item(str(i))).json()["id"] for i in range(7)]
    retired = mutate(client, token, COFFEE, item(retired=True)).json()["id"]
    assert mutate(client, token, FAVOURITES, {"ids": ids[:6]}).status_code == 200
    for invalid in [ids, [ids[0]] * 2, [retired], ["00000000-0000-0000-0000-000000000000"]]:
        assert mutate(client, token, FAVOURITES, {"ids": invalid}).status_code == 422
        assert favourites(client) == ids[:6]


def test_retirement_alone_removes_a_favourite(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    ids = [mutate(client, token, COFFEE, item(name)).json()["id"] for name in ["A", "B"]]
    assert mutate(client, token, FAVOURITES, {"ids": ids}).status_code == 200
    assert mutate(client, token, COFFEE + "/reorder", {"ids": ids[::-1]}).status_code == 200
    path = f"{COFFEE}/{ids[0]}"
    for available in [False, True]:
        assert mutate(client, token, path, item("A", available=available)).status_code == 200
        assert favourites(client) == ids
    assert mutate(client, token, path, item("A", retired=True)).status_code == 200
    assert favourites(client) == ids[1:]
    assert mutate(client, token, path, item("A")).status_code == 200
    assert favourites(client) == ids[1:]


def test_administrator_can_curate_without_menu_maintenance(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    coffee = mutate(client, token, COFFEE, item()).json()["id"]
    colleague = activate(client, token, "admin@example.com")
    path = f"/api/office/colleagues/{colleague}/permissions"
    assert mutate(client, token, path, {"is_administrator": True}).status_code == 200
    token = sign_in(
        client, email="admin@example.com", password="personal synthetic password"
    ).json()["csrf_token"]
    assert mutate(client, token, FAVOURITES, {"ids": [coffee]}).status_code == 200
    assert favourites(client) == [coffee]
    assert mutate(client, token, COFFEE, item()).status_code == 403


def watch(app, client):
    from office.accounts.cookies import SESSION_COOKIE, digest
    from office.menus.routes import menu_updates

    token_hash = digest(client.cookies[SESSION_COOKIE])
    return menu_updates(app.state.sessions, app.state.now, token_hash, interval=0.01)


def test_menu_updates_announce_each_confirmed_change_without_private_data(office):
    import asyncio

    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    path = "/api/office/menus/coffee/items"
    first = mutate(client, token, path, item()).json()
    second = mutate(client, token, path, item("Espresso")).json()
    app = client.app

    async def scenario():
        updates = watch(app, client)
        seen = [await anext(updates)]
        for change in (
            lambda: mutate(client, token, path + "/reorder", {"ids": [second["id"], first["id"]]}),
            lambda: mutate(client, token, f"{path}/{first['id']}", item("Renamed")),
            lambda: mutate(client, token, f"{path}/{first['id']}", item(available=False)),
            lambda: mutate(client, token, f"{path}/{first['id']}", item(retired=True)),
        ):
            assert change().status_code == 200
            seen.append(await asyncio.wait_for(anext(updates), 5))
        # A reconnecting client is told the current version immediately.
        resumed = await asyncio.wait_for(anext(watch(app, client)), 5)
        await updates.aclose()
        return seen, resumed

    seen, resumed = asyncio.run(scenario())
    assert len(set(seen)) == len(seen)
    assert resumed == seen[-1]
    assert all(len(version) == 64 and "Espresso" not in version for version in seen)


@pytest.mark.parametrize(
    "change",
    [
        pytest.param(update(LoginSession).values(revoked_at=func.now()), id="signed out"),
        pytest.param(
            update(LoginSession).values(expires_at=LoginSession.created_at), id="expired sign-in"
        ),
        pytest.param(update(Membership).values(active=False), id="ended membership"),
        pytest.param(update(Account).values(enabled=False), id="disabled account"),
        pytest.param(delete(Account), id="deleted account"),
        pytest.param(
            update(Account).values(temporary_password_expires_at=func.now()),
            id="temporary password",
        ),
    ],
)
def test_menu_updates_stop_when_office_access_is_lost(office, change):
    import asyncio

    client, _, sessions = office
    sign_in(client)

    async def scenario():
        updates = watch(client.app, client)
        await anext(updates)
        with sessions.begin() as db:
            db.execute(change)
        return [version async for version in updates]

    assert asyncio.run(asyncio.wait_for(scenario(), 5)) == []


def test_rejected_menu_changes_say_what_is_wrong(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    saved = mutate(client, token, COFFEE, item()).json()["id"]
    bakery = "/api/office/menus/bakery/items"
    assert_rejected(
        mutate(client, token, bakery, item()),
        422,
        "coffee_outside_coffee_shop",
        "Coffee choices belong to the coffee shop.",
    )
    not_found = (404, "menu_item_not_found", "Menu item not found.")
    assert_rejected(mutate(client, token, f"{COFFEE}/{uuid4()}", item()), *not_found)
    bread = item("Bread", kind="other", price="120", blend_price=None, specialty_price=None)
    assert_rejected(mutate(client, token, f"{bakery}/{saved}", bread), *not_found)
    assert_rejected(
        mutate(client, token, COFFEE + "/reorder", {"ids": []}),
        409,
        "menu_changed",
        "Menu changed. Refresh before reordering.",
    )
    assert_rejected(
        mutate(client, token, FAVOURITES, {"ids": [saved, saved]}),
        422,
        "favourites_invalid",
        "Choose distinct, current menu items.",
    )


def test_colleagues_without_a_grant_cannot_change_menus_or_favourites(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    activate(client, token, "member@example.com")
    token = sign_in(
        client, email="member@example.com", password="personal synthetic password"
    ).json()["csrf_token"]
    assert_rejected(
        mutate(client, token, COFFEE, item()),
        403,
        "menu_maintainer_required",
        "Only menu maintainers can change menus.",
    )
    assert_rejected(
        mutate(client, token, FAVOURITES, {"ids": []}),
        403,
        "favourites_permission_required",
        "Only administrators and menu maintainers can change favourites.",
    )
