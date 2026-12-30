"""Calls office/runs/lifecycle.py directly: real PostgreSQL, no HTTP."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from conftest import BOOTSTRAP
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from office.accounts.models import Account, LoginSession, Membership
from office.menus.models import MenuItem
from office.notifications.models import Delivery, Subscription
from office.requests.errors import RequestsClosed
from office.requests.models import RequestLine, SubmittedRequest
from office.runs import lifecycle
from office.runs.errors import (
    RequestLineNotFound,
    RequestsStillOpen,
    RunAlreadyActive,
    RunChanged,
    RunEnded,
    RunnerOrAdministratorRequired,
    RunnerRequired,
    RunNotFound,
    UnavailableQuantityTooHigh,
)
from office.runs.models import Run, RunStatus
from office.runtime import build_engine

NOW = datetime(2026, 11, 23, 9, 0, tzinfo=UTC)
LATER = NOW + timedelta(minutes=5)
DURATION = 15
JUST_BEFORE = timedelta(microseconds=-1)


@pytest.fixture
def db(database_server, office_template):
    """A session on an office with one administrator; what a test changes is never committed."""
    create, drop = database_server
    name, url = create(office_template)
    engine = build_engine(url)
    with Session(engine) as session:
        yield session
    engine.dispose()
    drop(name)


@pytest.fixture
def runner(db):
    return add_colleague(db, "Runner")


@pytest.fixture
def requester(db):
    return add_colleague(db, "Requester")


@pytest.fixture
def administrator(db):
    account = db.scalar(select(Account).where(Account.email == BOOTSTRAP["email"]))
    add_device(db, account)
    return account


def add_colleague(db, name):
    """An office member with a device, so that every push message meant for them is saved."""
    account = Account(
        email=f"{name.lower()}@example.com", display_name=name, password_hash="synthetic"
    )
    db.add(account)
    db.flush()
    db.add(Membership(account_id=account.id))
    add_device(db, account)
    return account


def add_device(db, account):
    token_hash = f"session-{account.id}"
    db.add(
        LoginSession(
            token_hash=token_hash,
            account_id=account.id,
            csrf_hash="synthetic",
            created_at=NOW,
            expires_at=NOW + timedelta(days=30),
        )
    )
    db.flush()
    db.add(
        Subscription(
            session_hash=token_hash,
            endpoint=f"https://push.example.com/{account.id}",
            p256dh="synthetic",
            auth="synthetic",
            created_at=NOW,
        )
    )
    db.flush()


def submit_request(db, run, account, quantity=2):
    """Save a request with one line, and return the line."""
    item = MenuItem(
        shop="bakery", name="Synthetic bread", kind="other", price=Decimal("100.00"), position=0
    )
    saved = SubmittedRequest(run_id=run.id, account_id=account.id)
    db.add_all([item, saved])
    db.flush()
    line = RequestLine(
        request_id=saved.id,
        item_id=item.id,
        position=0,
        shop=item.shop,
        name=item.name,
        unit_price=item.price,
        quantity=quantity,
        note="Sliced",
    )
    db.add(line)
    db.flush()
    return line


def run_in(db, runner, status, *, requested_by=None):
    """A run that the module itself brought to this status, with the messages so far removed."""
    run = lifecycle.announce(db, runner, DURATION, NOW)
    if requested_by:
        submit_request(db, run, requested_by)
    if status in (RunStatus.SHOPPING, RunStatus.COLLECTED):
        lifecycle.close_early(db, run.id, runner, run.revision, NOW)
    if status == RunStatus.COLLECTED:
        lifecycle.collect(db, run.id, runner, run.revision, NOW)
    if status == RunStatus.CANCELLED:
        lifecycle.cancel(db, run.id, runner, run.revision, None, NOW)
    assert run.status == status
    clear_pushes(db)
    return run


def clear_pushes(db):
    db.execute(delete(Delivery))


def saved_run(db, run):
    """The run's columns as the database holds them."""
    db.flush()
    db.refresh(run)
    return {column.name: getattr(run, column.name) for column in Run.__table__.columns}


