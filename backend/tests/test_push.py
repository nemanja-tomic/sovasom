from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from threading import Event

import pytest
from conftest import assert_rejected, headers_for, sign_in, wait_for_blocked_request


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


@pytest.mark.parametrize("change", ["remove", "reset-credentials"])
def test_queued_push_is_not_sent_after_an_administrator_ends_access(office, change):
    from office.notifications.delivery import deliver_pending

    runner, recipient, now, sessions = subscribed_office(office)
    account_id = recipient.get("/api/auth/session").json()["account"]["id"]
    assert post(runner, "/api/office/runs", {"duration_minutes": 15}).is_success
    assert post(runner, f"/api/office/colleagues/{account_id}/{change}", {}).is_success
    attempts = []
    deliver_pending(sessions, now[0], lambda *args: attempts.append(args) or 201)
    assert attempts == []


@pytest.mark.parametrize(("seconds_left", "sent"), [(1, 1), (0, 0)])
def test_queued_push_is_not_sent_once_the_sign_in_has_expired(office, seconds_left, sent):
    from datetime import timedelta

    from office.notifications.delivery import deliver_pending

    runner, _recipient, now, sessions = subscribed_office(office)
    expires_at = now[0] + timedelta(days=30)
    now[0] = expires_at - timedelta(minutes=1)
    assert sign_in(runner).is_success
    assert post(runner, "/api/office/runs", {"duration_minutes": 15}).is_success
    now[0] = expires_at - timedelta(seconds=seconds_left)
    attempts = []
    deliver_pending(sessions, now[0], lambda *args: attempts.append(args) or 201)
    assert len(attempts) == sent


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


@contextmanager
def push_being_sent(sessions, now, status=201):
    """Run the block while a worker waits for the push service, which then answers `status`."""
    from office.notifications.delivery import deliver_pending

    sending, answer, answered_in_time = Event(), Event(), []

    def transport(*args):
        sending.set()
        answered_in_time.append(answer.wait(timeout=10))
        return status

    with ThreadPoolExecutor(max_workers=1) as pool:
        worker = pool.submit(deliver_pending, sessions, now[0], transport)
        try:
            assert sending.wait(timeout=10)
            yield
        finally:
            answer.set()
        worker.result(timeout=10)
    # Anything in the block that waited for the worker finished only after the wait timed out.
    assert answered_in_time == [True]


def test_a_request_is_saved_while_a_push_is_being_sent(office):
    from office.notifications.delivery import deliver_pending

    runner, recipient, now, sessions = subscribed_office(office)
    item = post(
        runner,
        "/api/office/menus/bakery/items",
        {"name": "Synthetic bread", "kind": "other", "price": "100.00"},
    ).json()
    run = post(runner, "/api/office/runs", {"duration_minutes": 15}).json()
    with push_being_sent(sessions, now):
        saved = post(
            recipient,
            f"/api/office/runs/{run['id']}/request",
            {"lines": [{"item_id": item["id"], "quantity": 1}]},
        )
        assert saved.status_code == 201
    sent_again = []
    deliver_pending(sessions, now[0], lambda *args: sent_again.append(args) or 201)
    assert sent_again == []


def test_sending_holds_no_connection_and_everything_decided_is_already_saved(office):
    from datetime import timedelta

    from sqlalchemy import select, update

    from office.notifications.delivery import deliver_pending
    from office.notifications.models import Delivery

    runner, _recipient, now, sessions = subscribed_office(office)
    run = post(runner, "/api/office/runs", {"duration_minutes": 15}).json()
    deliver_pending(sessions, now[0], lambda *args: 201)
    now[0] += timedelta(minutes=13)
    deliver_pending(sessions, now[0], lambda *args: 503)
    reminder = Delivery.category == "closing_reminders"
    with sessions.begin() as db:
        db.execute(update(Delivery).where(reminder).values(expires_at=now[0]))
    now[0] += timedelta(seconds=30)

    with push_being_sent(sessions, now):
        connections = sessions.kw["bind"].pool.checkedout()
        with sessions() as db:
            saved = db.scalar(select(Delivery).where(reminder))
    assert connections == 0
    assert saved.expires_at.isoformat() == run["closes_at"].replace("Z", "+00:00")
    assert saved.due_at == now[0] + timedelta(minutes=1)
    assert saved.attempts == 2


