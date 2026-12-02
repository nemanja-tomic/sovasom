import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from office.runs.models import Run, RunCloseJob
from office.runs.routes import generated_title
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError


def csrf(client):
    return client.cookies.get("__Host-office_csrf")


def sign_in(client, password="synthetic password only", email="colleague@example.com"):
    token = client.get("/api/auth/csrf").json()["csrf_token"]
    return client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
        headers={"Origin": "https://testserver", "X-CSRF-Token": token},
    )


def test_announcement_persists_both_shop_run_and_durable_close_work(office):
    client, now, sessions = office
    assert sign_in(client).status_code == 200
    response = client.post(
        "/api/office/runs",
        json={"duration_minutes": 15},
        headers={"Origin": "https://testserver", "X-CSRF-Token": csrf(client)},
    )
    assert response.status_code == 201
    run = response.json()
    assert run["runner_name"] == "Test colleague"
    assert run["status"] == "accepting"
    assert run["duration_minutes"] == 15
    assert run["closes_at"] == (now[0] + timedelta(minutes=15)).isoformat()
    assert run["title"]
    assert "shop" not in run
    with sessions() as db:
        saved = db.get(Run, run["id"])
        job = db.scalar(select(RunCloseJob).where(RunCloseJob.run_id == saved.id))
        assert saved.title == run["title"]
        assert job.due_at == saved.closes_at
        assert job.completed_at is None


def test_announcement_requires_a_whole_duration_between_one_and_180_minutes(office):
    client, _, _ = office
    assert sign_in(client).status_code == 200
    headers = {"Origin": "https://testserver", "X-CSRF-Token": csrf(client)}
    for duration in [0, 181, 2.5, True]:
        response = client.post(
            "/api/office/runs", json={"duration_minutes": duration}, headers=headers
        )
        assert response.status_code == 422
    with_title = client.post(
        "/api/office/runs",
        json={"duration_minutes": 15, "title": "caller supplied", "shop": "coffee"},
        headers=headers,
    )
    assert with_title.status_code == 422


def test_duplicate_announcement_shows_conflict_and_active_run(office):
    client, now, _ = office
    assert sign_in(client).status_code == 200
    headers = {"Origin": "https://testserver", "X-CSRF-Token": csrf(client)}
    first = client.post("/api/office/runs", json={"duration_minutes": 5}, headers=headers)
    second = client.post("/api/office/runs", json={"duration_minutes": 30}, headers=headers)
    assert first.status_code == 201
    assert second.status_code == 409
    assert client.get("/api/office/runs/active").json()["id"] == first.json()["id"]


def test_simultaneous_announcements_serialize_to_one_active_run(office):
    client, _, _ = office
    assert sign_in(client).status_code == 200
    from fastapi.testclient import TestClient

    contenders = [TestClient(client.app, base_url="https://testserver") for _ in range(2)]
    try:
        for contender in contenders:
            assert sign_in(contender).status_code == 200

        def announce(contender, minutes):
            return contender.post(
                "/api/office/runs",
                json={"duration_minutes": minutes},
                headers={
                    "Origin": "https://testserver",
                    "X-CSRF-Token": csrf(contender),
                },
            )

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(
                pool.map(
                    lambda args: announce(*args),
                    zip(contenders, [5, 30], strict=True),
                )
            )
        assert sorted(response.status_code for response in results) == [201, 409]
        assert client.get("/api/office/runs/active").json()["status"] == "accepting"
    finally:
        for contender in contenders:
            contender.close()


def test_due_run_expires_on_api_even_if_worker_is_behind_and_slot_reopens(office):
    client, now, sessions = office
    assert sign_in(client).status_code == 200
    headers = {"Origin": "https://testserver", "X-CSRF-Token": csrf(client)}
    first = client.post("/api/office/runs", json={"duration_minutes": 1}, headers=headers)
    now[0] += timedelta(minutes=1)
    assert client.get("/api/office/runs/active").json() is None
    with sessions() as db:
        saved = db.get(Run, first.json()["id"])
        job = db.scalar(select(RunCloseJob).where(RunCloseJob.run_id == saved.id))
        assert saved.status == "cancelled"
        assert job.completed_at == now[0]
    second = client.post("/api/office/runs", json={"duration_minutes": 15}, headers=headers)
    assert second.status_code == 201


def test_cancel_requires_runner_and_confirmation_action_keeps_record(office):
    client, now, sessions = office
    assert sign_in(client).status_code == 200
    headers = {"Origin": "https://testserver", "X-CSRF-Token": csrf(client)}
    created = client.post("/api/office/runs", json={"duration_minutes": 15}, headers=headers)
    cancelled = client.post(
        f"/api/office/runs/{created.json()['id']}/cancel",
        json={"revision": created.json()["revision"], "reason": "Plans changed"},
        headers=headers,
    )
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"
    assert cancelled.json()["cancelled_reason"] == "Plans changed"
    assert client.get("/api/office/runs/active").json() is None
    assert (
        client.get("/api/office/runs/history").json()["runs"][0]["id"]
        == created.json()["id"]
    )
    with sessions() as db:
        assert db.get(Run, created.json()["id"]).ended_at == now[0]


