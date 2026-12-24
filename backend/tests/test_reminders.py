from datetime import timedelta

import pytest
from test_push import post, subscribed_office


def test_reminder_tracks_deadline_and_does_not_repeat_after_extension(office):
    from office.notifications.delivery import deliver_pending

    runner, _, now, sessions = subscribed_office(office)
    run = post(runner, "/api/office/runs", {"duration_minutes": 15}).json()
    sent = []

    def transport(*args):
        return sent.append(args[1]) or 201

    deliver_pending(sessions, now[0], transport)
    now[0] += timedelta(minutes=5)
    changed = post(
        runner,
        f"/api/office/runs/{run['id']}/deadline",
        {"revision": run["revision"], "duration_minutes": 1},
        method="put",
    ).json()
    deliver_pending(sessions, now[0], transport)
    reminders = [p for p in sent if p["title"] == "Requests closing soon"]
    assert len(reminders) == 1
    assert reminders[0]["closes_at"] == changed["closes_at"]
    post(
        runner,
        f"/api/office/runs/{run['id']}/deadline",
        {"revision": changed["revision"], "duration_minutes": 10},
        method="put",
    )
    now[0] += timedelta(minutes=8)
    deliver_pending(sessions, now[0], transport)
    assert len([p for p in sent if p["title"] == "Requests closing soon"]) == 1


def test_reminder_lead_time_follows_the_policy_constant(office, monkeypatch):
    from office import constants
    from office.notifications.delivery import deliver_pending

    monkeypatch.setattr(constants, "CLOSING_REMINDER_LEAD", timedelta(minutes=5))
    runner, _, now, sessions = subscribed_office(office)
    short = post(runner, "/api/office/runs", {"duration_minutes": 5}).json()
    sent = []

    def transport(*args):
        return sent.append(args[1]) or 201

    deliver_pending(sessions, now[0], transport)
    now[0] += timedelta(minutes=1)
    deliver_pending(sessions, now[0], transport)
    assert [p["title"] for p in sent] == ["New office run"]
    changed = post(
        runner,
        f"/api/office/runs/{short['id']}/deadline",
        {"revision": short["revision"], "duration_minutes": 15},
        method="put",
    )
    assert changed.status_code == 200
    now[0] += timedelta(minutes=10, microseconds=-1)
    deliver_pending(sessions, now[0], transport)
    assert "Requests closing soon" not in [p["title"] for p in sent]
    now[0] += timedelta(microseconds=1)
    deliver_pending(sessions, now[0], transport)
    assert [p["title"] for p in sent].count("Requests closing soon") == 1


def test_initial_short_run_never_reminds(office):
    from office.notifications.delivery import deliver_pending

    runner, _, now, sessions = subscribed_office(office)
    post(runner, "/api/office/runs", {"duration_minutes": 2})
    sent = []
    deliver_pending(sessions, now[0], lambda *args: sent.append(args[1]) or 201)
    now[0] += timedelta(minutes=1)
    deliver_pending(sessions, now[0], lambda *args: sent.append(args[1]) or 201)
    assert [p["title"] for p in sent] == ["New office run"]


def test_reminder_category_is_independent_and_fans_out_once(office):
    from test_push import device

    from office.notifications.delivery import deliver_pending

    runner, recipient, now, sessions = subscribed_office(office)
    second = device()
    second["endpoint"] += "-second"
    assert post(recipient, "/api/notifications/device", second, method="put").status_code == 204
    post(
        recipient,
        "/api/notifications/preferences",
        {
            "new_runs": False,
            "closing_reminders": True,
            "joined_updates": True,
        },
        method="put",
    )
    post(runner, "/api/office/runs", {"duration_minutes": 15})
    now[0] += timedelta(minutes=13)
    sent = []
    deliver_pending(sessions, now[0], lambda *args: sent.append(args[1]) or 201)
    deliver_pending(sessions, now[0], lambda *args: sent.append(args[1]) or 201)
    assert len(sent) == 2
    assert {p["title"] for p in sent} == {"Requests closing soon"}
    assert len({p["tag"] for p in sent}) == 1


def test_concurrent_workers_make_one_logical_reminder(office):
    from concurrent.futures import ThreadPoolExecutor

    from office.notifications.delivery import deliver_pending

    runner, _, now, sessions = subscribed_office(office)
    post(runner, "/api/office/runs", {"duration_minutes": 15})
    now[0] += timedelta(minutes=13)
    sent = []

    def work():
        deliver_pending(sessions, now[0], lambda *args: sent.append(args[1]) or 201)

    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(lambda _: work(), range(2)))
    assert [p["title"] for p in sent] == ["Requests closing soon"]


