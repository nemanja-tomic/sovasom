from datetime import timedelta

from conftest import sign_in
from fastapi.testclient import TestClient
from test_colleagues import activate, mutate
from test_requests import prepare

PASSWORD = "personal synthetic password"
CONFIRMATION = {"request_confirmed": True}


def test_deletion_preserves_shopping_request_without_identity_or_notes(office):
    admin, now, headers, item, request_path = prepare(office)
    token = headers["X-CSRF-Token"]
    email = "deleted@example.com"
    account_id = activate(admin, token, email)
    colleague = f"/api/office/colleagues/{account_id}"
    run_path = request_path.removesuffix("/request")

    with TestClient(admin.app, base_url="https://testserver") as member:
        identity = sign_in(member, email=email, password=PASSWORD).json()
        assert (
            mutate(member, identity["csrf_token"], f"{colleague}/delete", CONFIRMATION).status_code
            == 403
        )
        for unconfirmed in ({}, {"request_confirmed": False}, {"request_confirmed": 1}):
            assert mutate(admin, token, f"{colleague}/delete", unconfirmed).status_code == 422
        assert (
            mutate(
                member,
                identity["csrf_token"],
                request_path,
                {
                    "lines": [
                        {
                            "item_id": item["id"],
                            "quantity": 2,
                            "coffee_choice": "blend",
                            "note": "Private note",
                        }
                    ]
                },
            ).status_code
            == 201
        )
        now[0] += timedelta(minutes=1)
        assert mutate(admin, token, f"{colleague}/delete", CONFIRMATION).status_code == 204
        assert member.get(run_path).status_code == 401
        assert sign_in(member, email=email, password=PASSWORD).status_code == 401

    shopping = admin.get("/api/office/runs/active").json()
    assert shopping["status"] == "shopping"
    assert shopping["shopping"][0]["contributions"][0]["name"] == "Deleted colleague"
    assert mutate(
        admin, token, f"{run_path}/collect", {"revision": shopping["revision"]}
    ).is_success
    retained = admin.get(run_path).json()["requests"][0]
    assert retained["name"] == "Deleted colleague"
    assert retained["lines"][0]["note"] == ""
    assert retained["lines"][0]["quantity"] == 2
    assert mutate(admin, token, f"{colleague}/restore", {}).status_code == 404
    assert activate(admin, token, email) != account_id
    with TestClient(admin.app, base_url="https://testserver") as replacement:
        assert sign_in(replacement, email=email, password=PASSWORD).is_success
        assert replacement.get(request_path).json() is None


def test_deleting_runner_cancels_active_run_and_erases_attribution(office):
    admin, _, _ = office
    token = sign_in(admin).json()["csrf_token"]
    runner_id = activate(admin, token, "runner@example.com")
    with TestClient(admin.app, base_url="https://testserver") as runner:
        identity = sign_in(runner, email="runner@example.com", password=PASSWORD).json()
        run = mutate(
            runner, identity["csrf_token"], "/api/office/runs", {"duration_minutes": 15}
        ).json()
        assert (
            mutate(
                admin, token, f"/api/office/colleagues/{runner_id}/delete", CONFIRMATION
            ).status_code
            == 204
        )
        assert runner.get("/api/office/runs/active").status_code == 401
    detail = admin.get(f"/api/office/runs/{run['id']}").json()["run"]
    assert (detail["status"], detail["runner_id"], detail["runner_name"]) == (
        "cancelled",
        None,
        "Deleted colleague",
    )
    assert admin.get("/api/office/runs/active").json() is None


