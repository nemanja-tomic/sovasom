from conftest import assert_rejected, sign_in


def test_notification_categories_are_account_wide_and_session_owned(office):
    client, _, _ = office
    assert sign_in(client).status_code == 200
    response = client.get("/api/notifications")
    assert response.status_code == 200
    assert response.json()["preferences"] == {
        "new_runs": True,
        "closing_reminders": True,
        "joined_updates": True,
    }
    headers = {
        "Origin": "https://testserver",
        "X-CSRF-Token": client.cookies.get("__Host-office_csrf"),
    }
    response = client.put(
        "/api/notifications/preferences",
        headers=headers,
        json={
            "new_runs": False,
            "closing_reminders": True,
            "joined_updates": False,
        },
    )
    assert response.status_code == 200
    assert client.get("/api/notifications").json()["preferences"]["new_runs"] is False


def test_registering_a_device_needs_configured_notifications(office):
    client, _, _ = office
    client.app.state.settings.vapid_public_key = ""
    assert sign_in(client).status_code == 200
    assert_rejected(
        post(client, "/api/notifications/device", device(), method="put"),
        503,
        "notifications_not_configured",
        "Notifications are not configured yet.",
    )


def post(client, path, values=None, method="post"):
    return getattr(client, method)(
        path,
        json=values,
        headers={
            "Origin": "https://testserver",
            "X-CSRF-Token": client.cookies.get("__Host-office_csrf"),
        },
    )


def device():
    import base64

    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    public = (
        ec.generate_private_key(ec.SECP256R1())
        .public_key()
        .public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    )

    def encode(value):
        return base64.urlsafe_b64encode(value).decode().rstrip("=")

    return {
        "endpoint": "https://web.push.apple.com/synthetic-device",
        "keys": {"p256dh": encode(public), "auth": encode(b"0123456789abcdef")},
    }


def subscribed_office(office):
    from fastapi.testclient import TestClient

    client, now, sessions = office
    client.app.state.settings.vapid_public_key = "synthetic-public-key"
    sign_in(client)
    colleague = post(
        client,
        "/api/office/colleagues",
        {
            "email": "recipient@example.com",
            "display_name": "Recipient",
            "is_administrator": False,
            "is_menu_maintainer": False,
        },
    ).json()
    recipient = TestClient(client.app, base_url="https://testserver")
    sign_in(recipient, colleague["temporary_password"], "recipient@example.com")
    assert (
        post(
            recipient, "/api/auth/setup-password", {"password": "synthetic recipient password"}
        ).status_code
        == 204
    )
    sign_in(recipient, "synthetic recipient password", "recipient@example.com")
    assert post(recipient, "/api/notifications/device", device(), method="put").status_code == 204
    return client, recipient, now, sessions


def test_new_run_delivery_privacy_and_runner_exclusion(office):
    from office.notifications.delivery import deliver_pending

    runner, _recipient, now, sessions = subscribed_office(office)
    # An endpoint cannot be reassigned to another session/account.
    assert_rejected(
        post(runner, "/api/notifications/device", device(), method="put"),
        409,
        "subscription_in_use",
        "This subscription belongs to another sign-in. Disable it first.",
    )
    runner_device = device()
    runner_device["endpoint"] += "-runner"
    assert post(runner, "/api/notifications/device", runner_device, method="put").status_code == 204
    run = post(runner, "/api/office/runs", {"duration_minutes": 15}).json()
    attempts = []

    def transport(subscription, payload, ttl):
        attempts.append((subscription.endpoint, payload, ttl))
        return 201

    deliver_pending(sessions, now[0], transport)
    deliver_pending(sessions, now[0], transport)
    assert len(attempts) == 1
    assert attempts[0][1] == {
        "title": "New office run",
        "body": f"Test colleague: {run['title']}",
        "run_id": run["id"],
        "closes_at": run["closes_at"],
        "tag": f"new-run-{run['id']}",
        "url": f"/?run={run['id']}",
    }
    assert attempts[0][2] == 300


def test_logout_and_category_changes_suppress_queued_delivery(office):
    from office.notifications.delivery import deliver_pending

    runner, recipient, now, sessions = subscribed_office(office)
    post(runner, "/api/office/runs", {"duration_minutes": 15})
    assert (
        post(
            recipient,
            "/api/notifications/preferences",
            {
                "new_runs": False,
                "closing_reminders": True,
                "joined_updates": True,
            },
            method="put",
        ).status_code
        == 200
    )
    attempts = []
    deliver_pending(sessions, now[0], lambda *args: attempts.append(args) or 201)
    assert attempts == []


def test_expired_endpoint_is_erased(office):
    from office.notifications.delivery import deliver_pending

    runner, recipient, now, sessions = subscribed_office(office)
    post(runner, "/api/office/runs", {"duration_minutes": 15})
    deliver_pending(sessions, now[0], lambda *args: 410)
    assert recipient.get("/api/notifications").json()["device_enabled"] is False