@pytest.mark.parametrize("withdraw", [True, False])
def test_submission_suppresses_and_withdrawal_restores_reminder(office, withdraw):
    from office.notifications.delivery import deliver_pending

    runner, recipient, now, sessions = subscribed_office(office)
    item = post(
        runner,
        "/api/office/menus/coffee/items",
        {
            "name": "Espresso",
            "kind": "coffee",
            "blend_price": "120.00",
            "specialty_price": "180.00",
        },
    ).json()
    run = post(runner, "/api/office/runs", {"duration_minutes": 15}).json()
    path = f"/api/office/runs/{run['id']}/request"
    saved = post(
        recipient,
        path,
        {
            "lines": [
                {"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"},
            ]
        },
    ).json()
    deliver_pending(sessions, now[0], lambda *args: 201)
    if withdraw:
        assert (
            recipient.delete(
                f"{path}/{saved['id']}?revision={saved['revision']}",
                headers={
                    "Origin": "https://testserver",
                    "X-CSRF-Token": recipient.cookies.get("__Host-office_csrf"),
                },
            ).status_code
            == 204
        )
    now[0] += timedelta(minutes=13)
    sent = []
    deliver_pending(sessions, now[0], lambda *args: sent.append(args[1]) or 201)
    assert [p["title"] for p in sent] == (["Requests closing soon"] if withdraw else [])


@pytest.mark.parametrize("suppression", ["cancel", "logout", "preferences", "expiry"])
def test_obsolete_reminders_are_not_replayed_after_restart(office, suppression):
    from office.notifications.delivery import deliver_pending

    runner, recipient, now, sessions = subscribed_office(office)
    run = post(runner, "/api/office/runs", {"duration_minutes": 15}).json()
    deliver_pending(sessions, now[0], lambda *args: 201)
    if suppression == "cancel":
        post(runner, f"/api/office/runs/{run['id']}/cancel", {"revision": run["revision"]})
    elif suppression == "logout":
        post(recipient, "/api/auth/logout")
    elif suppression == "preferences":
        post(
            recipient,
            "/api/notifications/preferences",
            {
                "new_runs": True,
                "closing_reminders": False,
                "joined_updates": True,
            },
            method="put",
        )
    now[0] += timedelta(minutes=16 if suppression == "expiry" else 13)
    sent = []
    for _ in range(2):
        deliver_pending(sessions, now[0], lambda *args: sent.append(args) or 201)
    assert sent == []


def test_failed_reminder_reschedules_after_extension_and_shortening(office):
    from office.notifications.delivery import deliver_pending

    runner, _, now, sessions = subscribed_office(office)
    run = post(runner, "/api/office/runs", {"duration_minutes": 15}).json()
    deliver_pending(sessions, now[0], lambda *args: 201)
    now[0] += timedelta(minutes=13)
    deliver_pending(sessions, now[0], lambda *args: 503)
    changed = post(
        runner,
        f"/api/office/runs/{run['id']}/deadline",
        {"revision": run["revision"], "duration_minutes": 10},
        method="put",
    ).json()
    deliver_pending(
        sessions, now[0], lambda *args: pytest.fail("extended reminder dispatched early")
    )
    post(
        runner,
        f"/api/office/runs/{run['id']}/deadline",
        {"revision": changed["revision"], "duration_minutes": 1},
        method="put",
    )
    sent = []
    deliver_pending(sessions, now[0], lambda *args: sent.append(args[1]) or 201)
    assert [p["title"] for p in sent] == ["Requests closing soon"]


def test_abandoned_reminder_claim_recovers_only_while_useful(office):
    from office.notifications.delivery import deliver_pending

    runner, _, now, sessions = subscribed_office(office)
    post(runner, "/api/office/runs", {"duration_minutes": 15})
    deliver_pending(sessions, now[0], lambda *args: 201)
    now[0] += timedelta(minutes=13)

    def crash(*args):
        raise KeyboardInterrupt()

    with pytest.raises(KeyboardInterrupt):
        deliver_pending(sessions, now[0], crash)
    sent = []
    deliver_pending(sessions, now[0], lambda *args: sent.append(args) or 503)
    assert sent == []
    now[0] += timedelta(seconds=61)
    deliver_pending(sessions, now[0], lambda *args: sent.append(args) or 503)
    assert len(sent) == 1
    now[0] += timedelta(minutes=2)
    deliver_pending(sessions, now[0], lambda *args: sent.append(args) or 201)
    assert len(sent) == 1
