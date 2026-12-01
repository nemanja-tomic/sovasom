from datetime import timedelta

from conftest import sign_in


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
    assert client.get(path).json() == submitted.json()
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
    from concurrent.futures import ThreadPoolExecutor

    from fastapi.testclient import TestClient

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
    from fastapi.testclient import TestClient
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
        with office[2]() as db:
            from uuid import UUID

            db.get(Membership, UUID(created["colleague"]["id"])).active = False
            db.commit()
        assert member.get(path).status_code == 403
        assert member.post(path, headers=member_headers, json={"lines": lines}).status_code == 403


def test_submission_racing_deadline_transition_is_rejected_without_items(office):
    from concurrent.futures import ThreadPoolExecutor

    from fastapi.testclient import TestClient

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
