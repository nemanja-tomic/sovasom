from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

import pytest
from conftest import sign_in, wait_for_blocked_request
from fastapi.testclient import TestClient


def prepare(office):
    client, now, _ = office
    assert sign_in(client).status_code == 200
    headers = {
        "Origin": "https://testserver",
        "X-CSRF-Token": client.cookies.get("__Host-office_csrf"),
    }
    item = client.post(
        "/api/office/menus/coffee/items",
        headers=headers,
        json={
            "name": "Espresso",
            "kind": "coffee",
            "blend_price": "120.00",
            "specialty_price": "180.00",
        },
    ).json()
    run = client.post("/api/office/runs", headers=headers, json={"duration_minutes": 1}).json()
    return client, now, headers, item, f"/api/office/runs/{run['id']}/request"


def test_runner_request_preserves_snapshots_and_enters_shopping(office):
    client, now, headers, item, path = prepare(office)
    submitted = client.post(
        path,
        headers=headers,
        json={
            "lines": [
                {
                    "item_id": item["id"],
                    "quantity": 2,
                    "coffee_choice": "specialty",
                    "note": "No sugar",
                },
                {"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"},
            ]
        },
    )
    assert submitted.status_code == 201
    assert submitted.json()["estimated_total"] == "480.00"
    client.post(
        f"/api/office/menus/coffee/items/{item['id']}",
        headers=headers,
        json={"name": "Renamed", "kind": "other", "price": "999", "retired": True},
    )
    summary = client.get(path).json()
    assert summary["estimated_total"] == "480.00"
    assert [(row["name"], row["unavailable"]) for row in summary["lines"]] == [
        ("Espresso", True),
        ("Espresso", True),
    ]
    now[0] += timedelta(minutes=1)
    assert client.get("/api/office/runs/active").json()["status"] == "shopping"
    assert (
        client.post(
            path, headers=headers, json={"lines": [{"item_id": item["id"], "quantity": 1}]}
        ).status_code
        == 409
    )


