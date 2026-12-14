import json
import os
import subprocess
import sys
import uuid
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

BOOTSTRAP = {
    "email": "colleague@example.com",
    "display_name": "Test colleague",
    "password": "synthetic password only",
}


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
        [sys.executable, "-m", "office.setup", "--stdin"],
        env={**os.environ, "DATABASE_URL": url, "PYTHONPATH": "backend"},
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
    app = create_app(Settings(_env_file=None, database_url=database_url), clock=lambda: now[0])
    with TestClient(app, base_url="https://testserver") as client:
        yield client, now, app.state.sessions


def sign_in(client, password="synthetic password only", email="colleague@example.com"):
    token = client.get("/api/auth/csrf").json()["csrf_token"]
    return client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
        headers={"Origin": "https://testserver", "X-CSRF-Token": token},
    )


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
