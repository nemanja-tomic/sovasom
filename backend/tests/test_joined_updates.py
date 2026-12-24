from test_push import post, subscribed_office

from office.notifications.delivery import deliver_pending


def test_joined_deadline_and_completion_delivery(office):
    runner, recipient, now, sessions = subscribed_office(office)
    item = post(
        runner,
        "/api/office/menus/coffee/items",
        {
            "name": "Synthetic espresso",
            "kind": "coffee",
            "blend_price": "120.00",
            "specialty_price": "180.00",
        },
    ).json()
    run = post(runner, "/api/office/runs", {"duration_minutes": 15}).json()
    path = f"/api/office/runs/{run['id']}"
    assert (
        post(
            recipient,
            path + "/request",
            {"lines": [{"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}]},
        ).status_code
        == 201
    )
    sent = []

    def transport(subscription, payload, ttl):
        sent.append(payload)
        return 201

    deliver_pending(sessions, now[0], transport)
    sent.clear()
    run = post(
        runner,
        path + "/deadline",
        {
            "revision": run["revision"],
            "duration_minutes": 20,
        },
        method="put",
    ).json()
    deliver_pending(sessions, now[0], transport)
    assert [p["title"] for p in sent] == ["Closing deadline changed"]
    sent.clear()
    run = post(runner, path + "/close", {"revision": run["revision"]}).json()
    deliver_pending(sessions, now[0], transport)
    assert [p["title"] for p in sent] == ["Requests closed early"]
    sent.clear()
    saved = recipient.get(path + "/request").json()
    run = post(
        runner,
        path + f"/requests/{saved['id']}/lines/{saved['lines'][0]['id']}/unavailable",
        {
            "revision": run["revision"],
            "quantity": 1,
        },
        method="put",
    ).json()
    deliver_pending(sessions, now[0], transport)
    assert sent == []
    assert post(runner, path + "/collect", {"revision": run["revision"]}).status_code == 200
    deliver_pending(sessions, now[0], transport)
    deliver_pending(sessions, now[0], transport)
    assert [p["title"] for p in sent] == ["Items collected"]
    assert sent[0]["body"] == "Some items were unavailable"
    assert "Synthetic espresso" not in str(sent)
    assert recipient.get(path).json()["run"]["status"] == "collected"


def test_administrator_cancellation_includes_runner_without_request(office):
    runner, recipient, now, sessions = subscribed_office(office)
    run = post(runner, "/api/office/runs", {"duration_minutes": 15}).json()
    # The administrator cancels a recipient's run: runner receives it without a request.
    post(runner, f"/api/office/runs/{run['id']}/cancel", {"revision": run["revision"]})
    run = post(recipient, "/api/office/runs", {"duration_minutes": 15}).json()
    path = f"/api/office/runs/{run['id']}"
    assert post(runner, path + "/cancel", {"revision": run["revision"]}).status_code == 200
    sent = []
    deliver_pending(sessions, now[0], lambda sub, payload, ttl: sent.append(payload) or 201)
    assert [p["title"] for p in sent] == ["Run cancelled"]
    assert recipient.get(path).json()["run"]["status"] == "cancelled"


def test_empty_automatic_cancellation_and_actor_do_not_receive_updates(office):
    from datetime import timedelta

    _runner, recipient, now, sessions = subscribed_office(office)
    run = post(recipient, "/api/office/runs", {"duration_minutes": 1}).json()
    path = f"/api/office/runs/{run['id']}"
    now[0] += timedelta(minutes=1)
    assert recipient.get(path).json()["run"]["status"] == "cancelled"
    sent = []
    deliver_pending(sessions, now[0], lambda sub, payload, ttl: sent.append(payload) or 201)
    assert sent == []


def test_departing_runner_cancellation_excludes_departed_device(office):
    runner, recipient, now, sessions = subscribed_office(office)
    run = post(recipient, "/api/office/runs", {"duration_minutes": 15}).json()
    # Subscribe the administrator too; only they hold a submitted request.
    from test_push import device

    other_device = device()
    other_device["endpoint"] += "-administrator"
    assert post(runner, "/api/notifications/device", other_device, method="put").status_code == 204
    item = post(
        runner,
        "/api/office/menus/bakery/items",
        {
            "name": "Synthetic bread",
            "kind": "other",
            "price": "100.00",
        },
    ).json()
    path = f"/api/office/runs/{run['id']}"
    assert (
        post(
            runner, path + "/request", {"lines": [{"item_id": item["id"], "quantity": 1}]}
        ).status_code
        == 201
    )
    # Leaving cancels atomically and revokes the runner's device session.
    response = post(recipient, "/api/office/membership/leave")
    assert response.status_code == 204
    sent = []
    deliver_pending(
        sessions, now[0], lambda sub, payload, ttl: sent.append((sub.endpoint, payload)) or 201
    )
    assert [(endpoint, payload["title"]) for endpoint, payload in sent] == [
        (other_device["endpoint"], "Run cancelled")
    ]
    assert recipient.get(path).status_code in (401, 403)


def test_joined_update_rechecks_preferences_before_retry(office):
    from datetime import timedelta

    runner, recipient, now, sessions = subscribed_office(office)
    run = post(recipient, "/api/office/runs", {"duration_minutes": 15}).json()
    assert (
        post(
            runner, f"/api/office/runs/{run['id']}/cancel", {"revision": run["revision"]}
        ).status_code
        == 200
    )
    sent = []

    def unavailable(sub, payload, ttl):
        sent.append(payload)
        return 503

    deliver_pending(sessions, now[0], unavailable)
    assert [p["title"] for p in sent] == ["Run cancelled"]
    assert (
        post(
            recipient,
            "/api/notifications/preferences",
            {
                "new_runs": True,
                "closing_reminders": True,
                "joined_updates": False,
            },
            method="put",
        ).status_code
        == 200
    )
    now[0] += timedelta(seconds=30)
    deliver_pending(sessions, now[0], unavailable)
    assert len(sent) == 1


def test_deleting_runner_sends_anonymous_cancellation_to_request_holder(office):
    from conftest import sign_in
    from fastapi.testclient import TestClient
    from test_colleagues import activate

    admin, recipient, now, sessions = subscribed_office(office)
    email = "deleted-runner@example.com"
    account_id = activate(admin, admin.cookies.get("__Host-office_csrf"), email)
    item = post(
        admin,
        "/api/office/menus/bakery/items",
        {"name": "Synthetic bread", "kind": "other", "price": "100.00"},
    ).json()

    with TestClient(admin.app, base_url="https://testserver") as runner:
        assert sign_in(runner, email=email, password="personal synthetic password").is_success
        run = post(runner, "/api/office/runs", {"duration_minutes": 15}).json()
        assert (
            post(
                recipient,
                f"/api/office/runs/{run['id']}/request",
                {"lines": [{"item_id": item["id"], "quantity": 1}]},
            ).status_code
            == 201
        )
        assert (
            post(
                admin, f"/api/office/colleagues/{account_id}/delete", {"request_confirmed": True}
            ).status_code
            == 204
        )
        assert runner.get("/api/office/runs/active").status_code == 401

    sent = []
    deliver_pending(sessions, now[0], lambda sub, payload, ttl: sent.append(payload) or 201)
    assert len(sent) == 1
    assert sent[0]["title"] == "Run cancelled"
    assert sent[0]["body"] == run["title"]
    cancelled = recipient.get(f"/api/office/runs/{run['id']}").json()["run"]
    assert cancelled["runner_id"] is None
    assert cancelled["runner_name"] == "Deleted colleague"
