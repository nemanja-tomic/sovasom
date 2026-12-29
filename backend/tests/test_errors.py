import importlib
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from conftest import PUBLIC_ORIGIN, assert_rejected, headers_for, sign_in, wait_for_blocked_request
from test_requests import prepare, submitted

import office.app
from office.error_responses import WebErrorCode, domain_error_response
from office.errors import (
    Conflict,
    DomainError,
    Forbidden,
    Invalid,
    NotFound,
    Unauthenticated,
    Unavailable,
)
from office.runs.models import Run

CATEGORIES = {
    Unauthenticated: 401,
    Forbidden: 403,
    NotFound: 404,
    Conflict: 409,
    Invalid: 422,
    Unavailable: 503,
}

# The frontend reacts to these codes. When a code changes here, search frontend/src for the old one.
CODES = [
    "active_membership_not_found",
    "administrator_required",
    "coffee_choice_mismatch",
    "coffee_outside_coffee_shop",
    "colleague_not_found",
    "csrf_rejected",
    "current_password_incorrect",
    "deletion_not_confirmed",
    "email_taken",
    "favourites_invalid",
    "favourites_permission_required",
    "history_cursor_incomplete",
    "history_permission_required",
    "invalid_input",
    "item_unavailable",
    "last_administrator",
    "menu_changed",
    "menu_item_not_found",
    "menu_maintainer_required",
    "notifications_not_configured",
    "office_access_ended",
    "office_access_unavailable",
    "password_unchanged",
    "personal_password_required",
    "request_already_submitted",
    "request_changed",
    "request_line_not_found",
    "requests_closed",
    "requests_still_open",
    "run_already_active",
    "run_changed",
    "run_ended",
    "run_not_found",
    "runner_or_administrator_required",
    "runner_required",
    "saved_line_invalid",
    "server_error",
    "sign_in_required",
    "subscription_in_use",
    "temporary_password_expired",
    "temporary_password_reused",
    "unavailable_quantity_too_high",
    "unavailable_selection_increased",
    "wrong_credentials",
]


def office_error_modules():
    package = Path(office.app.__file__).parent
    return [
        ".".join(("office", *path.relative_to(package).with_suffix("").parts))
        for path in sorted(package.rglob("errors.py"))
    ]


def subclasses(parent):
    for child in parent.__subclasses__():
        yield child
        yield from subclasses(child)


def test_every_error_code_is_listed():
    for module in office_error_modules():
        importlib.import_module(module)
    codes = [
        error.code
        for error in subclasses(DomainError)
        if error not in CATEGORIES and error.__module__.startswith("office.")
    ]
    assert sorted([*codes, *WebErrorCode]) == CODES