def saved_pushes(db):
    """Each saved push message as (recipient, category, event type, event key), sorted by name."""
    rows = db.execute(
        select(Account.display_name, Delivery.category, Delivery.event_type, Delivery.event_key)
        .select_from(Delivery)
        .join(Subscription, Subscription.id == Delivery.subscription_id)
        .join(LoginSession, LoginSession.token_hash == Subscription.session_hash)
        .join(Account, Account.id == LoginSession.account_id)
        .order_by(Account.display_name)
    )
    return [tuple(row) for row in rows]


def test_announcing_starts_at_revision_one_and_tells_everyone_except_the_runner(
    db, runner, requester, administrator
):
    run = lifecycle.announce(db, runner, DURATION, NOW)

    saved = saved_run(db, run)
    assert saved.pop("title").startswith("Monday morning — ")
    assert saved == {
        "id": run.id,
        "runner_id": runner.id,
        "status": "accepting",
        "created_at": NOW,
        "closes_at": NOW + timedelta(minutes=15),
        "duration_minutes": 15,
        "reminders_enabled": True,
        "request_cards": True,
        "revision": 1,
        "cancelled_reason": None,
        "ended_at": None,
    }
    assert saved_pushes(db) == [
        ("Requester", "new_runs", None, "initial"),
        ("Test colleague", "new_runs", None, "initial"),
    ]


def test_a_short_run_starts_without_closing_reminders(db, runner):
    assert lifecycle.announce(db, runner, 2, NOW).reminders_enabled is False


def test_announcing_waits_for_the_active_run_to_end(db, runner, requester):
    first = lifecycle.announce(db, runner, DURATION, NOW)
    with pytest.raises(RunAlreadyActive):
        lifecycle.announce(db, requester, DURATION, NOW)

    second = lifecycle.announce(db, requester, DURATION, first.closes_at)
    assert saved_run(db, first)["status"] == "cancelled"
    assert saved_run(db, second)["status"] == "accepting"


def change_deadline(db, run, actor, revision, now):
    return lifecycle.change_deadline(db, run.id, actor, revision, 30, now)


def close_early(db, run, actor, revision, now):
    return lifecycle.close_early(db, run.id, actor, revision, now)


def record_unavailable(db, run, actor, revision, now):
    line = db.scalar(
        select(RequestLine).join(SubmittedRequest).where(SubmittedRequest.run_id == run.id)
    )
    return lifecycle.record_unavailable(
        db, run.id, line.request_id, line.id, actor, revision, 1, now
    )


def collect(db, run, actor, revision, now):
    return lifecycle.collect(db, run.id, actor, revision, now)


def cancel(db, run, actor, revision, now):
    return lifecycle.cancel(db, run.id, actor, revision, "Rain", now)


RUNNER_ACTIONS = [change_deadline, close_early, record_unavailable, collect]
ACTIONS = [*RUNNER_ACTIONS, cancel]


def assert_rejected(db, action, run, actor, revision, error, now=NOW):
    before = saved_run(db, run)
    with pytest.raises(error):
        action(db, run, actor, revision, now)
    assert saved_run(db, run) == before
    assert saved_pushes(db) == []


# Each row is a box of the table in docs/reference/backend/runs.md where the action works.
@pytest.mark.parametrize(
    ("action", "status", "changes", "update"),
    [
        (
            change_deadline,
            RunStatus.ACCEPTING,
            {"closes_at": LATER + timedelta(minutes=30), "duration_minutes": 30},
            "deadline",
        ),
        (close_early, RunStatus.ACCEPTING, {"status": "shopping", "closes_at": LATER}, "closed"),
        (record_unavailable, RunStatus.SHOPPING, {}, None),
        (collect, RunStatus.SHOPPING, {"status": "collected", "ended_at": LATER}, "collected"),
        *(
            (
                cancel,
                status,
                {"status": "cancelled", "ended_at": LATER, "cancelled_reason": "Rain"},
                "cancelled",
            )
            for status in (RunStatus.ACCEPTING, RunStatus.SHOPPING)
        ),
    ],
)
def test_an_action_that_works_raises_the_revision_once_and_tells_the_requesters(
    db, runner, requester, administrator, action, status, changes, update
):
    run = run_in(db, runner, status, requested_by=requester)
    before = saved_run(db, run)

    assert action(db, run, runner, run.revision, LATER) is run

    revision = before["revision"] + 1
    assert saved_run(db, run) == before | changes | {"revision": revision}
    # The message holds the new revision; the administrator made no request and hears nothing.
    expected = [("Requester", "joined_updates", update, str(revision))] if update else []
    assert saved_pushes(db) == expected


