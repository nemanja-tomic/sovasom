import pytest
from conftest import PUBLIC_ORIGIN, sign_in
from httpx import Cookies
from test_colleagues import activate, mutate


def test_profile_and_password_change_preserve_identity_and_revoke_sessions(office):
    client, _, _ = office
    identity = sign_in(client).json()
    old = Cookies(client.cookies)
    token = sign_in(client).json()["csrf_token"]
    response = mutate(client, token, "/api/account/profile", {"display_name": "  New name  "})
    assert response.status_code == 200
    assert response.json()["id"] == identity["account"]["id"]
    assert response.json()["display_name"] == "New name"
    assert mutate(client, token, "/api/account/profile", {"display_name": " "}).status_code == 422
    path = "/api/account/password"
    assert (
        mutate(
            client, token, path, {"current_password": "wrong", "password": "new synthetic password"}
        ).status_code
        == 401
    )
    assert (
        mutate(
            client,
            token,
            path,
            {"current_password": "synthetic password only", "password": "new synthetic password"},
        ).status_code
        == 204
    )
    assert client.get("/api/auth/session").status_code == 401
    client.cookies.update(old)
    assert client.get("/api/auth/session").status_code == 401
    assert sign_in(client).status_code == 401
    assert sign_in(client, password="new synthetic password").status_code == 200


def test_admin_recovery_corrects_email_and_invalidates_credentials(office):
    client, now, _ = office
    admin = sign_in(client).json()
    colleague = activate(client, admin["csrf_token"], "new@example.com")
    admin_cookies = Cookies(client.cookies)
    client.cookies.clear()
    member = sign_in(client, email="new@example.com", password="personal synthetic password").json()
    member_cookies = Cookies(client.cookies)
    path = f"/api/office/colleagues/{colleague}/reset-credentials"
    assert mutate(client, member["csrf_token"], path, {}).status_code == 403
    client.cookies.clear()
    client.cookies.update(admin_cookies)
    token = admin["csrf_token"]
    assert mutate(client, token, path, {"email": "colleague@example.com"}).status_code == 409
    result = mutate(client, token, path, {"email": "CORRECTED@example.com"})
    assert result.status_code == 200
    body = result.json()
    assert body["colleague"]["id"] == colleague
    assert body["colleague"]["email"] == "corrected@example.com"
    assert "temporary_password" not in client.get("/api/office/colleagues").text
    client.cookies.clear()
    client.cookies.update(member_cookies)
    assert client.get("/api/auth/session").status_code == 401
    assert (
        sign_in(
            client, email="corrected@example.com", password="personal synthetic password"
        ).status_code
        == 401
    )
    assert sign_in(
        client, email="corrected@example.com", password=body["temporary_password"]
    ).json()["requires_password_setup"]
    from datetime import timedelta

    now[0] += timedelta(hours=24)
    assert client.get("/api/auth/session").status_code == 403


def test_operator_recovery_is_explicit_and_bootstrap_remains_noop(office, database_url):
    import json
    import os
    import subprocess
    import sys
    from pathlib import Path

    from office.config import Settings
    from office.setup import initialize

    client, _, _ = office
    sign_in(client)
    old = Cookies(client.cookies)
    assert (
        initialize(
            Settings(_env_file=None, database_url=database_url, public_origin=PUBLIC_ORIGIN), {}
        )
        is False
    )
    command = [Path(sys.executable).with_name("office-recover-admin"), "--email"]
    env = {**os.environ, "DATABASE_URL": database_url, "PUBLIC_ORIGIN": PUBLIC_ORIGIN}
    denied = subprocess.run(
        [*command, "wrong@example.com"], env=env, capture_output=True, text=True
    )
    assert denied.returncode == 1
    assert "temporary_password" not in denied.stdout
    recovered = subprocess.run(
        [*command, "colleague@example.com"], env=env, capture_output=True, text=True
    )
    assert recovered.returncode == 0
    body = json.loads(recovered.stdout)
    client.cookies.update(old)
    assert client.get("/api/auth/session").status_code == 401
    assert sign_in(client).status_code == 401
    assert sign_in(client, password=body["temporary_password"]).json()["requires_password_setup"]


def test_reset_waiting_for_serialization_rechecks_revoked_actor(office):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event

    from sqlalchemy import event, select

    from office.accounts.cookies import digest
    from office.accounts.models import Installation, LoginSession

    client, now, sessions = office
    identity = sign_in(client).json()
    token = client.cookies.get("__Host-office_session")
    waiting = Event()
    engine = sessions.kw["bind"]

    def observe(connection, cursor, statement, parameters, context, many):
        if "installation" in statement.lower() and "FOR UPDATE" in statement:
            waiting.set()

    with sessions.begin() as db:
        db.scalar(select(Installation).where(Installation.id == 1).with_for_update())
        event.listen(engine, "before_cursor_execute", observe)
        with ThreadPoolExecutor(max_workers=1) as pool:
            result = pool.submit(
                mutate,
                client,
                identity["csrf_token"],
                f"/api/office/colleagues/{identity['account']['id']}/reset-credentials",
                {},
            )
            try:
                assert waiting.wait(timeout=10)
                db.get(LoginSession, digest(token)).revoked_at = now[0]
                db.commit()
                assert result.result(timeout=10).status_code == 401
            finally:
                event.remove(engine, "before_cursor_execute", observe)


def test_operator_refuses_recovery_with_multiple_administrators(office, database_url):
    import os
    import subprocess
    import sys
    from pathlib import Path

    client, _, _ = office
    identity = sign_in(client).json()
    colleague = activate(client, identity["csrf_token"], "second@example.com")
    assert (
        mutate(
            client,
            identity["csrf_token"],
            f"/api/office/colleagues/{colleague}/permissions",
            {"is_administrator": True},
        ).status_code
        == 200
    )
    response = subprocess.run(
        [
            Path(sys.executable).with_name("office-recover-admin"),
            "--email",
            "colleague@example.com",
        ],
        env={**os.environ, "DATABASE_URL": database_url, "PUBLIC_ORIGIN": PUBLIC_ORIGIN},
        capture_output=True,
        text=True,
    )
    assert response.returncode == 1
    assert not response.stdout
    assert client.get("/api/office/home").status_code == 200


def test_recovery_of_an_office_that_is_not_set_up_is_refused(db):
    from sqlalchemy import delete

    from office.accounts.models import Installation
    from office.recover_administrator import recover

    db.execute(delete(Installation))
    with pytest.raises(ValueError, match="Office is not initialized"):
        recover(db, "colleague@example.com")
