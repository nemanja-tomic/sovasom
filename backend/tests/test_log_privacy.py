"""Failure paths log no personal data, credentials, push endpoints or notification payloads."""

from datetime import timedelta

from conftest import BOOTSTRAP, sign_in
from sqlalchemy import text
from test_push import post, subscribed_office, unreachable

from office.accounts.cookies import SESSION_COOKIE


def test_failure_paths_log_no_personal_data(office, json_logs):
    from office.notifications.delivery import deliver_pending
    from office.runs.lifecycle import close_due_runs
    from office.worker_loop import guarded

    runner, recipient, now, sessions = subscribed_office(office)
    with sessions() as db:
        endpoint = db.scalar(text("SELECT endpoint FROM push_subscriptions"))
    session_token = runner.cookies.get(SESSION_COOKIE)
    run = post(runner, "/api/office/runs", {"duration_minutes": 15}).json()

    assert sign_in(recipient, "wrong synthetic password").status_code == 401

    deliver_pending(sessions, now[0], unreachable)
    now[0] += timedelta(minutes=2)
    deliver_pending(sessions, now[0], lambda *args: 429)
    with sessions.begin() as db:
        db.execute(text("ALTER TABLE runs ADD CONSTRAINT test_reject CHECK (false) NOT VALID"))
    failed = post(runner, f"/api/office/runs/{run['id']}/cancel", {"revision": run["revision"]})

    def close_runs(at):
        with sessions.begin() as db:
            close_due_runs(db, at)

    closed = guarded("close due runs", close_runs, now[0] + timedelta(minutes=16))

    assert failed.status_code == 500
    assert not closed
    (step,) = json_logs.events("worker step failed")
    assert step["constraint"] == "test_reject"
    assert len(json_logs.events("push failed")) == 2
    (error,) = json_logs.events("unhandled exception")
    assert error["sqlstate"] == "23514"
    assert error["constraint"] == "test_reject"
    assert error["table"] == "runs"
    assert "sqlalchemy.exc.IntegrityError" in error["exception"]
    logged = json_logs.text()
    for private in [
        BOOTSTRAP["email"],
        BOOTSTRAP["display_name"],
        BOOTSTRAP["password"],
        "recipient@example.com",
        "Recipient",
        "synthetic recipient password",
        "wrong synthetic password",
        session_token,
        endpoint,
        run["title"],
    ]:
        assert private
        assert private not in logged
