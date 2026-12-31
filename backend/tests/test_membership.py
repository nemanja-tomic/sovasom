from concurrent.futures import ThreadPoolExecutor

import pytest
from conftest import sign_in, wait_for_blocked_request
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from test_colleagues import activate, mutate

PASSWORD = "personal synthetic password"


def test_removal_revokes_both_devices_and_restores_same_account_without_grants(office):
    admin, _, _ = office
    token = sign_in(admin).json()["csrf_token"]
    member_id = activate(admin, token, "new@example.com")
    path = f"/api/office/colleagues/{member_id}"
    assert mutate(admin, token, f"{path}/permissions", {"is_menu_maintainer": True}).is_success

    with (
        TestClient(admin.app, base_url="https://testserver") as member,
        TestClient(admin.app, base_url="https://testserver") as other_device,
    ):
        identity = sign_in(member, email="new@example.com", password=PASSWORD).json()
        assert sign_in(other_device, email="new@example.com", password=PASSWORD).is_success
        assert mutate(member, identity["csrf_token"], f"{path}/remove", {}).status_code == 403
        assert mutate(member, identity["csrf_token"], f"{path}/restore", {}).status_code == 403
        assert mutate(admin, token, f"{path}/permissions", {"is_administrator": True}).is_success
        assert mutate(admin, token, f"{path}/remove", {}).json()["membership_active"] is False
        assert member.get("/api/office/home").status_code == 401
        assert other_device.get("/api/office/runs/history").status_code == 401
        assert sign_in(member, email="new@example.com", password=PASSWORD).status_code == 403
        restored = mutate(admin, token, f"{path}/restore", {}).json()
        assert restored["membership_active"] is True
        assert restored["id"] == member_id
        assert restored["is_menu_maintainer"] is False
        assert restored["is_administrator"] is False
        assert other_device.get("/api/office/home").status_code == 401
        assert sign_in(member, email="new@example.com", password=PASSWORD).is_success