def test_invalid_lines_and_exact_deadline_are_rejected(office):
    client, now, headers, item, path = prepare(office)
    valid = {"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}
    for changes in [
        {"quantity": 0},
        {"quantity": -1},
        {"quantity": 1.5},
        {"quantity": True},
        {"coffee_choice": None},
        {"coffee_choice": "milk"},
        {"unit_price": "1.00"},
    ]:
        assert (
            client.post(path, headers=headers, json={"lines": [valid | changes]}).status_code == 422
        )
    assert client.get(path).json() is None
    now[0] += timedelta(minutes=1)
    assert client.post(path, headers=headers, json={"lines": [valid]}).status_code == 409
    assert client.get("/api/office/runs/active").json() is None


def test_concurrent_submissions_create_one_request(office):
    client, _, _, item, path = prepare(office)
    contenders = [TestClient(client.app, base_url="https://testserver") for _ in range(2)]
    try:
        for contender in contenders:
            sign_in(contender)

        def submit(contender):
            return contender.post(
                path,
                json={"lines": [{"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}]},
                headers={
                    "Origin": "https://testserver",
                    "X-CSRF-Token": contender.cookies.get("__Host-office_csrf"),
                },
            ).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            assert sorted(pool.map(submit, contenders)) == [201, 409]
        assert client.get(path).json()["estimated_total"] == "120.00"
    finally:
        for contender in contenders:
            contender.close()


def test_member_can_submit_bakery_and_coffee_but_removed_members_cannot(office):
    from office.accounts.models import Membership

    client, _, headers, item, path = prepare(office)
    bakery = client.post(
        "/api/office/menus/bakery/items",
        headers=headers,
        json={"name": "Croissant", "kind": "other", "price": "150"},
    ).json()
    created = client.post(
        "/api/office/colleagues",
        headers=headers,
        json={"email": "member@example.com", "display_name": "Member"},
    ).json()
    with TestClient(client.app, base_url="https://testserver") as member:
        sign_in(member, created["temporary_password"], "member@example.com")
        member_headers = {
            "Origin": "https://testserver",
            "X-CSRF-Token": member.cookies.get("__Host-office_csrf"),
        }
        member.post(
            "/api/auth/setup-password",
            headers=member_headers,
            json={"password": "synthetic member password"},
        )
        sign_in(member, "synthetic member password", "member@example.com")
        member_headers["X-CSRF-Token"] = member.cookies.get("__Host-office_csrf")
        lines = [
            {"item_id": item["id"], "quantity": 1, "coffee_choice": "specialty"},
            {"item_id": bakery["id"], "quantity": 2},
        ]
        assert member.post(path, headers=member_headers, json={"lines": lines}).status_code == 201
        assert member.get(path).json()["estimated_total"] == "480.00"
        assert client.get(path).json() is None
        saved = member.get(path).json()
        target = f"{path}/{saved['id']}"
        edit = {
            "revision": saved["revision"],
            "lines": [
                {"line_id": saved["lines"][0]["id"], "quantity": 3},
            ],
        }
        assert client.put(target, headers=headers, json=edit).status_code == 409
        assert (
            client.delete(
                target, headers=headers, params={"revision": saved["revision"]}
            ).status_code
            == 409
        )
        assert member.get(path).json() == saved
        with office[2]() as db:
            from uuid import UUID

            db.get(Membership, UUID(created["colleague"]["id"])).active = False
            db.commit()
        assert member.get(path).status_code == 403
        assert member.post(path, headers=member_headers, json={"lines": lines}).status_code == 403


def test_submission_racing_deadline_transition_is_rejected_without_items(office):
    client, now, headers, item, path = prepare(office)
    now[0] += timedelta(minutes=1)
    with TestClient(client.app, base_url="https://testserver") as worker_view:
        sign_in(worker_view)
        with ThreadPoolExecutor(max_workers=2) as pool:
            closing = pool.submit(worker_view.get, "/api/office/runs/active")
            submission = pool.submit(
                client.post,
                path,
                headers=headers,
                json={"lines": [{"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}]},
            )
            assert closing.result().json() is None
            assert submission.result().status_code == 409
        assert client.get(path).json() is None


def test_a_deadline_that_passes_while_a_request_waits_for_the_office_lock_is_respected(office):
    from office.accounts.access import take_office_lock

    client, now, headers, item, path = prepare(office)
    line = {"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}
    _, _, sessions = office
    with ThreadPoolExecutor(max_workers=1) as pool:
        with sessions() as db:
            take_office_lock(db)
            submission = pool.submit(client.post, path, headers=headers, json={"lines": [line]})
            wait_for_blocked_request(sessions)
            now[0] += timedelta(minutes=1)
        response = submission.result(timeout=10)
    assert response.status_code == 409
    assert response.json()["code"] == "requests_closed"
    assert client.get(path).json() is None


def test_server_validates_item_availability_choice_and_current_price(office):
    client, _, headers, item, path = prepare(office)
    bakery = client.post(
        "/api/office/menus/bakery/items",
        headers=headers,
        json={"name": "Bread", "kind": "other", "price": "150"},
    ).json()
    line = {"item_id": bakery["id"], "quantity": 1, "coffee_choice": "blend"}
    assert client.post(path, headers=headers, json={"lines": [line]}).status_code == 422
    line = {"item_id": "00000000-0000-0000-0000-000000000001", "quantity": 1}
    assert client.post(path, headers=headers, json={"lines": [line]}).status_code == 409
    item_path = f"/api/office/menus/coffee/items/{item['id']}"
    values = {
        "name": "Espresso",
        "kind": "coffee",
        "blend_price": "200",
        "specialty_price": "250",
        "available": False,
    }
    assert client.post(item_path, headers=headers, json=values).status_code == 200
    line = {"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}
    assert client.post(path, headers=headers, json={"lines": [line]}).status_code == 409
    client.post(item_path, headers=headers, json=values | {"available": True})
    response = client.post(
        path, headers=headers, json={"lines": [line | {"note": "First"}, line | {"note": "Second"}]}
    )
    assert response.status_code == 201
    assert response.json()["estimated_total"] == "400.00"
    assert [row["note"] for row in response.json()["lines"]] == ["First", "Second"]


def test_edit_preserves_saved_prices_and_validates_unavailable_lines(office):
    client, _, headers, item, path = prepare(office)
    line = {"item_id": item["id"], "quantity": 2, "coffee_choice": "specialty"}
    saved = client.post(
        path, headers=headers, json={"lines": [line, line | {"note": "Separate"}]}
    ).json()
    edit_path = f"{path}/{saved['id']}"
    menu_path = f"/api/office/menus/coffee/items/{item['id']}"
    menu = {
        "name": "Renamed",
        "kind": "coffee",
        "blend_price": "200.00",
        "specialty_price": "250.00",
    }
    assert client.post(menu_path, headers=headers, json=menu).status_code == 200
    existing = {"line_id": saved["lines"][0]["id"], "quantity": 1, "note": "Changed"}
    other = {"line_id": saved["lines"][1]["id"], "quantity": 2, "note": "Separate"}
    edited = client.put(
        edit_path,
        headers=headers,
        json={"revision": saved["revision"], "lines": [existing, other, line]},
    )
    assert edited.status_code == 200
    summary = edited.json()
    assert summary["estimated_total"] == "1040.00"
    assert [row["name"] for row in summary["lines"]] == ["Espresso", "Espresso", "Renamed"]
    assert [row["note"] for row in summary["lines"]] == ["Changed", "Separate", ""]
    assert client.post(menu_path, headers=headers, json=menu | {"retired": True}).status_code == 200
    for invalid_lines, code in [
        ([existing | {"quantity": 2}], 409),
        ([existing, line], 409),
        ([existing, existing], 422),
        ([existing | {"line_id": "00000000-0000-0000-0000-000000000001"}], 422),
        ([], 422),
    ]:
        assert (
            client.put(
                edit_path,
                headers=headers,
                json={"revision": summary["revision"], "lines": invalid_lines},
            ).status_code
            == code
        )
    assert client.get(path).json()["estimated_total"] == "1040.00"
    reduced = client.put(
        edit_path,
        headers=headers,
        json={"revision": summary["revision"], "lines": [other | {"quantity": 1}]},
    ).json()
    assert reduced["estimated_total"] == "180.00"
    assert reduced["lines"][0]["unavailable"]
    assert (
        client.delete(
            edit_path, headers=headers, params={"revision": summary["revision"]}
        ).status_code
        == 409
    )


def test_withdrawal_removes_contribution_and_old_actions_cannot_touch_a_resubmission(office):
    client, now, headers, item, path = prepare(office)
    line = {"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}
    payload = {"lines": [line]}
    saved = client.post(path, headers=headers, json=payload).json()
    target = f"{path}/{saved['id']}"
    revision = {"revision": saved["revision"]}
    assert client.delete(target, headers=headers, params=revision).status_code == 204
    assert client.get(path).json() is None
    replacement = client.post(path, headers=headers, json=payload).json()
    assert replacement["id"] != saved["id"]
    assert client.post(path, headers=headers, json=payload).status_code == 409
    assert client.delete(target, headers=headers, params=revision).status_code == 409
    assert client.put(target, headers=headers, json=revision | payload).status_code == 409
    assert client.get(path).json() == replacement
    assert (
        client.delete(
            f"{path}/{replacement['id']}",
            headers=headers,
            params={"revision": replacement["revision"]},
        ).status_code
        == 204
    )
    now[0] += timedelta(minutes=1)
    assert client.get("/api/office/runs/active").json() is None


@pytest.mark.parametrize("method", ["PUT", "DELETE"])
def test_request_mutation_racing_exact_deadline_keeps_shopping_contribution(office, method):
    client, now, headers, item, path = prepare(office)
    saved = client.post(
        path,
        headers=headers,
        json={"lines": [{"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}]},
    ).json()
    now[0] += timedelta(minutes=1)
    start = Barrier(2)

    def mutate():
        start.wait(timeout=5)
        revision = {"revision": saved["revision"]}
        values = (
            {"json": revision | {"lines": [{"line_id": saved["lines"][0]["id"], "quantity": 2}]}}
            if method == "PUT"
            else {"params": revision}
        )
        return client.request(method, f"{path}/{saved['id']}", headers=headers, **values)

    with TestClient(client.app, base_url="https://testserver") as runner_view:
        sign_in(runner_view)

        def close():
            start.wait(timeout=5)
            return runner_view.get("/api/office/runs/active")

        with ThreadPoolExecutor(max_workers=2) as pool:
            mutation = pool.submit(mutate)
            closing = pool.submit(close)
            assert mutation.result().json() == {
                "detail": "Requests are closed for this run.",
                "code": "requests_closed",
            }
            assert mutation.result().status_code == 409
            assert closing.result().json()["status"] == "shopping"
    assert client.get(path).json() == saved


def submitted(office):
    client, now, headers, item, path = prepare(office)
    line = {"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}
    saved = client.post(path, headers=headers, json={"lines": [line]}).json()
    return client, now, headers, item, path, saved


def test_stale_edit_and_withdrawal_are_rejected_and_the_latest_request_survives(office):
    client, _, headers, _, path, saved = submitted(office)
    target = f"{path}/{saved['id']}"
    line_id = saved["lines"][0]["id"]
    newer = client.put(
        target,
        headers=headers,
        json={"revision": saved["revision"], "lines": [{"line_id": line_id, "quantity": 3}]},
    )
    assert newer.status_code == 200
    stale = {"revision": saved["revision"]}
    edit = client.put(
        target, headers=headers, json=stale | {"lines": [{"line_id": line_id, "quantity": 2}]}
    )
    assert edit.status_code == 409
    assert client.delete(target, headers=headers, params=stale).status_code == 409
    assert client.get(path).json() == newer.json()
    assert newer.json()["lines"][0]["quantity"] == 3


@pytest.mark.parametrize("action", ["close", "cancel"])
def test_edits_and_withdrawals_stop_when_the_run_ends_early(office, action):
    client, _, headers, _, path, saved = submitted(office)
    run_path = path.removesuffix("/request")
    run = client.get("/api/office/runs/active").json()
    body = {"revision": run["revision"]} | (
        {"reason": "Plans changed"} if action == "cancel" else {}
    )
    assert client.post(f"{run_path}/{action}", headers=headers, json=body).status_code == 200
    target = f"{path}/{saved['id']}"
    revision = {"revision": saved["revision"]}
    line_id = saved["lines"][0]["id"]
    edit = client.put(
        target, headers=headers, json=revision | {"lines": [{"line_id": line_id, "quantity": 2}]}
    )
    withdraw = client.delete(target, headers=headers, params=revision)
    assert (edit.status_code, withdraw.status_code) == (409, 409)
    assert edit.json()["code"] == withdraw.json()["code"] == "requests_closed"
    assert client.get(path).json() == saved
