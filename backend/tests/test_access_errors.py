"""Rejected sign-ins, access checks and colleague management answer with a sentence and a code."""

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from conftest import assert_rejected, sign_in, wait_for_blocked_request
from sqlalchemy import delete, update
from test_colleagues import create_colleague, mutate

from office.accounts.access import take_office_lock
from office.accounts.models import Account, Grant, LoginSession, Membership

SIGN_IN_AGAIN = (401, "sign_in_required", "Please sign in again.")
ACCESS_ENDED = (403, "office_access_ended", "Your office access is no longer available.")
TEMPORARY_EXPIRED = (
    403,
    "temporary_password_expired",
    "Temporary password expired. Ask an office administrator for help.",
)
PERSONAL_PASSWORD_REQUIRED = (
    403,
    "personal_password_required",
    "Choose a personal password before entering the office.",
)
ADMINISTRATOR_REQUIRED = (
    403,
    "administrator_required",
    "Only office administrators can manage colleagues.",
)


def test_reading_the_office_needs_a_current_session(office):
    client, now, _ = office
    assert_rejected(client.get("/api/office/home"), *SIGN_IN_AGAIN)
    assert sign_in(client).status_code == 200
    now[0] += timedelta(days=30)
    assert_rejected(client.get("/api/office/home"), *SIGN_IN_AGAIN)


def test_sign_in_says_why_it_was_rejected(office):
    client, _, sessions = office
    wrong = (401, "wrong_credentials", "Email or password is incorrect.")
    assert_rejected(sign_in(client, password="wrong password"), *wrong)
    assert_rejected(sign_in(client, email="unknown@example.com"), *wrong)
    with sessions.begin() as db:
        db.execute(update(Membership).values(active=False))
    assert_rejected(sign_in(client), *ACCESS_ENDED)
    with sessions.begin() as db:
        db.execute(update(Account).values(enabled=False))
    assert_rejected(sign_in(client), *wrong)


def test_an_ended_membership_or_account_loses_access(office):
    client, _, sessions = office
    assert sign_in(client).status_code == 200
    with sessions.begin() as db:
        db.execute(update(Membership).values(active=False))
    assert_rejected(client.get("/api/office/home"), *ACCESS_ENDED)
    with sessions.begin() as db:
        db.execute(update(Account).values(enabled=False))
    assert_rejected(client.get("/api/office/home"), *SIGN_IN_AGAIN)


def test_temporary_password_only_allows_choosing_a_personal_one(office):
    client, now, _ = office
    token = sign_in(client).json()["csrf_token"]
    temporary = create_colleague(client, token).json()["temporary_password"]
    token = sign_in(client, temporary, "new@example.com").json()["csrf_token"]
    assert_rejected(client.get("/api/office/home"), *PERSONAL_PASSWORD_REQUIRED)
    path = "/api/auth/setup-password"
    assert_rejected(
        mutate(client, token, path, {"password": temporary}),
        422,
        "temporary_password_reused",
        "Choose a personal password different from the temporary password.",
    )
    now[0] += timedelta(hours=24)
    assert_rejected(client.get("/api/auth/session"), *TEMPORARY_EXPIRED)
    assert_rejected(sign_in(client, temporary, "new@example.com"), *TEMPORARY_EXPIRED)


