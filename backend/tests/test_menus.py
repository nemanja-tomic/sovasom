from conftest import sign_in
from test_colleagues import activate, mutate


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
    assert mutate(client, identity["csrf_token"], path, item()).status_code == 201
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
    assert client.get("/api/office/menus").status_code == 200