@pytest.mark.parametrize(
    ("action", "status", "error"),
    [
        (change_deadline, RunStatus.SHOPPING, RequestsClosed),
        (close_early, RunStatus.SHOPPING, RequestsClosed),
        (record_unavailable, RunStatus.ACCEPTING, RequestsStillOpen),
        (collect, RunStatus.ACCEPTING, RequestsStillOpen),
        *(
            (action, status, RunEnded)
            for action in ACTIONS
            for status in (RunStatus.COLLECTED, RunStatus.CANCELLED)
        ),
    ],
)
def test_an_action_in_the_wrong_status_changes_nothing(
    db, runner, requester, action, status, error
):
    run = run_in(db, runner, status, requested_by=requester)
    assert_rejected(db, action, run, runner, run.revision, error)


def test_closing_early_without_requests_cancels_the_run_and_tells_nobody(
    db, runner, requester, administrator
):
    run = run_in(db, runner, RunStatus.ACCEPTING)
    before = saved_run(db, run)

    lifecycle.close_early(db, run.id, runner, run.revision, LATER)

    assert saved_run(db, run) == before | {
        "status": "cancelled",
        "closes_at": LATER,
        "ended_at": LATER,
        "revision": before["revision"] + 1,
    }
    assert saved_pushes(db) == []


@pytest.mark.parametrize("action", RUNNER_ACTIONS)
def test_only_the_runner_may_do_more_than_cancel(db, runner, requester, administrator, action):
    works_in = (
        RunStatus.ACCEPTING if action in (change_deadline, close_early) else RunStatus.SHOPPING
    )
    run = run_in(db, runner, works_in, requested_by=requester)
    for actor in (requester, administrator):
        assert_rejected(db, action, run, actor, run.revision, RunnerRequired)


def test_a_colleague_cannot_cancel_someone_elses_run(db, runner, requester):
    run = run_in(db, runner, RunStatus.ACCEPTING, requested_by=requester)
    assert_rejected(db, cancel, run, requester, run.revision, RunnerOrAdministratorRequired)


def test_an_administrator_cancels_someone_elses_run_and_the_runner_hears_of_it(
    db, runner, requester, administrator
):
    run = run_in(db, runner, RunStatus.ACCEPTING, requested_by=requester)
    submit_request(db, run, administrator)
    before = saved_run(db, run)

    cancel(db, run, administrator, run.revision, LATER)

    revision = before["revision"] + 1
    assert saved_run(db, run) == before | {
        "status": "cancelled",
        "ended_at": LATER,
        "cancelled_reason": "Rain",
        "revision": revision,
    }
    # The administrator also made a request, but never hears of their own action.
    assert saved_pushes(db) == [
        ("Requester", "joined_updates", "cancelled", str(revision)),
        ("Runner", "joined_updates", "cancelled", str(revision)),
    ]


@pytest.mark.parametrize("action", ACTIONS)
def test_the_first_failing_check_decides_the_error(db, runner, requester, action):
    # Accepting requests is the wrong status for two actions, and shopping for two others.
    wrong_status = (
        RunStatus.SHOPPING if action in (change_deadline, close_early) else RunStatus.ACCEPTING
    )
    run = run_in(db, runner, wrong_status, requested_by=requester)
    outdated = run.revision - 1
    wrong_actor = RunnerOrAdministratorRequired if action is cancel else RunnerRequired
    assert_rejected(db, action, run, runner, outdated, RunChanged)
    assert_rejected(db, action, run, requester, outdated, wrong_actor)

    lifecycle.cancel(db, run.id, runner, run.revision, None, NOW)
    clear_pushes(db)
    assert_rejected(db, action, run, runner, outdated, RunEnded)
    assert_rejected(db, action, run, requester, outdated, wrong_actor)


