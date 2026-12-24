from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from uuid import UUID

import pytest
from conftest import sign_in
from fastapi.testclient import TestClient
from test_requests import prepare

from office.accounts.models import Membership


def test_deadline_moves_from_now_and_stale_updates_do_not_reopen_requests(office):
    client, now, headers, item, request_path = prepare(office)
    path = request_path.removesuffix("/request")
    original = client.get("/api/office/runs/active").json()
    now[0] += timedelta(seconds=30)
    extended = client.put(
        f"{path}/deadline",
        headers=headers,
        json={"revision": original["revision"], "duration_minutes": 30},
    )
    assert extended.status_code == 200
    assert extended.json()["closes_at"] == (now[0] + timedelta(minutes=30)).isoformat()

    now[0] += timedelta(seconds=30)
    assert client.get("/api/office/runs/active").json() == extended.json() | {"shopping": []}
    stale = client.put(
        f"{path}/deadline",
        headers=headers,
        json={"revision": original["revision"], "duration_minutes": 1},
    )
    assert stale.status_code == 409

    shortened = client.put(
        f"{path}/deadline",
        headers=headers,
        json={"revision": extended.json()["revision"], "duration_minutes": 1},
    )
    assert shortened.status_code == 200
    assert shortened.json()["closes_at"] == (now[0] + timedelta(minutes=1)).isoformat()
    assert (
        client.post(
            request_path,
            headers=headers,
            json={"lines": [{"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}]},
        ).status_code
        == 201
    )

    now[0] += timedelta(minutes=1)
    expired = client.put(
        f"{path}/deadline",
        headers=headers,
        json={"revision": shortened.json()["revision"], "duration_minutes": 30},
    )
    assert expired.status_code == 409
    assert client.get("/api/office/runs/active").json()["status"] == "shopping"


def headers_for(client):
    return {
        "Origin": "https://testserver",
        "X-CSRF-Token": client.cookies.get("__Host-office_csrf"),
    }


@pytest.fixture
def colleague(office):
    admin, _, _ = office
    with TestClient(admin.app, base_url="https://testserver") as member:
        assert sign_in(admin).status_code == 200
        created = admin.post(
            "/api/office/colleagues",
            headers=headers_for(admin),
            json={"email": "member@example.com", "display_name": "Sample member"},
        )
        assert created.status_code == 201
        assert (
            sign_in(member, created.json()["temporary_password"], "member@example.com").status_code
            == 200
        )
        assert (
            member.post(
                "/api/auth/setup-password",
                headers=headers_for(member),
                json={"password": "synthetic member password"},
            ).status_code
            == 204
        )
        assert sign_in(member, "synthetic member password", "member@example.com").status_code == 200
        yield member


def test_runner_shopping_groups_and_terminal_details_preserve_requests(office, colleague):
    client, _, headers, coffee, request_path = prepare(office)
    path = request_path.removesuffix("/request")
    revision = client.get("/api/office/runs/active").json()["revision"]
    bakery = client.post(
        "/api/office/menus/bakery/items",
        headers=headers,
        json={"name": "Espresso", "kind": "other", "price": "150.00"},
    ).json()
    line = {"item_id": coffee["id"], "quantity": 2, "coffee_choice": "blend", "note": "Extra hot"}
    assert (
        client.post(
            request_path,
            headers=headers,
            json={
                "lines": [
                    line,
                    line | {"quantity": 1},
                    line | {"note": "No sugar"},
                    line | {"coffee_choice": "specialty"},
                    {"item_id": bakery["id"], "quantity": 1},
                ]
            },
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/office/menus/coffee/items/{coffee['id']}",
            headers=headers,
            json={
                "name": "House espresso",
                "kind": "coffee",
                "blend_price": "120.00",
                "specialty_price": "180.00",
            },
        ).status_code
        == 200
    )
    assert (
        colleague.post(
            request_path, headers=headers_for(colleague), json={"lines": [line]}
        ).status_code
        == 201
    )

    assert (
        client.post(f"{path}/collect", headers=headers, json={"revision": revision}).status_code
        == 409
    )
    for method, action, values in [
        ("PUT", "deadline", {"duration_minutes": 10}),
        ("POST", "close", {}),
        ("POST", "cancel", {}),
        ("POST", "collect", {}),
    ]:
        assert (
            colleague.request(
                method,
                f"{path}/{action}",
                headers=headers_for(colleague),
                json={"revision": revision} | values,
            ).status_code
            == 403
        )

    closed = client.post(f"{path}/close", headers=headers, json={"revision": revision})
    assert closed.status_code == 200
    assert closed.json()["status"] == "shopping"
    shopping = client.get(path).json()["shopping"]
    assert {
        (line["shop"], line["name"], line["coffee_choice"], line["note"]): line["quantity"]
        for line in shopping
    } == {
        ("coffee", "House espresso", "blend", "Extra hot"): 5,
        ("coffee", "Espresso", "blend", "No sugar"): 2,
        ("coffee", "Espresso", "specialty", "Extra hot"): 2,
        ("bakery", "Espresso", None, ""): 1,
    }
    match = next(line for line in shopping if line["quantity"] == 5)
    assert {row["name"]: row["quantity"] for row in match["contributions"]} == {
        "Test colleague": 3,
        "Sample member": 2,
    }
    assert {row["name"]: row["submitted_names"] for row in match["contributions"]} == {
        "Test colleague": {"Espresso": 3},
        "Sample member": {"House espresso": 2},
    }
    assert colleague.get(path).json()["shopping"] is None
    collected = client.post(
        f"{path}/collect", headers=headers, json={"revision": closed.json()["revision"]}
    )
    assert collected.status_code == 200
    assert collected.json()["status"] == "collected"
    assert (
        client.post("/api/office/runs", headers=headers, json={"duration_minutes": 15}).status_code
        == 201
    )
    detail = colleague.get(path).json()
    assert detail["run"]["status"] == "collected"
    assert detail["run"]["ended_at"]
    assert [(row["name"], len(row["lines"])) for row in detail["requests"]] == [
        ("Sample member", 1),
    ]
    assert detail["requests"][0]["lines"][0]["unit_price"] == "120.00"
    assert detail["requests"][0]["lines"][0]["name"] == "House espresso"
    assert (
        client.post(
            f"{path}/cancel", headers=headers, json={"revision": closed.json()["revision"]}
        ).status_code
        == 409
    )


def test_runner_records_bounded_unavailable_quantities_and_history_preserves_outcomes(
    office, colleague
):
    client, _, headers, item, request_path = prepare(office)
    run_path = request_path.removesuffix("/request")
    original = {"item_id": item["id"], "quantity": 3, "coffee_choice": "blend"}
    runner_request = client.post(request_path, headers=headers, json={"lines": [original]}).json()
    member_request = colleague.post(
        request_path, headers=headers_for(colleague), json={"lines": [original]}
    ).json()
    assert (
        client.post(
            f"/api/office/menus/coffee/items/{item['id']}",
            headers=headers,
            json={
                "name": "Renamed espresso",
                "kind": "coffee",
                "blend_price": "125.00",
                "specialty_price": "185.00",
            },
        ).status_code
        == 200
    )
    runner_line = runner_request["lines"][0]
    member_line = member_request["lines"][0]
    active = client.get("/api/office/runs/active").json()
    outcome_path = (
        f"{run_path}/requests/{member_request['id']}/lines/{member_line['id']}/unavailable"
    )

    assert (
        client.put(
            f"{run_path}/requests/{runner_request['id']}/lines/{runner_line['id']}/unavailable",
            headers=headers,
            json={"revision": active["revision"], "quantity": 1},
        ).status_code
        == 409
    )
    shopping = client.post(
        f"{run_path}/close", headers=headers, json={"revision": active["revision"]}
    ).json()
    assert shopping["status"] == "shopping"

    assert (
        colleague.put(
            outcome_path,
            headers=headers_for(colleague),
            json={"revision": shopping["revision"], "quantity": 1},
        ).status_code
        == 403
    )
    for quantity in (-1, 4):
        invalid = client.put(
            outcome_path,
            headers=headers,
            json={"revision": shopping["revision"], "quantity": quantity},
        )
        assert invalid.status_code == 422
    assert client.get("/api/office/runs/active").json()["revision"] == shopping["revision"]

    member_unavailable = client.put(
        outcome_path,
        headers=headers,
        json={"revision": shopping["revision"], "quantity": 3},
    )
    assert member_unavailable.status_code == 200
    runner_unavailable = client.put(
        f"{run_path}/requests/{runner_request['id']}/lines/{runner_line['id']}/unavailable",
        headers=headers,
        json={"revision": member_unavailable.json()["revision"], "quantity": 2},
    )
    assert runner_unavailable.status_code == 200
    group = runner_unavailable.json()["shopping"][0]
    assert (group["quantity"], group["unavailable_quantity"], group["collect_quantity"]) == (
        6,
        5,
        1,
    )
    assert sorted(
        (row["quantity"], row["unavailable_quantity"], row["collect_quantity"])
        for row in group["contributions"]
    ) == [(3, 2, 1), (3, 3, 0)]

    member_summary = colleague.get(request_path).json()
    assert (
        member_summary["lines"][0]["quantity"],
        member_summary["lines"][0]["unavailable_quantity"],
        member_summary["lines"][0]["name"],
        member_summary["lines"][0]["unit_price"],
    ) == (3, 3, "Espresso", "120.00")
    assert client.get("/api/office/runs/active").json()["shopping"][0]["unavailable_quantity"] == 5

    collected = client.post(
        f"{run_path}/collect",
        headers=headers,
        json={"revision": runner_unavailable.json()["revision"]},
    )
    assert collected.status_code == 200
    history = colleague.get("/api/office/runs/history")
    assert history.status_code == 403
    assert client.get("/api/office/runs/history").json()["runs"][0]["id"] == collected.json()["id"]
    own = colleague.get(run_path).json()
    assert own["shopping"] is None
    assert len(own["requests"]) == 1
    detail = client.get(run_path).json()
    assert detail["shopping"][0]["collect_quantity"] == 1
    assert detail["shopping"][0]["unavailable_quantity"] == 5
    assert sorted(
        (line["quantity"], line["unavailable_quantity"])
        for request in detail["requests"]
        for line in request["lines"]
    ) == [(3, 2), (3, 3)]
    assert {
        (line["name"], line["unit_price"])
        for request in detail["requests"]
        for line in request["lines"]
    } == {("Espresso", "120.00")}


def test_run_history_loads_ten_summaries_then_retained_cancelled_runs(office):
    client, _, sessions = office
    assert sign_in(client).status_code == 200
    created = []
    for index in range(12):
        run = client.post(
            "/api/office/runs", headers=headers_for(client), json={"duration_minutes": 15}
        ).json()
        ended = client.post(
            f"/api/office/runs/{run['id']}/cancel",
            headers=headers_for(client),
            json={"revision": run["revision"], "reason": f"Synthetic reason {index}"},
        )
        assert ended.status_code == 200
        created.append(ended.json())

    first = client.get("/api/office/runs/history").json()
    assert len(first["runs"]) == 10
    assert first["next_cursor"] is not None
    older = client.get("/api/office/runs/history", params=first["next_cursor"]).json()
    assert len(older["runs"]) == 2
    assert older["next_cursor"] is None
    assert not ({run["id"] for run in first["runs"]} & {run["id"] for run in older["runs"]})
    assert {run["id"] for run in first["runs"] + older["runs"]} == {run["id"] for run in created}
    detail = client.get(f"/api/office/runs/{created[0]['id']}").json()
    assert detail["run"]["cancelled_reason"] == "Synthetic reason 0"
    assert detail["requests"] == []

    anonymous = TestClient(client.app, base_url="https://testserver")
    try:
        assert anonymous.get("/api/office/runs/history").status_code == 401
    finally:
        anonymous.close()

    account_id = client.get("/api/auth/session").json()["account"]["id"]
    with sessions.begin() as db:
        db.get(Membership, UUID(account_id)).active = False
    assert client.get("/api/office/runs/history").status_code == 403
    assert client.get(f"/api/office/runs/{created[0]['id']}").status_code == 403


def race(first, second):
    barrier = Barrier(2)

    def start(action):
        barrier.wait(timeout=5)
        return action()

    with ThreadPoolExecutor(max_workers=2) as executor:
        return tuple(executor.map(start, (first, second)))


@pytest.mark.parametrize("action", ["close", "cancel", "collect"])
def test_request_submission_racing_run_action(office, colleague, action):
    client, _, headers, item, request_path = prepare(office)
    path = request_path.removesuffix("/request")
    run = client.get("/api/office/runs/active").json()
    lines = {"lines": [{"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}]}
    if action == "collect":
        assert client.post(request_path, headers=headers, json=lines).status_code == 201
        run = client.post(
            f"{path}/close", headers=headers, json={"revision": run["revision"]}
        ).json()

    submitted, transitioned = race(
        lambda: colleague.post(request_path, headers=headers_for(colleague), json=lines),
        lambda: client.post(
            f"{path}/{action}", headers=headers, json={"revision": run["revision"]}
        ),
    )
    assert transitioned.status_code == 200
    assert submitted.status_code in ({409} if action == "collect" else {201, 409})
    status = transitioned.json()["status"]
    if action == "close":
        assert status == ("shopping" if submitted.status_code == 201 else "cancelled")
    else:
        assert status == {"cancel": "cancelled", "collect": "collected"}[action]
    assert (colleague.get(request_path).json() is not None) == (submitted.status_code == 201)


def test_administrator_cancellation_races_collection_and_keeps_terminal_state(office, colleague):
    admin, _, headers, item, original_path = prepare(office)
    original_run = admin.get("/api/office/runs/active").json()
    assert (
        admin.post(
            original_path.removesuffix("/request") + "/close",
            headers=headers,
            json={"revision": original_run["revision"]},
        ).json()["status"]
        == "cancelled"
    )

    member_headers = headers_for(colleague)
    announced = colleague.post(
        "/api/office/runs", headers=member_headers, json={"duration_minutes": 15}
    ).json()
    path = f"/api/office/runs/{announced['id']}"
    assert (
        colleague.post(
            f"{path}/request",
            headers=member_headers,
            json={"lines": [{"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}]},
        ).status_code
        == 201
    )
    closed = colleague.post(
        f"{path}/close", headers=member_headers, json={"revision": announced["revision"]}
    ).json()
    revision = {"revision": closed["revision"]}
    assert admin.post(f"{path}/collect", headers=headers, json=revision).status_code == 403
    assert (
        admin.post(
            f"{path}/cancel", headers=headers, json={"revision": announced["revision"]}
        ).status_code
        == 409
    )
    cancelled, collected = race(
        lambda: admin.post(
            f"{path}/cancel", headers=headers, json=revision | {"reason": "  Rain  "}
        ),
        lambda: colleague.post(f"{path}/collect", headers=member_headers, json=revision),
    )
    assert sorted([cancelled.status_code, collected.status_code]) == [200, 409]
    detail = admin.get(path).json()
    assert detail["run"]["status"] == ("cancelled" if cancelled.status_code == 200 else "collected")
    assert detail["run"]["cancelled_reason"] == ("Rain" if cancelled.status_code == 200 else None)
    assert detail["requests"][0]["lines"][0]["quantity"] == 1
    assert admin.get("/api/office/runs/active").json() is None


def test_two_deadline_edits_from_same_revision_cannot_overwrite_each_other(office):
    client, _, headers, _, request_path = prepare(office)
    path = request_path.removesuffix("/request")
    original = client.get("/api/office/runs/active").json()
    with TestClient(client.app, base_url="https://testserver") as second:
        assert sign_in(second).status_code == 200
        results = race(
            lambda: client.put(
                f"{path}/deadline",
                headers=headers,
                json={
                    "revision": original["revision"],
                    "duration_minutes": 5,
                },
            ),
            lambda: second.put(
                f"{path}/deadline",
                headers=headers_for(second),
                json={
                    "revision": original["revision"],
                    "duration_minutes": 30,
                },
            ),
        )
    assert sorted(result.status_code for result in results) == [200, 409]
    assert client.get("/api/office/runs/active").json() == next(
        result.json() | {"shopping": []} for result in results if result.status_code == 200
    )


def test_runner_alone_sees_submitted_list_while_requests_are_open(office, colleague):
    admin, _, _ = office
    admin_headers = headers_for(admin)
    item = admin.post(
        "/api/office/menus/coffee/items",
        headers=admin_headers,
        json={
            "name": "Espresso",
            "kind": "coffee",
            "blend_price": "120.00",
            "specialty_price": "180.00",
        },
    ).json()
    runner_headers = headers_for(colleague)
    run = colleague.post(
        "/api/office/runs", headers=runner_headers, json={"duration_minutes": 15}
    ).json()
    path = f"/api/office/runs/{run['id']}"
    assert colleague.get("/api/office/runs/active").json()["shopping"] == []

    line = {"item_id": item["id"], "quantity": 2, "coffee_choice": "blend"}
    submitted = admin.post(f"{path}/request", headers=admin_headers, json={"lines": [line]})
    assert submitted.status_code == 201

    def runner_list():
        return colleague.get("/api/office/runs/active").json()["shopping"]

    assert [group["quantity"] for group in runner_list()] == [2]
    assert "shopping" not in admin.get("/api/office/runs/active").json()
    assert admin.get(path).json()["shopping"] is None
    assert colleague.get(path).json()["shopping"] == runner_list()

    saved = submitted.json()
    edited = admin.put(
        f"{path}/request/{saved['id']}",
        headers=admin_headers,
        json={
            "revision": saved["revision"],
            "lines": [{"line_id": saved["lines"][0]["id"], "quantity": 3, "note": "Hot"}],
        },
    )
    assert edited.status_code == 200
    assert [(g["quantity"], g["note"]) for g in runner_list()] == [(3, "Hot")]

    withdrawn = admin.delete(
        f"{path}/request/{saved['id']}",
        headers=admin_headers,
        params={"revision": edited.json()["revision"]},
    )
    assert withdrawn.status_code == 204
    assert runner_list() == []

    assert (
        admin.post(f"{path}/request", headers=admin_headers, json={"lines": [line]}).status_code
        == 201
    )
    closed = colleague.post(
        f"{path}/close", headers=runner_headers, json={"revision": run["revision"]}
    )
    assert closed.json()["status"] == "shopping"
    assert [group["quantity"] for group in runner_list()] == [2]
    assert "shopping" not in admin.get("/api/office/runs/active").json()
