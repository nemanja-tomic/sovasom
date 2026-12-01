from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

import pytest
from conftest import sign_in
from fastapi.testclient import TestClient
from test_requests import prepare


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
    assert client.get("/api/office/runs/active").json() == extended.json()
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
        ("Test colleague", 5),
    ]
    assert detail["requests"][0]["lines"][0]["unit_price"] == "120.00"
    assert detail["requests"][0]["lines"][0]["name"] == "House espresso"
    assert detail["requests"][1]["lines"][0]["name"] == "Espresso"
    assert (
        client.post(
            f"{path}/cancel", headers=headers, json={"revision": closed.json()["revision"]}
        ).status_code
        == 409
    )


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
        result.json() for result in results if result.status_code == 200
    )