def test_any_member_can_announce_and_administrator_can_cancel(office):
    admin, _, _ = office
    assert sign_in(admin).status_code == 200
    admin_headers = {"Origin": "https://testserver", "X-CSRF-Token": csrf(admin)}
    created = admin.post(
        "/api/office/colleagues",
        json={"email": "runner@example.com", "display_name": "Office runner"},
        headers=admin_headers,
    )
    assert created.status_code == 201

    from fastapi.testclient import TestClient

    member = TestClient(admin.app, base_url="https://testserver")
    try:
        temporary_login = sign_in(
            member,
            email="runner@example.com",
            password=created.json()["temporary_password"],
        )
        assert temporary_login.status_code == 200
        member_csrf = temporary_login.json()["csrf_token"]
        setup = member.post(
            "/api/auth/setup-password",
            json={"password": "synthetic runner password"},
            headers={"Origin": "https://testserver", "X-CSRF-Token": member_csrf},
        )
        assert setup.status_code == 204
        assert (
            sign_in(
                member,
                email="runner@example.com",
                password="synthetic runner password",
            ).status_code
            == 200
        )
        member_headers = {"Origin": "https://testserver", "X-CSRF-Token": csrf(member)}
        run = member.post(
            "/api/office/runs",
            json={"duration_minutes": 15},
            headers=member_headers,
        )
        assert run.status_code == 201
        cancelled = admin.post(
            f"/api/office/runs/{run.json()['id']}/cancel",
            json={"revision": run.json()["revision"], "reason": None},
            headers=admin_headers,
        )
        assert cancelled.status_code == 200
        assert cancelled.json()["status"] == "cancelled"
    finally:
        member.close()


def test_worker_reclaims_due_job_after_restart_with_postgres_persisted_state(office):
    client, _, sessions = office
    assert sign_in(client).status_code == 200
    response = client.post(
        "/api/office/runs",
        json={"duration_minutes": 1},
        headers={"Origin": "https://testserver", "X-CSRF-Token": csrf(client)},
    )
    # A fresh worker process recovers the persisted overdue job from PostgreSQL.
    database_url = sessions.kw["bind"].url.render_as_string(hide_password=False)
    worker = subprocess.Popen(
        [sys.executable, "-m", "office.runs.worker"],
        env={**os.environ, "DATABASE_URL": database_url, "PYTHONPATH": "backend"},
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            with sessions() as db:
                saved = db.get(Run, response.json()["id"])
                job = db.scalar(select(RunCloseJob).where(RunCloseJob.run_id == saved.id))
                if saved.status == "cancelled" and job.completed_at is not None:
                    break
            time.sleep(0.1)
        else:
            raise AssertionError("worker did not recover the overdue run job")
    finally:
        worker.terminate()
        worker.wait(timeout=5)


def test_postgres_constraint_blocks_a_second_active_run(office):
    client, now, sessions = office
    assert sign_in(client).status_code == 200
    response = client.post(
        "/api/office/runs",
        json={"duration_minutes": 15},
        headers={"Origin": "https://testserver", "X-CSRF-Token": csrf(client)},
    )
    with sessions() as db:
        original = db.get(Run, response.json()["id"])
        db.add(
            Run(
                runner_id=original.runner_id,
                title="A database-level competing run",
                status="accepting",
                created_at=now[0],
                closes_at=original.closes_at,
                duration_minutes=15,
            )
        )
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
        else:
            raise AssertionError("PostgreSQL allowed two active runs")


def test_title_uses_belgrade_time_period_boundaries():
    from datetime import UTC, datetime

    assert generated_title(datetime(2026, 11, 22, 23, 30, tzinfo=UTC)).startswith(
        "Monday morning — "
    )
    morning_title = generated_title(datetime(2026, 11, 23, 10, 59, tzinfo=UTC))
    assert morning_title.startswith("Monday morning — ")
    assert morning_title.removeprefix("Monday morning — ") in {
        "The Caffeinated Crumb Expedition",
        "Operation: Pastry Sunrise",
        "The Early Bird Biscuit Bureau",
    }
    afternoon_title = generated_title(datetime(2026, 11, 23, 11, 0, tzinfo=UTC))
    assert afternoon_title.startswith("Monday afternoon — ")
    assert afternoon_title.removeprefix("Monday afternoon — ") in {
        "The Biscuit Situation",
        "Operation: Midday Munch",
        "The Espresso Errand Society",
    }
    evening_title = generated_title(datetime(2026, 11, 23, 17, 0, tzinfo=UTC))
    assert evening_title.startswith("Monday evening — ")
    assert evening_title.removeprefix("Monday evening — ") in {
        "The Twilight Tart Patrol",
        "Operation: Moonlit Muffin",
        "The Night Owl Nibble Run",
    }
