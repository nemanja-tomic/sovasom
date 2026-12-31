import io
import json
import logging
import os
import subprocess
import sys
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

PUBLIC_ORIGIN = "https://testserver"
BOOTSTRAP = {
    "email": "colleague@example.com",
    "display_name": "Test colleague",
    "password": "synthetic password only",
}


@pytest.fixture(autouse=True)
def isolated_logging():
    """Undo logging setup done by entry points that tests run in-process."""
    names = ("", "uvicorn", "uvicorn.error", "uvicorn.access")
    loggers = [logging.getLogger(name) for name in names]
    saved = [(item, item.handlers[:], item.level, item.propagate) for item in loggers]
    yield
    for item, handlers, level, propagate in saved:
        item.handlers[:] = handlers
        item.setLevel(level)
        item.propagate = propagate


def json_lines(text: str) -> list[dict]:
    return [json.loads(line) for line in text.splitlines()]


class JsonLogs:
    def __init__(self):
        self.stream = io.StringIO()

    def lines(self) -> list[dict]:
        return json_lines(self.stream.getvalue())

    def events(self, event: str) -> list[dict]:
        return [line for line in self.lines() if line["event"] == event]

    def text(self) -> str:
        """Every logged value, decoded, so a substring check sees what a reader of the log sees."""
        return json.dumps(self.lines(), ensure_ascii=False)


@pytest.fixture
def json_logs():
    from office.logs import JsonFormatter

    logs = JsonLogs()
    handler = logging.StreamHandler(logs.stream)
    handler.setFormatter(JsonFormatter())
    # The test client's own request lines are not server output.
    handler.addFilter(lambda record: not record.name.startswith("httpx"))
    root = logging.getLogger()
    root.addHandler(handler)
    root.setLevel(logging.INFO)
    yield logs
    root.removeHandler(handler)


@pytest.fixture(scope="session")
def database_server():
    # Never reset a developer/production database. Each test owns a new database.
    server_url = os.environ.get("TEST_DATABASE_URL")
    if not server_url:
        pytest.fail("TEST_DATABASE_URL must point to the isolated test PostgreSQL server")
    admin = create_engine(server_url, isolation_level="AUTOCOMMIT")
    created = []

    def create(template=None):
        name = "office_test_" + uuid.uuid4().hex
        clone = f' TEMPLATE "{template}"' if template else ""
        with admin.connect() as connection:
            connection.execute(text(f'CREATE DATABASE "{name}"{clone}'))
        created.append(name)
        return name, make_url(server_url).set(database=name).render_as_string(hide_password=False)

    def drop(name):
        with admin.connect() as connection:
            connection.execute(text(f'DROP DATABASE "{name}" WITH (FORCE)'))
        created.remove(name)

    yield create, drop
    for name in list(created):
        drop(name)
    admin.dispose()


@pytest.fixture(scope="session")
def office_template(database_server):
    """Migrate and bootstrap once; office tests clone the result instead of rerunning setup."""
    create, _ = database_server
    name, url = create()
    result = subprocess.run(
        [Path(sys.executable).with_name("office-setup"), "--stdin"],
        env={**os.environ, "DATABASE_URL": url, "PUBLIC_ORIGIN": PUBLIC_ORIGIN},
        input=json.dumps(BOOTSTRAP),
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr
    return name


@pytest.fixture
def database_url(request, database_server):
    # Office tests get a clone of the set-up template; every other test gets an empty database.
    create, drop = database_server
    template = (
        request.getfixturevalue("office_template") if "office" in request.fixturenames else None
    )
    name, url = create(template)
    yield url
    drop(name)


@pytest.fixture
def office(database_url):
    from office.app import create_app
    from office.config import Settings

    now = [datetime(2026, 11, 23, 9, 0, tzinfo=UTC)]
    settings = Settings(_env_file=None, database_url=database_url, public_origin=PUBLIC_ORIGIN)
    app = create_app(settings, clock=lambda: now[0])
    with TestClient(app, base_url=PUBLIC_ORIGIN) as client:
        yield client, now, app.state.sessions


@pytest.fixture
def db(database_server, office_template):
    """A session on an office with one administrator, without HTTP."""
    from office.runtime import build_engine

    create, drop = database_server
    name, url = create(office_template)
    engine = build_engine(url)
    with Session(engine) as session:
        yield session
    engine.dispose()
    drop(name)


def sign_in(client, password="synthetic password only", email="colleague@example.com"):
    token = client.get("/api/auth/csrf").json()["csrf_token"]
    return client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
        headers={"Origin": PUBLIC_ORIGIN, "X-CSRF-Token": token},
    )


def headers_for(client):
    return {
        "Origin": PUBLIC_ORIGIN,
        "X-CSRF-Token": client.cookies.get("__Host-office_csrf"),
    }


@pytest.fixture
def colleague(office):
    admin, _, _ = office
    with TestClient(admin.app, base_url=PUBLIC_ORIGIN) as member:
        assert sign_in(admin).status_code == 200
        created = admin.post(
            "/api/office/colleagues",
            headers=headers_for(admin),
            json={"email": "member@example.com", "display_name": "Sample member"},
        )
        assert created.status_code == 201
        assert (
            sign_in(member, created.json()["temporary_password"], "member@example.com").status_code
            == 200
        )
        assert (
            member.post(
                "/api/auth/setup-password",
                headers=headers_for(member),
                json={"password": "synthetic member password"},
            ).status_code
            == 204
        )
        assert sign_in(member, "synthetic member password", "member@example.com").status_code == 200
        yield member


def assert_rejected(response, status, code, detail):
    assert response.status_code == status
    assert response.json() == {"detail": detail, "code": code}


def wait_for_blocked_request(sessions, count=1):
    """Return once this many requests or workers wait for a lock."""
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity"
        " WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    with sessions() as watcher:
        for _ in range(100):
            if watcher.scalar(waiting) >= count:
                return
            watcher.rollback()
            time.sleep(0.05)
    pytest.fail(f"Fewer than {count} waited for a lock")


@pytest.fixture
def vapid_setup():
    """Fictional P-256 pair; never usable as operator configuration."""
    import base64

    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    key = ec.derive_private_key(12345, ec.SECP256R1())
    public = key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )

    def encode(value):
        return base64.urlsafe_b64encode(value).decode().rstrip("=")

    return {
        "vapid_public_key": encode(public),
        "vapid_private_key": encode((12345).to_bytes(32, "big")),
        "vapid_subject": "mailto:push@example.com",
    }