def test_concurrent_administrators_cannot_delete_each_other(office):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    admin, _, _ = office
    first = sign_in(admin).json()
    first_path = f"/api/office/colleagues/{first['account']['id']}/delete"
    assert mutate(admin, first["csrf_token"], first_path, CONFIRMATION).status_code == 409
    second_id = activate(admin, first["csrf_token"], "second@example.com")
    second_path = f"/api/office/colleagues/{second_id}"
    assert mutate(
        admin, first["csrf_token"], f"{second_path}/permissions", {"is_administrator": True}
    ).is_success
    barrier = Barrier(2)

    def delete(client, token, path):
        barrier.wait(timeout=10)
        return mutate(client, token, path, CONFIRMATION).status_code

    with TestClient(admin.app, base_url="https://testserver") as second:
        second_token = sign_in(second, email="second@example.com", password=PASSWORD).json()[
            "csrf_token"
        ]
        with ThreadPoolExecutor(max_workers=2) as pool:
            delete_second = pool.submit(delete, admin, first["csrf_token"], f"{second_path}/delete")
            delete_first = pool.submit(delete, second, second_token, first_path)
            statuses = (delete_second.result(timeout=15), delete_first.result(timeout=15))
        assert statuses in {(204, 401), (401, 204)}
        remaining = (admin if statuses[0] == 204 else second).get("/api/office/colleagues")
        assert remaining.is_success
        assert len(remaining.json()) == 1
        assert remaining.json()[0]["is_administrator"] is True


def test_deleting_former_member_erases_push_registrations_and_preferences(office):
    from test_push import device, post, subscribed_office

    from office.notifications.delivery import deliver_pending

    admin, member, now, sessions = subscribed_office(office)
    account_id = member.get("/api/auth/session").json()["account"]["id"]
    colleague = f"/api/office/colleagues/{account_id}"
    assert post(
        member, "/api/notifications/preferences", {"joined_updates": False}, method="put"
    ).is_success
    assert post(admin, "/api/office/runs", {"duration_minutes": 15}).status_code == 201
    assert post(admin, f"{colleague}/remove").is_success
    assert post(admin, f"{colleague}/delete", CONFIRMATION).status_code == 204
    assert member.get("/api/notifications").status_code == 401

    attempted = []
    deliver_pending(sessions, now[0], lambda *args: attempted.append(args) or 201)
    assert attempted == []
    assert (
        activate(admin, admin.cookies.get("__Host-office_csrf"), "recipient@example.com")
        != account_id
    )
    with TestClient(admin.app, base_url="https://testserver") as replacement:
        assert sign_in(replacement, email="recipient@example.com", password=PASSWORD).is_success
        assert replacement.get("/api/notifications").json()["preferences"]["joined_updates"] is True
        assert (
            post(replacement, "/api/notifications/device", device(), method="put").status_code
            == 204
        )


def test_history_read_rechecks_session_after_concurrent_deletion(office):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    from typing import Annotated

    from fastapi import Depends, Request
    from sqlalchemy.orm import Session

    from office.accounts.models import LoginSession
    from office.accounts.routes import (
        authenticated_member,
        current_session,
        database,
        office_member,
    )

    admin, _, _ = office
    token = sign_in(admin).json()["csrf_token"]
    account_id = activate(admin, token, "history-reader@example.com")
    authorized, resume = Event(), Event()

    def pause_history(
        request: Request,
        session: Annotated[LoginSession, Depends(current_session)],
        db: Annotated[Session, Depends(database)],
    ):
        account = office_member(authenticated_member(request, session, db))
        if request.url.path == "/api/office/runs/history":
            authorized.set()
            assert resume.wait(timeout=10)
        return account

    admin.app.dependency_overrides[office_member] = pause_history
    try:
        with (
            TestClient(admin.app, base_url="https://testserver") as member,
            ThreadPoolExecutor(max_workers=1) as pool,
        ):
            assert sign_in(member, email="history-reader@example.com", password=PASSWORD).is_success
            history = pool.submit(member.get, "/api/office/runs/history")
            try:
                assert authorized.wait(timeout=10)
                assert (
                    mutate(
                        admin, token, f"/api/office/colleagues/{account_id}/delete", CONFIRMATION
                    ).status_code
                    == 204
                )
            finally:
                resume.set()
            assert history.result(timeout=15).status_code == 401
    finally:
        admin.app.dependency_overrides.pop(office_member)