@pytest.mark.parametrize("status", [201, 410, 503])
@pytest.mark.parametrize("change", ["sign-out", "disable-device", "delete-account"])
def test_access_that_ends_while_a_push_is_being_sent(office, json_logs, change, status):
    from datetime import timedelta

    from office.notifications.delivery import deliver_pending

    runner, recipient, now, sessions = subscribed_office(office)
    account_id = recipient.get("/api/auth/session").json()["account"]["id"]
    assert post(runner, "/api/office/runs", {"duration_minutes": 15}).is_success
    with push_being_sent(sessions, now, status):
        if change == "sign-out":
            ended = post(recipient, "/api/auth/logout")
        elif change == "disable-device":
            ended = recipient.delete("/api/notifications/device", headers=headers_for(recipient))
        else:
            ended = post(
                runner,
                f"/api/office/colleagues/{account_id}/delete",
                {"request_confirmed": True},
            )
        assert ended.status_code == 204
    assert len(json_logs.events("push failed")) == (status != 201)

    now[0] += timedelta(minutes=2)
    sent_again = []
    deliver_pending(sessions, now[0], lambda *args: sent_again.append(args) or 201)
    assert sent_again == []


def test_an_account_is_deleted_while_an_expired_subscription_is_being_removed(office):
    """Both delete the subscription and its delivery, but in a different order.

    The test holds the subscription until the deletion and the worker have both started. If the
    worker didn't wait for the office lock, the two would then block each other.
    """
    from sqlalchemy import select

    from office.notifications.delivery import deliver_pending
    from office.notifications.models import Subscription

    runner, recipient, now, sessions = subscribed_office(office)
    account_id = recipient.get("/api/auth/session").json()["account"]["id"]
    assert post(runner, "/api/office/runs", {"duration_minutes": 15}).is_success
    sending, expired = Event(), Event()

    def transport(*args):
        sending.set()
        return 410 if expired.wait(timeout=10) else 503

    with ThreadPoolExecutor(max_workers=2) as pool:
        worker = pool.submit(deliver_pending, sessions, now[0], transport)
        assert sending.wait(timeout=10)
        with sessions.begin() as db:
            db.scalars(select(Subscription).with_for_update()).one()
            deletion = pool.submit(
                post,
                runner,
                f"/api/office/colleagues/{account_id}/delete",
                {"request_confirmed": True},
            )
            wait_for_blocked_request(sessions)
            expired.set()
            wait_for_blocked_request(sessions, count=2)
        assert deletion.result(timeout=10).status_code == 204
        worker.result(timeout=10)
    assert recipient.get("/api/auth/session").status_code == 401


@pytest.mark.parametrize("late_status", [201, 410, 503])
@pytest.mark.parametrize(("newer_status", "retries"), [(201, 0), (503, 1)])
def test_a_late_result_is_not_saved_over_a_newer_claim(office, late_status, newer_status, retries):
    from datetime import timedelta

    from office.notifications.delivery import deliver_pending

    runner, recipient, now, sessions = subscribed_office(office)
    assert post(runner, "/api/office/runs", {"duration_minutes": 15}).is_success
    newer = []
    with push_being_sent(sessions, now, late_status):
        now[0] += timedelta(seconds=61)
        deliver_pending(sessions, now[0], lambda *args: newer.append(args) or newer_status)
    assert len(newer) == 1
    assert recipient.get("/api/notifications").json()["device_enabled"] is True

    retried = []
    # The second failure postpones the next attempt by 20 seconds.
    now[0] += timedelta(seconds=19)
    deliver_pending(sessions, now[0], lambda *args: retried.append(args) or 201)
    assert retried == []
    now[0] += timedelta(seconds=1)
    deliver_pending(sessions, now[0], lambda *args: retried.append(args) or 201)
    assert len(retried) == retries


def test_waiting_for_the_office_lock_does_not_shorten_the_claim(office):
    from datetime import timedelta

    from office.notifications.delivery import deliver_pending

    runner, _recipient, now, sessions = subscribed_office(office)
    assert post(runner, "/api/office/runs", {"duration_minutes": 15}).is_success
    claimed_at, checked_at = now[0], now[0] + timedelta(seconds=55)
    instants = iter([claimed_at, checked_at])
    duplicates = []

    def transport(*args):
        deliver_pending(
            sessions,
            checked_at + timedelta(seconds=10),
            lambda *args: duplicates.append(args) or 201,
        )
        return 201

    deliver_pending(sessions, claimed_at, transport, limit=1, clock=lambda: next(instants))
    assert duplicates == []
