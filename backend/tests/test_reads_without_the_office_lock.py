"""Reads wait for the office lock only to close a run past its deadline. See docs/adr/0002."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from conftest import headers_for, wait_for_blocked_request
from sqlalchemy import event, update
from test_requests import prepare

from office.accounts.access import take_office_lock
from office.runs.models import Run, RunStatus

ACTIVE = "/api/office/runs/active"


@pytest.fixture
def requested_run(office):
    """The path of a run with one request. It closes in one minute."""
    client, _, headers, item, request_path = prepare(office)
    line = {"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}
    submitted = client.post(request_path, headers=headers, json={"lines": [line]})
    assert submitted.status_code == 201
    return request_path.removesuffix("/request")


def read_active(client, run_path):
    return client.get(ACTIVE).json()


def read_detail(client, run_path):
    return client.get(run_path).json()["run"]


both_reads = pytest.mark.parametrize("read", [read_active, read_detail])


def read_while_locked(office, requested_run, read, change):
    """Start a read of the overdue run, make the change while it waits, and return the answer."""
    client, now, sessions = office
    now[0] += timedelta(minutes=1)
    with ThreadPoolExecutor(max_workers=1) as pool:
        with sessions.begin() as db:
            take_office_lock(db)
            result = pool.submit(read, client, requested_run)
            wait_for_blocked_request(sessions)
            change(db)
        return result.result(timeout=10)


def test_reads_answer_while_a_change_holds_the_office_lock(office, requested_run):
    client, _, sessions = office
    paths = [ACTIVE, requested_run, "/api/office/runs/history", "/api/office/colleagues"]
    with ThreadPoolExecutor(max_workers=1) as pool, sessions() as db:
        take_office_lock(db)
        for path in paths:
            assert pool.submit(client.get, path).result(timeout=10).status_code == 200


@both_reads
def test_a_read_of_an_overdue_run_waits_for_the_lock_and_returns_it_closed(
    office, requested_run, read
):
    before = read(office[0], requested_run)
    assert before["status"] == "accepting"
    run = read_while_locked(office, requested_run, read, lambda db: None)
    assert (run["status"], run["revision"]) == ("shopping", before["revision"] + 1)


@both_reads
def test_a_run_extended_while_a_read_waits_is_not_closed(office, requested_run, read):
    client, now, _ = office
    extended = now[0] + timedelta(minutes=10)

    def extend(db):
        db.execute(update(Run).values(closes_at=extended, revision=Run.revision + 1))

    run = read_while_locked(office, requested_run, read, extend)
    assert (run["status"], run["closes_at"]) == ("accepting", extended.isoformat())
    assert run["revision"] == 2
    assert read(client, requested_run) == run


def test_a_run_cancelled_while_a_read_waits_stays_cancelled(office, requested_run):
    _, now, _ = office
    ended_at = now[0]

    def cancel(db):
        values = {"status": RunStatus.CANCELLED, "ended_at": ended_at, "revision": Run.revision + 1}
        db.execute(update(Run).values(values))

    run = read_while_locked(office, requested_run, read_detail, cancel)
    assert (run["status"], run["revision"]) == ("cancelled", 2)
    assert run["ended_at"] == ended_at.isoformat()


@both_reads
def test_a_run_whose_new_deadline_passes_while_a_read_waits_is_closed(office, requested_run, read):
    _, now, _ = office

    def extend_and_let_time_pass(db):
        db.execute(update(Run).values(closes_at=now[0] + timedelta(minutes=1)))
        now[0] += timedelta(minutes=1)

    run = read_while_locked(office, requested_run, read, extend_and_let_time_pass)
    assert run["status"] == "shopping"


@pytest.mark.parametrize("path", ["active", "detail"])
def test_the_runner_never_sees_an_outdated_list_with_the_current_revision(
    office, requested_run, path
):
    """An action with the revision that the runner saw must be refused if the list has changed.

    A read doesn't take the office lock, so a change can be saved between any two of its queries.
    The test tries every such moment, by saving a change right after the first query, then right
    after the second one, and so on until the read has no more queries.
    """
    client, now, sessions = office
    now[0] += timedelta(minutes=1)
    url = ACTIVE if path == "active" else requested_run

    def read():
        answer = client.get(url).json()
        run = answer if path == "active" else answer["run"]
        return run["revision"], answer["shopping"]

    def save_change(revision, shopping):
        contribution = shopping[0]["contributions"][0]
        saved = client.put(
            f"{requested_run}/requests/{contribution['request_id']}"
            f"/lines/{contribution['lines'][0]['id']}/unavailable",
            headers=headers_for(client),
            json={"revision": revision, "quantity": 1 - shopping[0]["unavailable_quantity"]},
        )
        assert saved.status_code == 200

    def read_with_change_after(query, before):
        """Return what the read answers, and whether it had this many queries."""
        queries, changed = 0, False

        def count(*args):
            nonlocal queries, changed
            queries += 1
            # The change runs queries too. They must not start another change.
            if queries == query and not changed:
                changed = True
                save_change(*before)

        engine = sessions.kw["bind"]
        event.listen(engine, "after_cursor_execute", count)
        try:
            return read(), changed
        finally:
            event.remove(engine, "after_cursor_execute", count)

    query, changed = 0, True
    while changed:
        query += 1
        before = read()
        seen, changed = read_with_change_after(query, before)
        current = read()
        assert (current != before) == changed
        assert seen[0] < current[0] or seen == current, f"changed after query {query}"
    assert query > 1