def test_an_action_on_an_unknown_run_is_rejected(db, runner):
    unknown = uuid4()
    for action in (
        lambda: lifecycle.change_deadline(db, unknown, runner, 1, 30, NOW),
        lambda: lifecycle.close_early(db, unknown, runner, 1, NOW),
        lambda: lifecycle.record_unavailable(db, unknown, unknown, unknown, runner, 1, 1, NOW),
        lambda: lifecycle.collect(db, unknown, runner, 1, NOW),
        lambda: lifecycle.cancel(db, unknown, runner, 1, None, NOW),
    ):
        with pytest.raises(RunNotFound):
            action()


def test_the_unavailable_quantity_is_saved_up_to_the_requested_quantity(db, runner, requester):
    run = lifecycle.announce(db, runner, DURATION, NOW)
    line = submit_request(db, run, requester, quantity=2)
    lifecycle.close_early(db, run.id, runner, run.revision, NOW)

    def record(quantity, request_id=line.request_id, line_id=line.id):
        lifecycle.record_unavailable(
            db, run.id, request_id, line_id, runner, run.revision, quantity, NOW
        )
        db.flush()
        db.refresh(line)
        return line.unavailable_quantity

    assert record(2) == 2
    assert record(0) == 0
    revision = run.revision
    with pytest.raises(UnavailableQuantityTooHigh):
        record(3)
    with pytest.raises(RequestLineNotFound):
        record(1, line_id=uuid4())
    with pytest.raises(RequestLineNotFound):
        record(1, request_id=uuid4())
    assert (line.unavailable_quantity, saved_run(db, run)["revision"]) == (0, revision)


def test_changing_the_deadline_moves_only_the_reminders_that_still_wait(
    db, runner, requester, administrator
):
    run = lifecycle.announce(db, runner, DURATION, NOW)
    announcement = db.scalar(select(Delivery).limit(1))
    devices = select(Subscription).join(LoginSession)

    def reminder(account, completed_at):
        delivery = Delivery(
            run_id=run.id,
            subscription_id=db.scalar(devices.where(LoginSession.account_id == account.id)).id,
            category="closing_reminders",
            due_at=NOW,
            expires_at=run.closes_at,
            attempts=1,
            completed_at=completed_at,
        )
        db.add(delivery)
        return delivery

    waiting, sent = reminder(requester, None), reminder(administrator, NOW)

    def times_after(duration_minutes):
        lifecycle.change_deadline(db, run.id, runner, run.revision, duration_minutes, NOW)
        db.flush()
        return waiting.due_at - NOW, waiting.expires_at - NOW

    assert times_after(30) == (timedelta(minutes=28), timedelta(minutes=30))
    # Less than two minutes remain, so the reminder is due at once.
    assert times_after(1) == (timedelta(0), timedelta(minutes=1))
    assert (sent.due_at, sent.expires_at) == (NOW, NOW + timedelta(minutes=DURATION))
    assert announcement.expires_at == NOW + timedelta(minutes=5)


def test_an_action_sees_an_overdue_run_as_closed(db, runner, requester):
    run = run_in(db, runner, RunStatus.ACCEPTING, requested_by=requester)
    deadline, closed_revision = run.closes_at, run.revision + 1

    with pytest.raises(RequestsClosed):
        change_deadline(db, run, runner, closed_revision, deadline)
    assert saved_run(db, run)["status"] == "shopping"
    # The deadline passing tells nobody.
    assert saved_pushes(db) == []
    collect(db, run, runner, closed_revision, deadline)
    assert saved_run(db, run)["status"] == "collected"


@pytest.mark.parametrize(("requested", "status"), [(True, "shopping"), (False, "cancelled")])
def test_getting_a_run_at_its_deadline_closes_it_first(db, runner, requester, requested, status):
    run = run_in(db, runner, RunStatus.ACCEPTING, requested_by=requester if requested else None)
    deadline, before = run.closes_at, saved_run(db, run)

    assert lifecycle.get_run(db, run.id, deadline + JUST_BEFORE) is run
    assert saved_run(db, run) == before
    assert lifecycle.get_run(db, run.id, deadline) is run
    after = saved_run(db, run)
    assert (after["status"], after["revision"]) == (status, before["revision"] + 1)