def test_runner_departure_cancels_run_and_preserves_history(office):
    from test_requests import prepare

    admin, _, headers, item, _ = prepare(office)
    _, _, sessions = office
    token = headers["X-CSRF-Token"]
    original = admin.get("/api/office/runs/active").json()
    assert mutate(
        admin,
        token,
        f"/api/office/runs/{original['id']}/cancel",
        {
            "revision": original["revision"],
        },
    ).is_success
    runner_id = activate(admin, token, "runner@example.com")
    with TestClient(
        admin.app, base_url="https://testserver", raise_server_exceptions=False
    ) as runner:
        runner_token = sign_in(runner, email="runner@example.com", password=PASSWORD).json()[
            "csrf_token"
        ]
        run = mutate(runner, runner_token, "/api/office/runs", {"duration_minutes": 15}).json()
        path = f"/api/office/runs/{run['id']}"
        assert (
            mutate(
                admin,
                token,
                f"{path}/request",
                {
                    "lines": [{"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}],
                },
            ).status_code
            == 201
        )
        # Reject the membership write after the run cancellation has been staged.
        with sessions.begin() as db:
            db.execute(text("ALTER TABLE memberships ADD CONSTRAINT test_active CHECK (active)"))
        try:
            failed = mutate(runner, runner_token, "/api/office/membership/leave", {})
            assert failed.status_code == 500
            assert runner.get("/api/office/home").status_code == 200
            still_active = admin.get("/api/office/runs/active").json()
            assert (still_active["id"], still_active["status"]) == (run["id"], "accepting")
        finally:
            with sessions.begin() as db:
                db.execute(text("ALTER TABLE memberships DROP CONSTRAINT test_active"))

        assert mutate(runner, runner_token, "/api/office/membership/leave", {}).status_code == 204
        assert runner.get("/api/office/runs/active").status_code == 401

    assert admin.get("/api/office/runs/active").json() is None
    detail = admin.get(path).json()
    assert detail["run"]["status"] == "cancelled"
    assert detail["run"]["runner_id"] == runner_id
    assert detail["run"]["runner_name"] == "New colleague"
    assert detail["requests"][0]["lines"][0]["quantity"] == 1
    assert mutate(admin, token, "/api/office/runs", {"duration_minutes": 15}).status_code == 201


@pytest.mark.parametrize("at_deadline", [False, True])
def test_departure_uses_authoritative_deadline_and_restoration_keeps_result(office, at_deadline):
    from datetime import timedelta

    from test_requests import prepare

    admin, now, headers, item, path = prepare(office)
    token = headers["X-CSRF-Token"]
    member_id = activate(admin, token, "new@example.com")
    colleague_path = f"/api/office/colleagues/{member_id}"
    with TestClient(admin.app, base_url="https://testserver") as member:
        identity = sign_in(member, email="new@example.com", password=PASSWORD).json()
        submitted = mutate(
            member,
            identity["csrf_token"],
            path,
            {
                "lines": [{"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}],
            },
        )
        assert submitted.status_code == 201
        now[0] += timedelta(minutes=1, microseconds=0 if at_deadline else -1)
        assert mutate(admin, token, f"{colleague_path}/remove", {}).is_success
        assert mutate(admin, token, f"{colleague_path}/restore", {}).is_success
        assert sign_in(member, email="new@example.com", password=PASSWORD).is_success
        assert member.get(path).json() == (submitted.json() if at_deadline else None)
    now[0] += timedelta(microseconds=1)
    run = admin.get("/api/office/runs/active").json()
    if at_deadline:
        assert run["status"] == "shopping"
        assert run["shopping"][0]["contributions"][0]["name"] == "New colleague"
    else:
        assert run is None


def test_a_deadline_that_passes_while_a_removal_waits_for_the_account_is_respected(office):
    from datetime import timedelta

    from test_requests import prepare

    from office.accounts.models import Account

    admin, now, headers, item, path = prepare(office)
    _, _, sessions = office
    token = headers["X-CSRF-Token"]
    member_id = activate(admin, token, "new@example.com")
    line = {"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}
    with TestClient(admin.app, base_url="https://testserver") as member:
        identity = sign_in(member, email="new@example.com", password=PASSWORD).json()
        assert mutate(member, identity["csrf_token"], path, {"lines": [line]}).status_code == 201
    with ThreadPoolExecutor(max_workers=1) as pool:
        with sessions() as db:
            db.scalar(select(Account).where(Account.email == "new@example.com").with_for_update())
            removal = pool.submit(
                mutate, admin, token, f"/api/office/colleagues/{member_id}/remove", {}
            )
            wait_for_blocked_request(sessions)
            now[0] += timedelta(minutes=1)
        assert removal.result(timeout=10).is_success
    run = admin.get("/api/office/runs/active").json()
    assert run["status"] == "shopping"
    assert run["shopping"][0]["contributions"][0]["name"] == "New colleague"


@pytest.mark.parametrize("operation", ["leave", "remove"])
def test_last_administrator_race_with_demotion(office, operation):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    admin, _, _ = office
    first = sign_in(admin).json()
    second_id = activate(admin, first["csrf_token"], "second@example.com")
    first_path = f"/api/office/colleagues/{first['account']['id']}/permissions"
    second_path = f"/api/office/colleagues/{second_id}"
    assert mutate(admin, first["csrf_token"], "/api/office/membership/leave", {}).status_code == 409
    assert mutate(
        admin,
        first["csrf_token"],
        f"{second_path}/permissions",
        {
            "is_administrator": True,
        },
    ).is_success
    barrier = Barrier(2)

    with TestClient(admin.app, base_url="https://testserver") as second:
        second_token = sign_in(second, email="second@example.com", password=PASSWORD).json()[
            "csrf_token"
        ]

        def change(client, token, path, values):
            barrier.wait(timeout=10)
            return mutate(client, token, path, values).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            demote = pool.submit(
                change,
                admin,
                first["csrf_token"],
                first_path,
                {
                    "is_administrator": False,
                },
            )
            leave = pool.submit(
                change,
                second,
                second_token,
                "/api/office/membership/leave" if operation == "leave" else f"{second_path}/remove",
                {},
            )
            demote_status, leave_status = demote.result(timeout=15), leave.result(timeout=15)
        assert (demote_status, leave_status) in {
            (200, 409),
            (409, 204 if operation == "leave" else 200),
        }
        remaining = (admin if demote_status == 409 else second).get("/api/office/colleagues")
        assert remaining.is_success
        assert sum(row["is_administrator"] for row in remaining.json()) == 1


def test_departure_racing_early_close_keeps_only_shopping_request(office):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from test_requests import prepare

    admin, _, headers, item, path = prepare(office)
    token = headers["X-CSRF-Token"]
    activate(admin, token, "new@example.com")
    run_path = path.removesuffix("/request")
    run = admin.get("/api/office/runs/active").json()
    barrier = Barrier(2)

    def change(client, token, path, values):
        barrier.wait(timeout=10)
        return mutate(client, token, path, values)

    with TestClient(admin.app, base_url="https://testserver") as member:
        identity = sign_in(member, email="new@example.com", password=PASSWORD).json()
        assert (
            mutate(
                member,
                identity["csrf_token"],
                path,
                {"lines": [{"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}]},
            ).status_code
            == 201
        )
        with ThreadPoolExecutor(max_workers=2) as pool:
            close = pool.submit(
                change,
                admin,
                token,
                f"{run_path}/close",
                {"revision": run["revision"]},
            )
            leave = pool.submit(
                change,
                member,
                identity["csrf_token"],
                "/api/office/membership/leave",
                {},
            )
            assert leave.result(timeout=15).status_code == 204
            result = close.result(timeout=15)
            assert result.is_success
    detail = admin.get(run_path).json()
    if result.json()["status"] == "shopping":
        assert detail["shopping"][0]["contributions"][0]["name"] == "New colleague"
    else:
        assert detail["run"]["status"] == "cancelled"
        assert detail["requests"] == []