def test_password_setup_needs_a_temporary_password(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    response = mutate(
        client, token, "/api/auth/setup-password", {"password": "new synthetic password"}
    )
    assert_rejected(response, *SIGN_IN_AGAIN)


def test_rejected_password_changes_say_what_is_wrong(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    current = "synthetic password only"
    assert_rejected(
        mutate(
            client,
            token,
            "/api/account/password",
            {"current_password": "wrong", "password": "new synthetic password"},
        ),
        401,
        "current_password_incorrect",
        "Current password is incorrect.",
    )
    assert_rejected(
        mutate(
            client,
            token,
            "/api/account/password",
            {"current_password": current, "password": current},
        ),
        422,
        "password_unchanged",
        "Choose a different new password.",
    )
    assert client.get("/api/office/home").status_code == 200


@pytest.mark.parametrize(
    ("change", "rejection"),
    [
        (update(LoginSession).values(revoked_at=LoginSession.created_at), SIGN_IN_AGAIN),
        (update(Account).values(enabled=False), SIGN_IN_AGAIN),
        (update(Membership).values(active=False), ACCESS_ENDED),
        (
            update(Account).values(
                temporary_password_expires_at=datetime(2026, 11, 24, tzinfo=UTC)
            ),
            PERSONAL_PASSWORD_REQUIRED,
        ),
        (
            update(Account).values(
                temporary_password_expires_at=datetime(2026, 11, 23, tzinfo=UTC)
            ),
            TEMPORARY_EXPIRED,
        ),
    ],
)
def test_access_lost_while_waiting_for_the_office_lock(office, change, rejection):
    client, _, sessions = office
    token = sign_in(client).json()["csrf_token"]
    with sessions() as db, ThreadPoolExecutor(max_workers=1) as pool:
        take_office_lock(db)
        result = pool.submit(
            mutate, client, token, "/api/account/profile", {"display_name": "Renamed"}
        )
        wait_for_blocked_request(sessions)
        db.execute(change)
        db.commit()
        assert_rejected(result.result(timeout=10), *rejection)


def test_a_sign_in_that_expires_while_waiting_for_the_office_lock_is_refused(office):
    client, now, sessions = office
    token = sign_in(client).json()["csrf_token"]
    with ThreadPoolExecutor(max_workers=1) as pool:
        with sessions() as db:
            take_office_lock(db)
            result = pool.submit(
                mutate, client, token, "/api/account/profile", {"display_name": "Renamed"}
            )
            wait_for_blocked_request(sessions)
            now[0] += timedelta(days=30)
        assert_rejected(result.result(timeout=10), *SIGN_IN_AGAIN)


def test_a_permission_removed_while_waiting_for_the_office_lock_no_longer_counts(office):
    client, _, sessions = office
    token = sign_in(client).json()["csrf_token"]
    with ThreadPoolExecutor(max_workers=1) as pool:
        with sessions.begin() as db:
            take_office_lock(db)
            result = pool.submit(create_colleague, client, token)
            wait_for_blocked_request(sessions)
            db.execute(delete(Grant))
        assert_rejected(result.result(timeout=10), *ADMINISTRATOR_REQUIRED)


def test_a_visitor_who_is_not_signed_in_is_refused_without_waiting_for_the_office_lock(office):
    client, _, sessions = office
    token = client.get("/api/auth/csrf").json()["csrf_token"]
    with ThreadPoolExecutor(max_workers=1) as pool, sessions() as db:
        take_office_lock(db)
        result = pool.submit(
            mutate, client, token, "/api/account/profile", {"display_name": "Renamed"}
        )
        assert_rejected(result.result(timeout=10), *SIGN_IN_AGAIN)


def test_the_security_cookie_is_checked_after_the_sign_in_and_before_the_membership(office):
    client, _, sessions = office
    sign_in(client)
    session = client.cookies["__Host-office_session"]
    client.cookies.clear()
    # The cookie and header match each other, but not the sign-in.
    client.cookies.update({"__Host-office_session": session, "__Host-office_csrf": "forged"})

    def rename():
        return mutate(client, "forged", "/api/account/profile", {"display_name": "Renamed"})

    with sessions.begin() as db:
        db.execute(update(Membership).values(active=False))
    assert_rejected(rename(), 403, "csrf_rejected", "Refresh the page and try again.")
    with sessions.begin() as db:
        db.execute(update(LoginSession).values(revoked_at=LoginSession.created_at))
    assert_rejected(rename(), *SIGN_IN_AGAIN)


def test_managing_colleagues_needs_an_administrator(office, colleague):
    response = colleague.get("/api/office/colleagues")
    assert_rejected(response, *ADMINISTRATOR_REQUIRED)


@pytest.mark.parametrize(
    ("action", "values"),
    [
        ("permissions", {"is_menu_maintainer": True}),
        ("delete", {"request_confirmed": True}),
        ("restore", {}),
        ("reset-credentials", {}),
    ],
)
def test_managing_an_unknown_colleague_is_not_found(office, action, values):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    response = mutate(client, token, f"/api/office/colleagues/{uuid4()}/{action}", values)
    assert_rejected(response, 404, "colleague_not_found", "Colleague not found.")


def test_rejected_colleague_changes_say_what_is_wrong(office):
    client, _, _ = office
    identity = sign_in(client).json()
    token = identity["csrf_token"]
    own_path = f"/api/office/colleagues/{identity['account']['id']}"
    assert_rejected(
        mutate(client, token, f"/api/office/colleagues/{uuid4()}/remove", {}),
        404,
        "active_membership_not_found",
        "Active office membership not found.",
    )
    last_administrator = (
        409,
        "last_administrator",
        "Keep at least one office administrator.",
    )
    demote = {"is_administrator": False}
    assert_rejected(mutate(client, token, f"{own_path}/permissions", demote), *last_administrator)
    assert_rejected(mutate(client, token, "/api/office/membership/leave", {}), *last_administrator)
    assert_rejected(
        mutate(client, token, f"{own_path}/delete", {"request_confirmed": False}),
        422,
        "deletion_not_confirmed",
        "Confirm the account holder requested deletion.",
    )


def test_an_email_belongs_to_one_colleague(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    colleague = create_colleague(client, token).json()["colleague"]["id"]
    taken = (409, "email_taken", "That email is already in use.")
    assert_rejected(create_colleague(client, token), *taken)
    reset = f"/api/office/colleagues/{colleague}/reset-credentials"
    assert_rejected(mutate(client, token, reset, {"email": "colleague@example.com"}), *taken)