def test_getting_an_unknown_run_is_rejected(db):
    with pytest.raises(RunNotFound):
        lifecycle.get_run(db, uuid4(), NOW)


def test_the_active_run_at_its_deadline_is_shopping_when_it_has_requests(db, runner, requester):
    assert lifecycle.active_run(db, NOW) is None
    run = run_in(db, runner, RunStatus.ACCEPTING, requested_by=requester)

    assert lifecycle.active_run(db, run.closes_at + JUST_BEFORE) is run
    assert saved_run(db, run)["status"] == "accepting"
    assert lifecycle.active_run(db, run.closes_at) is run
    assert saved_run(db, run)["status"] == "shopping"


def test_no_run_is_active_once_the_deadline_passes_without_requests(db, runner):
    run = run_in(db, runner, RunStatus.ACCEPTING)

    assert lifecycle.active_run(db, run.closes_at) is None
    assert saved_run(db, run)["status"] == "cancelled"


@pytest.mark.parametrize(("requested", "status"), [(True, "shopping"), (False, "cancelled")])
def test_a_run_stops_being_open_at_its_deadline(db, runner, requester, requested, status):
    run = run_in(db, runner, RunStatus.ACCEPTING, requested_by=requester if requested else None)

    assert lifecycle.require_open_run(db, run.id, run.closes_at + JUST_BEFORE) is run
    with pytest.raises(RequestsClosed):
        lifecycle.require_open_run(db, run.id, run.closes_at)
    assert saved_run(db, run)["status"] == status


@pytest.mark.parametrize("status", [RunStatus.SHOPPING, RunStatus.COLLECTED, RunStatus.CANCELLED])
def test_a_run_past_accepting_requests_is_not_open(db, runner, requester, status):
    run = run_in(db, runner, status, requested_by=requester)
    with pytest.raises(RequestsClosed):
        lifecycle.require_open_run(db, run.id, NOW)


def test_an_unknown_run_is_not_open(db):
    with pytest.raises(RequestsClosed):
        lifecycle.require_open_run(db, uuid4(), NOW)


def saved_lines(db, account):
    """The (quantity, note) of every request line that the colleague has on any run."""
    rows = db.execute(
        select(RequestLine.quantity, RequestLine.note)
        .join(SubmittedRequest)
        .where(SubmittedRequest.account_id == account.id)
        .order_by(RequestLine.quantity)
    )
    return [tuple(row) for row in rows]


@pytest.mark.parametrize("status", [RunStatus.ACCEPTING, RunStatus.SHOPPING])
def test_the_run_is_cancelled_when_its_runner_leaves(db, runner, requester, administrator, status):
    run = run_in(db, runner, status, requested_by=requester)
    before = saved_run(db, run)

    lifecycle.member_left(db, runner.id, runner.id, LATER)

    revision = before["revision"] + 1
    assert saved_run(db, run) == before | {
        "status": "cancelled",
        "ended_at": LATER,
        "cancelled_reason": "The runner's office membership ended.",
        "revision": revision,
    }
    assert saved_lines(db, requester) == [(2, "Sliced")]
    assert saved_pushes(db) == [("Requester", "joined_updates", "cancelled", str(revision))]


def test_an_administrator_who_removes_the_runner_does_not_hear_of_it(
    db, runner, requester, administrator
):
    run = run_in(db, runner, RunStatus.ACCEPTING, requested_by=requester)
    submit_request(db, run, administrator)

    lifecycle.member_left(db, runner.id, administrator.id, LATER)

    revision = str(saved_run(db, run)["revision"])
    assert saved_pushes(db) == [
        ("Requester", "joined_updates", "cancelled", revision),
        ("Runner", "joined_updates", "cancelled", revision),
    ]


