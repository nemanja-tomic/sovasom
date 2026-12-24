from conftest import sign_in
from httpx import Cookies


def mutate(client, token, path, payload):
    return client.post(
        path,
        json=payload,
        headers={
            "Origin": "https://testserver",
            "X-CSRF-Token": token,
        },
    )


def create_colleague(client, token, email="new@example.com"):
    return mutate(
        client,
        token,
        "/api/office/colleagues",
        {
            "email": email,
            "display_name": "New colleague",
            "is_administrator": False,
            "is_menu_maintainer": False,
        },
    )


def test_creation_handoff_is_once_only_and_duplicate_email_is_rejected(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    created = create_colleague(client, token)
    assert created.status_code == 201
    body = created.json()
    assert len(body["temporary_password"]) >= 20
    assert body["colleague"]["email"] == "new@example.com"
    listing = client.get("/api/office/colleagues")
    assert listing.status_code == 200
    assert body["temporary_password"] not in listing.text
    assert "password" not in listing.text
    assert create_colleague(client, token, " NEW@EXAMPLE.COM ").status_code == 409


def test_temporary_access_is_setup_only_and_replacement_revokes_every_session(office):
    client, _, _ = office
    admin_token = sign_in(client).json()["csrf_token"]
    temporary = create_colleague(client, admin_token).json()["temporary_password"]
    identity = sign_in(client, email="new@example.com", password=temporary).json()
    assert identity["requires_password_setup"] is True
    old_cookies = Cookies(client.cookies)
    assert client.get("/api/auth/session").json()["requires_password_setup"] is True
    assert client.get("/api/office/home").status_code == 403
    assert client.get("/api/office/colleagues").status_code == 403
    identity = sign_in(client, email="new@example.com", password=temporary).json()
    token = identity["csrf_token"]
    assert (
        mutate(client, token, "/api/auth/setup-password", {"password": "short"}).status_code == 422
    )
    assert (
        mutate(client, token, "/api/auth/setup-password", {"password": temporary}).status_code
        == 422
    )
    response = mutate(
        client, token, "/api/auth/setup-password", {"password": "personal synthetic password"}
    )
    assert response.status_code == 204
    assert client.get("/api/office/home").status_code == 401
    client.cookies.clear()
    client.cookies.update(old_cookies)
    assert client.get("/api/auth/session").status_code == 401
    assert sign_in(client, email="new@example.com", password=temporary).status_code == 401
    identity = sign_in(
        client, email="new@example.com", password="personal synthetic password"
    ).json()
    assert identity["requires_password_setup"] is False
    assert client.get("/api/office/home").status_code == 200
    assert client.get("/api/office/colleagues").status_code == 403
    assert create_colleague(client, identity["csrf_token"]).status_code == 403
    assert (
        mutate(
            client,
            identity["csrf_token"],
            f"/api/office/colleagues/{identity['account']['id']}/permissions",
            {"is_administrator": True},
        ).status_code
        == 403
    )


def test_temporary_password_lifetime_follows_the_policy_constant(office, monkeypatch):
    from datetime import datetime, timedelta

    from office import constants

    monkeypatch.setattr(constants, "TEMPORARY_PASSWORD_LIFETIME", timedelta(hours=1))
    client, now, _ = office
    token = sign_in(client).json()["csrf_token"]
    created = create_colleague(client, token).json()
    assert datetime.fromisoformat(created["expires_at"]) == now[0] + timedelta(hours=1)
    now[0] += timedelta(minutes=10)
    path = f"/api/office/colleagues/{created['colleague']['id']}/reset-credentials"
    reset = mutate(client, token, path, {}).json()
    assert datetime.fromisoformat(reset["expires_at"]) == now[0] + timedelta(hours=1)
    client.cookies.clear()
    now[0] += timedelta(hours=1, microseconds=-1)
    assert sign_in(client, email="new@example.com", password=reset["temporary_password"]).json()[
        "requires_password_setup"
    ]
    client.cookies.clear()
    now[0] += timedelta(microseconds=1)
    response = sign_in(client, email="new@example.com", password=reset["temporary_password"])
    assert response.status_code == 403


def test_temporary_password_expires_at_exact_boundary_including_existing_session(office):
    from datetime import timedelta

    client, now, _ = office
    token = sign_in(client).json()["csrf_token"]
    temporary = create_colleague(client, token).json()["temporary_password"]
    now[0] += timedelta(hours=24, microseconds=-1)
    identity = sign_in(client, email="new@example.com", password=temporary).json()
    now[0] += timedelta(microseconds=1)
    response = mutate(
        client,
        identity["csrf_token"],
        "/api/auth/setup-password",
        {"password": "personal synthetic password"},
    )
    assert response.status_code == 403
    assert "administrator" in response.json()["detail"]
    assert client.get("/api/auth/session").status_code == 403
    response = sign_in(client, email="new@example.com", password=temporary)
    assert response.status_code == 403
    assert "administrator" in response.json()["detail"]
    assert mutate(client, identity["csrf_token"], "/api/auth/logout", {}).status_code == 204
    assert client.get("/api/auth/session").status_code == 401


def activate(client, admin_token, email):
    body = create_colleague(client, admin_token, email).json()
    saved = Cookies(client.cookies)
    client.cookies.clear()
    identity = sign_in(client, email=email, password=body["temporary_password"]).json()
    assert (
        mutate(
            client,
            identity["csrf_token"],
            "/api/auth/setup-password",
            {"password": "personal synthetic password"},
        ).status_code
        == 204
    )
    client.cookies.clear()
    client.cookies.update(saved)
    return body["colleague"]["id"]


def test_permissions_are_separate_current_and_last_administrator_is_protected(office):
    client, _, _ = office
    identity = sign_in(client).json()
    token = identity["csrf_token"]
    colleague = activate(client, token, "new@example.com")
    path = f"/api/office/colleagues/{colleague}/permissions"
    granted = mutate(client, token, path, {"is_administrator": True}).json()
    assert granted["is_administrator"] is True
    assert granted["is_menu_maintainer"] is False
    self_path = f"/api/office/colleagues/{identity['account']['id']}/permissions"
    assert (
        mutate(
            client, token, self_path, {"is_administrator": False, "is_menu_maintainer": False}
        ).status_code
        == 200
    )
    assert create_colleague(client, token).status_code == 403
    token = sign_in(client, email="new@example.com", password="personal synthetic password").json()[
        "csrf_token"
    ]
    response = mutate(client, token, path, {"is_administrator": False})
    assert response.status_code == 409
    assert "at least one" in response.json()["detail"]
    assert mutate(client, token, self_path, {"is_menu_maintainer": True}).status_code == 200
    assert (
        mutate(
            client, token, self_path, {"is_administrator": False, "is_menu_maintainer": False}
        ).status_code
        == 200
    )


def test_concurrent_administrators_cannot_both_demote_themselves(office):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from fastapi.testclient import TestClient

    client, _, _ = office
    first = sign_in(client).json()
    first_cookies = Cookies(client.cookies)
    second_id = activate(client, first["csrf_token"], "second@example.com")
    path = f"/api/office/colleagues/{second_id}/permissions"
    assert mutate(client, first["csrf_token"], path, {"is_administrator": True}).status_code == 200
    client.cookies.clear()
    second = sign_in(
        client, email="second@example.com", password="personal synthetic password"
    ).json()
    second_cookies = Cookies(client.cookies)
    barrier = Barrier(2)

    def demote(identity, cookies):
        with TestClient(client.app, base_url="https://testserver") as actor:
            actor.cookies.update(cookies)
            barrier.wait(timeout=10)
            return mutate(
                actor,
                identity["csrf_token"],
                f"/api/office/colleagues/{identity['account']['id']}/permissions",
                {"is_administrator": False},
            ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        a = pool.submit(demote, first, first_cookies)
        b = pool.submit(demote, second, second_cookies)
        results = [a.result(timeout=15), b.result(timeout=15)]
        assert sorted(results) == [200, 409]
    client.cookies.clear()
    client.cookies.update(first_cookies if results[0] == 409 else second_cookies)
    listing = client.get("/api/office/colleagues")
    assert listing.status_code == 200
    assert sum(row["is_administrator"] for row in listing.json()) == 1


def test_creation_validates_input_and_temporary_administrators_cannot_manage_access(office):
    client, _, _ = office
    identity = sign_in(client).json()
    token = identity["csrf_token"]
    for values in [
        {"display_name": "   ", "email": "valid@example.com"},
        {"display_name": "Valid", "email": "not-an-email"},
        {"email": "valid@example.com"},
    ]:
        assert mutate(client, token, "/api/office/colleagues", values).status_code == 422
    created = mutate(
        client,
        token,
        "/api/office/colleagues",
        {
            "display_name": "Temporary administrator",
            "email": "temp-admin@example.com",
            "is_administrator": True,
        },
    ).json()
    client.cookies.clear()
    temporary = sign_in(
        client, email="temp-admin@example.com", password=created["temporary_password"]
    ).json()
    assert client.get("/api/office/colleagues").status_code == 403
    assert create_colleague(client, temporary["csrf_token"]).status_code == 403
    assert (
        mutate(
            client,
            temporary["csrf_token"],
            f"/api/office/colleagues/{identity['account']['id']}/permissions",
            {},
        ).status_code
        == 403
    )


def test_permission_patch_preserves_other_administrators_independent_changes(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    colleague = activate(client, token, "new@example.com")
    path = f"/api/office/colleagues/{colleague}/permissions"
    assert mutate(client, token, path, {"is_menu_maintainer": True}).status_code == 200
    granted = mutate(client, token, path, {"is_administrator": True}).json()
    assert granted["is_menu_maintainer"] is True
    revoked = mutate(client, token, path, {"is_administrator": False}).json()
    assert revoked["is_menu_maintainer"] is True
    assert revoked["is_administrator"] is False
