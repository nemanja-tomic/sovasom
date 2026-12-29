"""Rejected input answers with the messages we wrote for people and never repeats the values."""

import json
from uuid import uuid4

import pytest
from conftest import BOOTSTRAP, sign_in
from pydantic import BaseModel, EmailStr, Field, ValidationError, field_validator
from test_colleagues import mutate
from test_push import device, post
from test_requests import prepare, submitted

from office.error_responses import invalid_input_response

GENERAL = "Check the supplied values."
COLLEAGUES = "/api/office/colleagues"


def assert_invalid(response, detail, *fields):
    assert response.status_code == 422
    assert response.json() == {
        "detail": detail,
        "code": "invalid_input",
        "fields": [{"field": field, "message": message} for field, message in fields],
    }


def test_an_invalid_email_says_what_to_enter(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    values = {"email": "ana@office", "display_name": "Ana"}
    assert_invalid(
        mutate(client, token, COLLEAGUES, values),
        "Enter a valid email.",
        ("email", "Enter a valid email."),
    )


def test_a_message_of_the_library_shows_the_general_sentence(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    values = {"current_password": "synthetic password only", "password": "short"}
    assert_invalid(
        mutate(client, token, "/api/account/password", values),
        GENERAL,
        ("password", "String should have at least 12 characters"),
    )


class Snack(BaseModel):
    sweet: str = Field(max_length=100)
    savoury: str
    drink: str = Field(default="Tea.", max_length=5)
    email: EmailStr = "snack@example.com"

    @field_validator("sweet", "savoury", "drink")
    @classmethod
    def ends_with_a_stop(cls, value):
        if not value.endswith("."):
            raise ValueError("End with a stop.")
        if value == ".":
            raise ValueError("Name a snack.")
        return value


@pytest.mark.parametrize(
    ("values", "detail"),
    [
        ({"sweet": "Cake", "savoury": "Roll"}, "End with a stop."),
        ({"sweet": "Cake", "savoury": "."}, "End with a stop. Name a snack."),
        ({"sweet": "Cake", "savoury": "Roll.", "drink": "Coffee."}, "End with a stop."),
        ({"sweet": "Cake."}, GENERAL),
        # Pydantic gives its own email message the type it uses for our validators.
        ({"sweet": "Cake.", "savoury": "Roll.", "email": "snack"}, GENERAL),
    ],
    ids=["repeated", "two messages", "ours and the library's", "missing", "library's email"],
)
def test_detail_holds_each_of_our_messages_once(values, detail):
    with pytest.raises(ValidationError) as rejected:
        Snack.model_validate(values)
    response = invalid_input_response(rejected.value.errors())
    assert response.status_code == 422
    assert json.loads(bytes(response.body))["detail"] == detail


def test_a_coffee_item_without_its_prices_says_what_to_supply(office):
    client, _, headers, _, _ = prepare(office)
    response = client.post(
        "/api/office/menus/coffee/items",
        headers=headers,
        json={"name": "Flat white", "kind": "coffee", "price": "200.00"},
    )
    # The rule covers several fields, so no single one is named.
    message = "Supply the prices for this item kind."
    assert_invalid(response, message, ("", message))


@pytest.mark.parametrize("name", ["", "   "])
def test_a_blank_item_name_says_what_to_enter(office, name):
    client, _, headers, _, _ = prepare(office)
    response = client.post(
        "/api/office/menus/bakery/items",
        headers=headers,
        json={"name": name, "kind": "other", "price": "120.00"},
    )
    message = "Enter an item name."
    assert_invalid(response, message, ("name", message))


def test_a_rejected_line_in_a_request_edit_is_located_in_each_line_variant(office):
    client, _, headers, _, path, saved = submitted(office)
    lines = [{"line_id": saved["lines"][0]["id"], "quantity": 0}]
    response = client.put(
        f"{path}/{saved['id']}",
        headers=headers,
        json={"revision": saved["revision"], "lines": lines},
    )
    too_few = "Input should be greater than or equal to 1"
    assert_invalid(
        response,
        GENERAL,
        ("lines.0.SavedLineInput.quantity", too_few),
        ("lines.0.LineInput.quantity", too_few),
        ("lines.0.LineInput.item_id", "Field required"),
        ("lines.0.LineInput.line_id", "Extra inputs are not permitted"),
    )


def test_a_rejected_query_parameter_is_named_without_its_source(office):
    client, _, headers, _, path, saved = submitted(office)
    response = client.delete(f"{path}/{saved['id']}", headers=headers, params={"revision": 0})
    assert_invalid(response, GENERAL, ("revision", "Input should be greater than or equal to 1"))


def test_malformed_json_shows_the_general_sentence(office):
    client, _, headers, _, _ = prepare(office)
    response = client.post(
        "/api/office/runs",
        headers=headers | {"Content-Type": "application/json"},
        content='{"duration_minutes": oops}',
    )
    # The parser reports the position where it stopped instead of a field.
    assert_invalid(response, GENERAL, ("21", "JSON decode error"))


@pytest.mark.parametrize("name", ["", "   "])
def test_a_blank_display_name_says_what_to_enter(office, name):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    message = "Enter a display name."
    renamed = mutate(client, token, "/api/account/profile", {"display_name": name})
    assert_invalid(renamed, message, ("display_name", message))
    added = mutate(client, token, COLLEAGUES, {"email": "ana@example.com", "display_name": name})
    assert_invalid(added, message, ("display_name", message))
    account = client.get("/api/auth/session").json()["account"]
    assert account["display_name"] == BOOTSTRAP["display_name"]


def test_a_saved_display_name_is_trimmed(office):
    client, _, _ = office
    token = sign_in(client).json()["csrf_token"]
    renamed = mutate(client, token, "/api/account/profile", {"display_name": "  Ana  "})
    assert renamed.json()["display_name"] == "Ana"


@pytest.mark.parametrize("key", ["p256dh", "auth"])
def test_a_push_key_of_the_wrong_length_is_rejected(office, key):
    client, _, _ = office
    assert sign_in(client).status_code == 200
    push = device()
    # Valid base64 for three bytes; the browser's keys are 65 and 16 bytes long.
    push["keys"][key] = "AAAA"
    message = "The browser sent an invalid subscription key."
    response = post(client, "/api/notifications/device", push, method="put")
    assert_invalid(response, message, (f"keys.{key}", message))


def test_rejected_values_stay_out_of_the_response_and_the_logs(office, json_logs):
    client, _, headers, item, path = prepare(office)
    secret = "zq-secret"
    push = device()
    rejected = [
        ("post", "/api/account/password", {"current_password": secret * 200, "password": secret}),
        ("post", "/api/auth/setup-password", {"password": secret}),
        ("post", "/api/auth/setup-password", secret),
        ("post", COLLEAGUES, {"email": secret, "display_name": secret * 20}),
        ("post", COLLEAGUES, {"email": "ana@example.com", "display_name": [secret]}),
        ("post", "/api/office/menus/coffee/items", {"name": secret, "kind": secret}),
        ("post", "/api/office/menus/coffee/items", {"name": secret, "kind": "coffee"}),
        ("post", "/api/office/runs", {"duration_minutes": secret}),
        ("post", path, {"lines": [{"item_id": item["id"], "quantity": 1, "note": secret * 60}]}),
        ("put", "/api/notifications/device", push | {"endpoint": f"https://{secret}.example"}),
        # The URL parser's own message quotes the port.
        (
            "put",
            "/api/notifications/device",
            push | {"endpoint": f"https://web.push.apple.com:{secret}/device"},
        ),
        ("put", "/api/notifications/device", push | {"endpoint": f"https://[{secret}]/device"}),
        ("put", "/api/notifications/device", push | {"keys": {"p256dh": secret, "auth": secret}}),
    ]
    for method, target, values in rejected:
        response = post(client, target, values, method=method)
        assert (response.status_code, response.json()["code"]) == (422, "invalid_input"), target
        assert secret not in response.text
    malformed = client.post(
        "/api/auth/setup-password",
        headers=headers | {"Content-Type": "application/json"},
        content=f'{{"password": "{secret}" oops',
    )
    assert malformed.status_code == 422
    assert secret not in malformed.text
    logged = json_logs.text()
    assert "/api/auth/setup-password" in logged
    assert secret not in logged


def test_an_invalid_identifier_is_not_quoted(office):
    client, _, headers, _, _ = prepare(office)
    response = client.post(
        f"/api/office/menus/coffee/items/{str(uuid4())[:-1]}z",
        headers=headers,
        json={"name": "Espresso", "kind": "other", "price": "1.00"},
    )
    assert_invalid(response, GENERAL, ("path.item_id", "Input should be a valid UUID"))
