"""Each request gets an ID in its response header and on its log lines, and one access line."""

import re
import uuid

import pytest
from conftest import PUBLIC_ORIGIN
from fastapi.testclient import TestClient

from office.app import create_app
from office.config import Settings

GENERATED = re.compile(r"[0-9a-f]{32}")


@pytest.fixture
def app(database_url):
    return create_app(
        Settings(_env_file=None, database_url=database_url, public_origin=PUBLIC_ORIGIN)
    )


@pytest.fixture
def client(app):
    with TestClient(app, base_url=PUBLIC_ORIGIN) as client:
        yield client


def test_request_without_an_id_gets_a_generated_one(client, json_logs):
    response = client.get("/api/health")

    assert GENERATED.fullmatch(response.headers["x-request-id"])
    (access,) = json_logs.events("request")
    assert access["request_id"] == response.headers["x-request-id"]


def test_well_formed_incoming_request_id_is_kept(client, json_logs):
    incoming = str(uuid.uuid4())

    response = client.get("/api/health", headers={"X-Request-ID": incoming})

    assert response.headers["x-request-id"] == incoming
    (access,) = json_logs.events("request")
    assert access["request_id"] == incoming


@pytest.mark.parametrize("incoming", ["", "has spaces", "semi;colon", "x" * 129])
def test_malformed_incoming_request_id_is_replaced(client, incoming):
    response = client.get("/api/health", headers={"X-Request-ID": incoming})

    assert GENERATED.fullmatch(response.headers["x-request-id"])


def test_csrf_rejection_carries_the_request_id(client):
    response = client.post("/api/auth/login", json={}, headers={"X-Request-ID": "trace-1"})

    assert response.status_code == 403
    assert response.headers["x-request-id"] == "trace-1"
    assert response.json() == {
        "detail": "Refresh the page and try again.",
        "code": "csrf_rejected",
    }


def test_access_line_records_the_route_template_status_and_duration(client, json_logs):
    run_id = uuid.uuid4()

    response = client.get(f"/api/office/runs/{run_id}")

    (access,) = json_logs.events("request")
    duration = access.pop("duration_ms")
    assert isinstance(duration, int | float)
    assert duration >= 0
    assert access == {
        "time": access["time"],
        "level": "INFO",
        "logger": "office.request_log",
        "event": "request",
        "request_id": response.headers["x-request-id"],
        "method": "GET",
        "route": "/api/office/runs/{run_id}",
        "status": response.status_code,
    }
    assert str(run_id) not in json_logs.text()


def test_access_line_marks_unmatched_routes(client, json_logs):
    client.get("/api/no/such/route/colleague@example.com")

    (access,) = json_logs.events("request")
    assert access["route"] == "<unmatched>"
    assert access["status"] == 404
    assert "colleague@example.com" not in json_logs.text()


def test_request_rejected_before_routing_is_logged_as_unmatched(client, json_logs):
    client.post("/api/auth/login", json={})

    (access,) = json_logs.events("request")
    assert access["route"] == "<unmatched>"
    assert access["status"] == 403


def test_unhandled_exception_returns_json_500_and_logs_one_error(client, json_logs):
    @client.app.get("/api/test/failure")
    def fail():
        raise RuntimeError("synthetic failure")

    response = client.get("/api/test/failure")

    assert response.status_code == 500
    assert response.json() == {
        "detail": "Could not reach the office. Try again.",
        "code": "server_error",
    }
    assert response.headers["cache-control"] == "no-store"
    request = response.headers["x-request-id"]
    (error,) = [line for line in json_logs.lines() if line["level"] == "ERROR"]
    assert error["request_id"] == request
    assert error["event"] == "unhandled exception"
    assert error["exception"].endswith("RuntimeError")
    (access,) = json_logs.events("request")
    assert access["status"] == 500
    assert access["route"] == "/api/test/failure"


def test_app_logs_its_startup_and_shutdown(app, json_logs):
    with TestClient(app, base_url=PUBLIC_ORIGIN):
        assert [line["event"] for line in json_logs.lines()] == ["app started"]

    assert [line["event"] for line in json_logs.lines()] == ["app started", "app stopped"]
    assert {line["logger"] for line in json_logs.lines()} == {"office.app"}
