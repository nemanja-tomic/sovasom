"""A request saves all of its changes before it answers, or none of them."""

from datetime import timedelta
from uuid import uuid4

import pytest
from conftest import assert_rejected
from sqlalchemy import text
from test_errors import close
from test_requests import prepare, submitted


def reject_new_runs_at_commit(sessions):
    """Let the insert of a run succeed and the commit after it fail."""
    with sessions.begin() as db:
        db.execute(
            text(
                "CREATE FUNCTION reject_commit() RETURNS trigger LANGUAGE plpgsql AS"
                " $$ BEGIN RAISE EXCEPTION 'synthetic commit failure'; END $$"
            )
        )
        db.execute(
            text(
                "CREATE CONSTRAINT TRIGGER reject_commit AFTER INSERT ON runs"
                " DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_commit()"
            )
        )


def test_a_failed_commit_is_not_reported_as_success(office):
    client, _, headers, _, request_path = prepare(office)
    close(client, headers, request_path.removesuffix("/request"))
    history = client.get("/api/office/runs/history").json()
    reject_new_runs_at_commit(client.app.state.sessions)

    response = client.post("/api/office/runs", headers=headers, json={"duration_minutes": 5})

    assert_rejected(response, 500, "server_error", "Could not reach the office. Try again.")
    assert client.get("/api/office/runs/active").json() is None
    assert client.get("/api/office/runs/history").json() == history


def test_an_error_after_a_change_undoes_the_change(office):
    client, _, headers, item, path = prepare(office)
    line = {"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}

    # The request and its first line are added before the second line is rejected.
    response = client.post(
        path, headers=headers, json={"lines": [line, line | {"item_id": str(uuid4())}]}
    )

    assert_rejected(
        response, 409, "item_unavailable", "An item is unavailable. Review the current menus."
    )
    assert client.get(path).json() is None
    assert client.post(path, headers=headers, json={"lines": [line]}).status_code == 201


@pytest.mark.parametrize(
    ("setup", "code", "detail", "status"),
    [
        pytest.param(
            submitted,
            "run_changed",
            "This run changed. Review the latest state and try again.",
            "shopping",
            id="with-a-request",
        ),
        pytest.param(
            prepare,
            "run_ended",
            "This run has already ended. Refresh to see the latest state.",
            "cancelled",
            id="without-requests",
        ),
    ],
)
def test_a_failed_request_on_a_due_run_leaves_the_run_closed(office, setup, code, detail, status):
    client, now, headers, _, request_path, *_ = setup(office)
    path = request_path.removesuffix("/request")
    revision = client.get("/api/office/runs/active").json()["revision"]
    now[0] += timedelta(minutes=1)

    response = client.put(
        f"{path}/deadline", headers=headers, json={"revision": revision, "duration_minutes": 30}
    )

    assert_rejected(response, 409, code, detail)
    assert client.get(path).json()["run"]["status"] == status