@pytest.mark.parametrize(
    ("status", "lines"), [(RunStatus.ACCEPTING, []), (RunStatus.SHOPPING, [(2, "Sliced")])]
)
def test_a_request_is_withdrawn_only_when_its_colleague_leaves_before_requests_close(
    db, runner, requester, administrator, status, lines
):
    run = run_in(db, runner, status, requested_by=requester)
    submit_request(db, run, administrator, quantity=3)
    before = saved_run(db, run)

    lifecycle.member_left(db, requester.id, requester.id, LATER)

    assert saved_run(db, run) == before
    assert saved_lines(db, requester) == lines
    assert saved_lines(db, administrator) == [(3, "Sliced")]
    assert saved_pushes(db) == []


def test_a_request_is_kept_when_its_colleague_leaves_exactly_at_the_deadline(db, runner, requester):
    run = run_in(db, runner, RunStatus.ACCEPTING, requested_by=requester)
    before = saved_run(db, run)

    lifecycle.member_left(db, requester.id, requester.id, run.closes_at)

    assert saved_run(db, run) == before | {
        "status": "shopping",
        "revision": before["revision"] + 1,
    }
    assert saved_lines(db, requester) == [(2, "Sliced")]
    assert saved_pushes(db) == []


def test_the_runner_leaving_exactly_at_the_deadline_cancels_the_run_only_if_it_has_requests(
    db, runner, requester
):
    unused = run_in(db, runner, RunStatus.ACCEPTING)
    before = saved_run(db, unused)
    lifecycle.member_left(db, runner.id, runner.id, unused.closes_at)
    # The deadline ended this run, so it has no reason and nobody hears of it.
    assert saved_run(db, unused) == before | {
        "status": "cancelled",
        "ended_at": before["closes_at"],
        "revision": before["revision"] + 1,
    }
    assert saved_pushes(db) == []

    used = run_in(db, runner, RunStatus.ACCEPTING, requested_by=requester)
    before = saved_run(db, used)
    lifecycle.member_left(db, runner.id, runner.id, used.closes_at)
    # Requests close first and then the run is cancelled, so the revision rises twice.
    revision = before["revision"] + 2
    assert saved_run(db, used) == before | {
        "status": "cancelled",
        "ended_at": before["closes_at"],
        "cancelled_reason": "The runner's office membership ended.",
        "revision": revision,
    }
    assert saved_pushes(db) == [("Requester", "joined_updates", "cancelled", str(revision))]


@pytest.mark.parametrize(
    ("status", "raised_by"),
    [(RunStatus.SHOPPING, 1), (RunStatus.COLLECTED, 0), (RunStatus.CANCELLED, 0)],
)
def test_erasing_a_colleague_clears_their_notes_and_outdates_only_a_shopping_list(
    db, runner, requester, administrator, status, raised_by
):
    run = run_in(db, runner, status, requested_by=requester)
    submit_request(db, run, administrator, quantity=3)
    before = saved_run(db, run)

    lifecycle.member_erased(db, requester.id)

    assert saved_run(db, run) == before | {"revision": before["revision"] + raised_by}
    assert saved_lines(db, requester) == [(2, "")]
    assert saved_lines(db, administrator) == [(3, "Sliced")]
    assert saved_pushes(db) == []


def test_erasing_a_colleague_clears_their_notes_on_every_run(db, runner, requester):
    ended = run_in(db, runner, RunStatus.COLLECTED, requested_by=requester)
    shopping = run_in(db, runner, RunStatus.SHOPPING, requested_by=requester)
    ended_before, shopping_before = saved_run(db, ended), saved_run(db, shopping)

    lifecycle.member_erased(db, requester.id)

    assert saved_lines(db, requester) == [(2, ""), (2, "")]
    assert saved_run(db, ended) == ended_before
    assert saved_run(db, shopping)["revision"] == shopping_before["revision"] + 1


def test_erasing_a_colleague_without_a_request_changes_nothing(db, runner, requester):
    run = run_in(db, runner, RunStatus.SHOPPING, requested_by=requester)
    before = saved_run(db, run)

    lifecycle.member_erased(db, runner.id)

    assert saved_run(db, run) == before
    assert saved_lines(db, requester) == [(2, "Sliced")]