def test_domain_errors_do_not_import_fastapi():
    modules = office_error_modules()
    assert "office.errors" in modules
    result = subprocess.run(
        [
            sys.executable,
            "-c",
            f"import sys, {', '.join(modules)}; print('fastapi' in sys.modules)",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout.strip() == "False"


@pytest.mark.parametrize(("category", "status"), CATEGORIES.items())
def test_category_decides_the_status_and_the_class_name_the_code(category, status):
    class TeaPotEmpty(category):
        message = "Fill the tea pot."

    response = domain_error_response(TeaPotEmpty())
    assert response.status_code == status
    assert json.loads(bytes(response.body)) == {
        "detail": "Fill the tea pot.",
        "code": "tea_pot_empty",
    }


def close(client, headers, run_path):
    revision = client.get("/api/office/runs/active").json()["revision"]
    response = client.post(f"{run_path}/close", headers=headers, json={"revision": revision})
    assert response.status_code == 200
    return response.json()


def test_stale_run_action_answers_with_a_sentence_and_a_code(office):
    client, _, headers, _, request_path = prepare(office)
    path = request_path.removesuffix("/request")
    response = client.post(f"{path}/close", headers=headers, json={"revision": 99})
    assert_rejected(
        response, 409, "run_changed", "This run changed. Review the latest state and try again."
    )
    assert response.headers["Cache-Control"] == "no-store"


def test_unknown_run_is_not_found(office):
    client, _, headers, _, _ = prepare(office)
    path = f"/api/office/runs/{uuid4()}"
    for response in (
        client.get(path),
        client.post(f"{path}/close", headers=headers, json={"revision": 1}),
    ):
        assert_rejected(response, 404, "run_not_found", "This run could not be found.")


def test_colleagues_cannot_take_runner_actions_or_browse_history(office, colleague):
    _, _, _, _, request_path = prepare(office)
    path = request_path.removesuffix("/request")
    headers = headers_for(colleague)
    assert_rejected(
        colleague.post(f"{path}/close", headers=headers, json={"revision": 1}),
        403,
        "runner_required",
        "Only the runner can take this action.",
    )
    assert_rejected(
        colleague.post(f"{path}/cancel", headers=headers, json={"revision": 1}),
        403,
        "runner_or_administrator_required",
        "Only the runner or an office administrator can take this action.",
    )
    assert_rejected(
        colleague.get("/api/office/runs/history"),
        403,
        "history_permission_required",
        "Only office administrators can browse run history.",
    )


def test_history_needs_both_cursor_fields(office):
    client, _, _, _, _ = prepare(office)
    assert_rejected(
        client.get("/api/office/runs/history", params={"before_id": str(uuid4())}),
        422,
        "history_cursor_incomplete",
        "Both history cursor fields are required.",
    )


ALREADY_ACTIVE = "A colleague already announced the active run. The latest run is shown below."


def test_announcing_while_a_run_is_active_conflicts(office):
    client, _, headers, _, _ = prepare(office)
    response = client.post("/api/office/runs", headers=headers, json={"duration_minutes": 5})
    assert_rejected(response, 409, "run_already_active", ALREADY_ACTIVE)


def test_announcement_that_breaks_the_database_rule_gives_the_same_conflict(office):
    client, now, headers, _, request_path = prepare(office)
    run_path = request_path.removesuffix("/request")
    # Closing a run nobody requested from ends it, so the office has no active run.
    assert close(client, headers, run_path)["status"] == "cancelled"
    sessions = client.app.state.sessions
    with sessions() as competitor, ThreadPoolExecutor(max_workers=1) as pool:
        # Uncommitted, so the announcement's own check cannot see it.
        competitor.add(
            Run(
                runner_id=None,
                title="A competing run",
                status="accepting",
                created_at=now[0],
                closes_at=now[0] + timedelta(minutes=15),
                duration_minutes=15,
            )
        )
        competitor.flush()
        announcement = pool.submit(
            client.post, "/api/office/runs", headers=headers, json={"duration_minutes": 5}
        )
        wait_for_blocked_request(sessions)
        competitor.commit()
        assert_rejected(announcement.result(), 409, "run_already_active", ALREADY_ACTIVE)


def test_run_actions_out_of_order_say_what_is_wrong(office):
    client, _, headers, _, request_path, saved = submitted(office)
    path = request_path.removesuffix("/request")
    active = client.get("/api/office/runs/active").json()
    assert_rejected(
        client.post(f"{path}/collect", headers=headers, json={"revision": active["revision"]}),
        409,
        "requests_still_open",
        "Close requests before marking the run collected.",
    )
    revision = {"revision": close(client, headers, path)["revision"]}
    assert_rejected(
        client.put(f"{path}/deadline", headers=headers, json=revision | {"duration_minutes": 5}),
        409,
        "requests_closed",
        "Requests are closed for this run.",
    )
    lines = f"{path}/requests/{saved['id']}/lines"
    assert_rejected(
        client.put(
            f"{lines}/{uuid4()}/unavailable", headers=headers, json=revision | {"quantity": 1}
        ),
        404,
        "request_line_not_found",
        "This request line could not be found.",
    )
    assert_rejected(
        client.put(
            f"{lines}/{saved['lines'][0]['id']}/unavailable",
            headers=headers,
            json=revision | {"quantity": 2},
        ),
        422,
        "unavailable_quantity_too_high",
        "Unavailable quantity cannot exceed the requested quantity.",
    )
    assert client.post(f"{path}/collect", headers=headers, json=revision).status_code == 200
    assert_rejected(
        client.post(f"{path}/cancel", headers=headers, json=revision),
        409,
        "run_ended",
        "This run has already ended. Refresh to see the latest state.",
    )


def test_changing_a_request_after_requests_close_conflicts(office):
    client, _, headers, item, request_path, saved = submitted(office)
    close(client, headers, request_path.removesuffix("/request"))
    line = {"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}
    target = f"{request_path}/{saved['id']}"
    revision = {"revision": saved["revision"]}
    for response in (
        client.post(request_path, headers=headers, json={"lines": [line]}),
        client.put(target, headers=headers, json=revision | {"lines": [line]}),
        client.delete(target, headers=headers, params=revision),
    ):
        assert_rejected(response, 409, "requests_closed", "Requests are closed for this run.")
        assert "X-Error-Code" not in response.headers


def test_rejected_request_changes_say_what_is_wrong(office):
    client, _, headers, item, path, saved = submitted(office)
    line = {"item_id": item["id"], "quantity": 1, "coffee_choice": "blend"}
    saved_line = {"line_id": saved["lines"][0]["id"], "quantity": 1}
    target = f"{path}/{saved['id']}"

    def edit(*lines, revision=saved["revision"]):
        return client.put(
            target, headers=headers, json={"revision": revision, "lines": list(lines)}
        )

    assert_rejected(
        client.post(path, headers=headers, json={"lines": [line]}),
        409,
        "request_already_submitted",
        "You already submitted a request. Review the latest request.",
    )
    assert_rejected(
        edit(saved_line, revision=99),
        409,
        "request_changed",
        "Your submitted request changed. Review the latest request.",
    )
    assert_rejected(
        edit(line | {"coffee_choice": None}),
        422,
        "coffee_choice_mismatch",
        "Choose Blend or Specialty only for coffee items.",
    )
    assert_rejected(
        edit(saved_line, saved_line),
        422,
        "saved_line_invalid",
        "Each saved line must belong to your request and appear once.",
    )

    retired = client.post(
        f"/api/office/menus/coffee/items/{item['id']}",
        headers=headers,
        json={
            "name": "Espresso",
            "kind": "coffee",
            "blend_price": "120.00",
            "specialty_price": "180.00",
            "retired": True,
        },
    )
    assert retired.status_code == 200
    assert_rejected(
        edit(saved_line, line),
        409,
        "item_unavailable",
        "An item is unavailable. Review the current menus.",
    )
    assert_rejected(
        edit(saved_line | {"quantity": 2}),
        409,
        "unavailable_selection_increased",
        "An unavailable selection cannot be increased.",
    )
    assert client.get(path).json()["revision"] == saved["revision"]


REFRESH = "Refresh the page and try again."


def test_csrf_rejections_carry_a_code_before_and_after_the_session_is_read(office):
    client, _, _ = office
    assert sign_in(client).status_code == 200
    rejected = client.post("/api/auth/logout", headers={"Origin": PUBLIC_ORIGIN})
    assert_rejected(rejected, 403, "csrf_rejected", REFRESH)
    # The cookie and header match each other, but not the session.
    session = client.cookies.get("__Host-office_session")
    client.cookies.clear()
    client.cookies.update({"__Host-office_session": session, "__Host-office_csrf": "forged"})
    rejected = client.post(
        "/api/auth/logout", headers={"Origin": PUBLIC_ORIGIN, "X-CSRF-Token": "forged"}
    )
    assert_rejected(rejected, 403, "csrf_rejected", REFRESH)


def test_the_router_answers_unknown_paths_and_methods_without_a_code(office):
    client, _, headers, _, _ = prepare(office)
    unknown = client.get("/api/no/such/route")
    assert (unknown.status_code, unknown.json()) == (404, {"detail": "Not Found"})
    wrong_method = client.delete("/api/office/runs", headers=headers)
    assert (wrong_method.status_code, wrong_method.json()) == (
        405,
        {"detail": "Method Not Allowed"},
    )
