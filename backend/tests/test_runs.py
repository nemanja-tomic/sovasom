import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from conftest import PUBLIC_ORIGIN
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from test_requests import prepare

from office.runs.lifecycle import close_due_runs
from office.runs.models import Run
from office.runs.titles import generated_title


def csrf(client):
    return client.cookies.get("__Host-office_csrf")


def sign_in(client, password="synthetic password only", email="colleague@example.com"):
    token = client.get("/api/auth/csrf").json()["csrf_token"]
    return client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
        headers={"Origin": "https://testserver", "X-CSRF-Token": token},
    )


def test_announcement_persists_both_shop_run_and_its_closing_deadline(office):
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
        assert saved.title == run["title"]
        assert saved.status == "accepting"
        assert saved.closes_at == now[0] + timedelta(minutes=15)
        assert saved.ended_at is None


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
    client, _now, _ = office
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
        assert saved.status == "cancelled"
        assert saved.ended_at == now[0]
    second = client.post("/api/office/runs", json={"duration_minutes": 15}, headers=headers)
    assert second.status_code == 201


def close_by_reading(client, sessions, at):
    assert client.get("/api/office/runs/active").json() is None


def close_as_the_worker_does(client, sessions, at):
    with sessions.begin() as db:
        close_due_runs(db, at)


@pytest.mark.parametrize("close_overdue", [close_by_reading, close_as_the_worker_does])
def test_unused_overdue_run_ends_at_its_deadline_however_late_it_is_closed(office, close_overdue):
    client, now, sessions = office
    assert sign_in(client).status_code == 200
    headers = {"Origin": "https://testserver", "X-CSRF-Token": csrf(client)}
    now[0] = datetime(2026, 11, 23, 10, 0, tzinfo=UTC)
    run = client.post("/api/office/runs", json={"duration_minutes": 15}, headers=headers).json()

    now[0] = datetime(2026, 11, 23, 13, 0, tzinfo=UTC)
    close_overdue(client, sessions, now[0])

    (ended,) = client.get("/api/office/runs/history").json()["runs"]
    assert ended["id"] == run["id"]
    assert ended["status"] == "cancelled"
    assert ended["revision"] == run["revision"] + 1
    assert datetime.fromisoformat(ended["ended_at"]) == datetime(2026, 11, 23, 10, 15, tzinfo=UTC)


def test_ending_a_run_by_an_action_uses_the_time_of_the_action(office):
    client, now, headers, item, _ = prepare(office)
    lines = {"lines": [{"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}]}

    def act(run, action):
        now[0] += timedelta(seconds=30)
        response = client.post(
            f"/api/office/runs/{run['id']}/{action}",
            headers=headers,
            json={"revision": run["revision"]},
        )
        assert response.status_code == 200
        return response.json()

    def announce():
        return client.post(
            "/api/office/runs", headers=headers, json={"duration_minutes": 15}
        ).json()

    closed_early = act(client.get("/api/office/runs/active").json(), "close")
    assert closed_early["status"] == "cancelled"
    assert closed_early["ended_at"] == closed_early["closes_at"] == now[0].isoformat()

    cancelled = act(announce(), "cancel")
    assert cancelled["ended_at"] == now[0].isoformat()

    requested = announce()
    request_path = f"/api/office/runs/{requested['id']}/request"
    assert client.post(request_path, headers=headers, json=lines).status_code == 201
    shopping = act(requested, "close")
    assert shopping["ended_at"] is None
    collected = act(shopping, "collect")
    assert collected["ended_at"] == now[0].isoformat()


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
    assert client.get("/api/office/runs/history").json()["runs"][0]["id"] == created.json()["id"]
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


def test_worker_closes_an_overdue_run_after_a_restart(office):
    client, _, sessions = office
    assert sign_in(client).status_code == 200
    response = client.post(
        "/api/office/runs",
        json={"duration_minutes": 1},
        headers={"Origin": "https://testserver", "X-CSRF-Token": csrf(client)},
    )
    # A fresh worker process finds the overdue run from its saved deadline alone.
    database_url = sessions.kw["bind"].url.render_as_string(hide_password=False)
    worker = subprocess.Popen(
        [Path(sys.executable).with_name("office-worker")],
        env={**os.environ, "DATABASE_URL": database_url, "PUBLIC_ORIGIN": PUBLIC_ORIGIN},
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            with sessions() as db:
                saved = db.get(Run, response.json()["id"])
                if saved.status == "cancelled":
                    assert saved.ended_at == saved.closes_at
                    break
            time.sleep(0.1)
        else:
            raise AssertionError("worker did not close the overdue run")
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


def test_rollout_keeps_existing_runs_on_legacy_rules_and_the_next_run_uses_cards(database_server):
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import create_engine, text
    from sqlalchemy.orm import Session

    create, drop = database_server
    name, url = create()
    migrations = Config("alembic.ini")
    migrations.attributes["database_url"] = url
    try:
        command.upgrade(migrations, "0013")
        engine = create_engine(url)
        with engine.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO runs (id, title, status, created_at, closes_at,"
                    " duration_minutes) VALUES"
                    " ('00000000-0000-4000-8000-000000000001', 'In progress', 'accepting',"
                    " '2026-11-23T08:50:00+00', '2026-11-23T09:20:00+00', 30),"
                    " ('00000000-0000-4000-8000-000000000002', 'Past', 'collected',"
                    " '2026-11-20T08:50:00+00', '2026-11-20T09:20:00+00', 30)"
                )
            )
        command.upgrade(migrations, "head")
        with Session(engine) as db:
            flags = dict(db.execute(text("SELECT title, request_cards FROM runs")).all())
            assert flags == {"In progress": False, "Past": False}
            db.execute(text("UPDATE runs SET status = 'collected' WHERE title = 'In progress'"))
            db.add(
                Run(
                    title="Next announced run",
                    created_at=datetime(2026, 11, 23, 10, 0, tzinfo=UTC),
                    closes_at=datetime(2026, 11, 23, 10, 30, tzinfo=UTC),
                    duration_minutes=30,
                    request_cards=True,
                )
            )
            db.commit()
            assert db.scalar(select(Run.request_cards).where(Run.title == "Next announced run"))
            assert db.scalar(select(Run.request_cards).where(Run.title == "In progress")) is False
        engine.dispose()
    finally:
        drop(name)


def test_new_runs_use_request_cards_and_the_flag_survives_reads(office):
    client, now, sessions = office
    assert sign_in(client).status_code == 200
    headers = {"Origin": "https://testserver", "X-CSRF-Token": csrf(client)}
    run = client.post("/api/office/runs", headers=headers, json={"duration_minutes": 15}).json()
    assert run["request_cards"] is True
    now[0] += timedelta(minutes=1)
    current = client.get("/api/office/runs/active").json()
    assert current["request_cards"] is True
    with sessions() as db:
        assert db.get(Run, run["id"]).request_cards is True