def test_retries_stop_after_useful_ttl_and_recover_abandoned_claim(office):
    from datetime import timedelta

    from office.notifications.delivery import deliver_pending

    runner, _recipient, now, sessions = subscribed_office(office)
    post(runner, "/api/office/runs", {"duration_minutes": 15})
    attempts = []

    def crash(*args):
        raise KeyboardInterrupt()

    import pytest

    with pytest.raises(KeyboardInterrupt):
        deliver_pending(sessions, now[0], crash)
    deliver_pending(sessions, now[0], lambda *args: attempts.append(args) or 503)
    assert not attempts
    now[0] += timedelta(seconds=61)
    deliver_pending(sessions, now[0], lambda *args: attempts.append(args) or 503)
    assert len(attempts) == 1
    now[0] += timedelta(minutes=5)
    deliver_pending(sessions, now[0], lambda *args: attempts.append(args) or 201)
    assert len(attempts) == 1


def test_clock_is_rechecked_after_claim_before_dispatch(office):
    from datetime import timedelta

    from office.notifications.delivery import deliver_pending

    runner, _, now, sessions = subscribed_office(office)
    post(runner, "/api/office/runs", {"duration_minutes": 15})
    instants = iter([now[0], now[0] + timedelta(minutes=6)])
    attempts = []
    deliver_pending(
        sessions,
        now[0],
        lambda *args: attempts.append(args) or 201,
        limit=1,
        clock=lambda: next(instants),
    )
    assert attempts == []


def test_session_logout_suppresses_existing_work(office):
    from office.notifications.delivery import deliver_pending

    runner, recipient, now, sessions = subscribed_office(office)
    post(runner, "/api/office/runs", {"duration_minutes": 15})
    assert post(recipient, "/api/auth/logout").status_code == 204
    attempts = []
    deliver_pending(sessions, now[0], lambda *args: attempts.append(args) or 201)
    assert attempts == []


def test_outbox_failure_rolls_back_announcement(office):
    from sqlalchemy import func, select, text

    from office.runs.models import Run

    runner, _, _, sessions = subscribed_office(office)
    with sessions.begin() as db:
        db.execute(
            text("""CREATE FUNCTION reject_push() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN RAISE EXCEPTION 'synthetic outbox failure'; END; $$""")
        )
        db.execute(
            text("""CREATE TRIGGER reject_push BEFORE INSERT ON push_deliveries
            FOR EACH ROW EXECUTE FUNCTION reject_push()""")
        )
    assert post(runner, "/api/office/runs", {"duration_minutes": 15}).status_code == 500
    with sessions() as db:
        assert db.scalar(select(func.count()).select_from(Run)) == 0


def test_cancelled_run_suppresses_queued_delivery(office):
    from office.notifications.delivery import deliver_pending

    runner, _, now, sessions = subscribed_office(office)
    run = post(runner, "/api/office/runs", {"duration_minutes": 15}).json()
    assert (
        post(
            runner, f"/api/office/runs/{run['id']}/cancel", {"revision": run["revision"]}
        ).status_code
        == 200
    )
    attempts = []
    deliver_pending(sessions, now[0], lambda *args: attempts.append(args) or 201)
    assert attempts == []


def test_membership_restoration_does_not_reactivate_queued_device_delivery(office):
    from office.notifications.delivery import deliver_pending

    runner, recipient, now, sessions = subscribed_office(office)
    account_id = recipient.get("/api/auth/session").json()["account"]["id"]
    assert post(runner, "/api/office/runs", {"duration_minutes": 15}).is_success
    assert post(runner, f"/api/office/colleagues/{account_id}/remove", {}).is_success
    assert post(runner, f"/api/office/colleagues/{account_id}/restore", {}).is_success
    assert sign_in(recipient, "synthetic recipient password", "recipient@example.com").is_success

    attempts = []
    deliver_pending(sessions, now[0], lambda *args: attempts.append(args) or 201)
    assert attempts == []


def unreachable(subscription, payload, ttl):
    """Fail as requests does when the push service is down: its message holds the URL."""
    from requests.exceptions import ConnectionError as TransportError

    raise TransportError(f"Max retries exceeded with url: {subscription.endpoint} {payload}")


def test_transport_error_is_logged_by_type_without_endpoint_or_payload(office, json_logs):
    from sqlalchemy import select

    from office.notifications.delivery import deliver_pending
    from office.notifications.models import Delivery

    runner, _recipient, now, sessions = subscribed_office(office)
    run = post(runner, "/api/office/runs", {"duration_minutes": 15}).json()

    deliver_pending(sessions, now[0], unreachable)

    with sessions() as db:
        delivery_id = str(db.scalar(select(Delivery.id)))
    (failure,) = json_logs.events("push failed")
    assert failure["level"] == "WARNING"
    assert failure["delivery_id"] == delivery_id
    assert failure["category"] == "new_runs"
    assert failure["error"] == "ConnectionError"
    assert "status" not in failure
    assert "exception" not in failure
    assert "synthetic-device" not in json_logs.text()
    assert run["title"] not in json_logs.text()


def test_failed_push_status_is_logged(office, json_logs):
    from office.notifications.delivery import deliver_pending

    runner, _recipient, now, sessions = subscribed_office(office)
    post(runner, "/api/office/runs", {"duration_minutes": 15})

    deliver_pending(sessions, now[0], lambda *args: 503)

    (failure,) = json_logs.events("push failed")
    assert failure["status"] == 503
    assert failure["category"] == "new_runs"
    assert "error" not in failure
