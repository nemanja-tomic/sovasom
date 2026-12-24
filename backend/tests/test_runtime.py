"""Every process closes its database connections when it stops, including on failure paths."""

import io
import json
import os
import signal
import sys
import time
import uuid

import pytest
from conftest import PUBLIC_ORIGIN, json_lines
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from office import heartbeat, recover_administrator, setup
from office.app import create_app
from office.config import Settings
from office.notifications import recording
from office.runs import worker


@pytest.fixture
def open_connections():
    """Return a function that counts connections to a test database once they settle."""
    server = create_engine(os.environ["TEST_DATABASE_URL"])

    def count(database_url):
        name = make_url(database_url).database
        # Postgres removes a backend shortly after its client closes the socket.
        deadline = time.monotonic() + 5
        while True:
            with server.connect() as connection:
                remaining = connection.scalar(
                    text("SELECT count(*) FROM pg_stat_activity WHERE datname = :name"),
                    {"name": name},
                )
            if remaining == 0 or time.monotonic() > deadline:
                return remaining
            time.sleep(0.05)

    yield count
    server.dispose()


@pytest.fixture
def office_database_url(database_server, office_template):
    """A set-up office database that no test client holds connections to."""
    create, drop = database_server
    name, url = create(office_template)
    yield url
    drop(name)


def test_app_shutdown_closes_its_database_connections(database_url, open_connections):
    app = create_app(
        Settings(_env_file=None, database_url=database_url, public_origin=PUBLIC_ORIGIN)
    )
    with TestClient(app, base_url="https://testserver") as client:
        assert client.get("/api/health").json() == {"status": "ok"}
    assert open_connections(database_url) == 0


def test_failed_setup_closes_its_database_connections(database_url, open_connections, monkeypatch):
    invalid = {"email": "setup@example.com", "display_name": "Setup", "password": "short"}
    monkeypatch.setenv("DATABASE_URL", database_url)
    monkeypatch.setenv("PUBLIC_ORIGIN", PUBLIC_ORIGIN)
    monkeypatch.setattr(sys, "argv", ["office-setup", "--stdin"])
    monkeypatch.setattr(sys, "stdin", io.StringIO(json.dumps(invalid)))
    with pytest.raises(SystemExit) as exit_info:
        setup.main()
    assert exit_info.value.code == 1
    assert open_connections(database_url) == 0


def test_failed_recovery_closes_its_database_connections(
    database_url, open_connections, monkeypatch, tmp_path
):
    # An empty database has no installation, so recovery fails after connecting.
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("DATABASE_URL", database_url)
    monkeypatch.setenv("PUBLIC_ORIGIN", PUBLIC_ORIGIN)
    monkeypatch.setattr(sys, "argv", ["office-recover-admin", "--email", "admin@example.com"])
    with pytest.raises(SystemExit) as exit_info:
        recover_administrator.main()
    assert exit_info.value.code == 1
    assert open_connections(database_url) == 0


WORKERS = [
    pytest.param(worker.main, [], "office-worker", id="office-worker"),
    pytest.param(
        recording.main,
        ["--output", "pushes.jsonl"],
        "office-recording-worker",
        id="office-recording-worker",
    ),
]


@pytest.fixture
def heartbeat_file(monkeypatch, tmp_path):
    """Move the worker's heartbeat into the test's directory and return its path."""
    path = tmp_path / "heartbeat"
    monkeypatch.setattr(heartbeat, "PATH", path)
    return path


@pytest.fixture
def worker_environment(office_database_url, heartbeat_file, monkeypatch, tmp_path):
    """Point a worker at a set-up office database; return a function that sets its arguments."""
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("DATABASE_URL", office_database_url)
    monkeypatch.setenv("PUBLIC_ORIGIN", PUBLIC_ORIGIN)
    return lambda arguments: monkeypatch.setattr(sys, "argv", ["worker", *arguments])


def stopped_at_first_sleep(main, monkeypatch, stop, expected):
    """Run a worker's main until its first sleep, which calls ``stop``; return the exit info."""
    with monkeypatch.context() as patch:
        patch.setattr(time, "sleep", lambda _seconds: stop())
        with pytest.raises(expected) as exit_info:
            main()
    return exit_info


def interrupt():
    raise KeyboardInterrupt


def terminate():
    # Docker stops a container with SIGTERM.
    os.kill(os.getpid(), signal.SIGTERM)


@pytest.mark.parametrize(("main", "arguments", "_name"), WORKERS)
def test_interrupted_worker_closes_its_database_connections(
    main, arguments, _name, worker_environment, office_database_url, open_connections, monkeypatch
):
    worker_environment(arguments)

    stopped_at_first_sleep(main, monkeypatch, interrupt, KeyboardInterrupt)

    assert open_connections(office_database_url) == 0


@pytest.mark.parametrize(("main", "arguments", "name"), WORKERS)
def test_worker_logs_its_start_and_stop_as_json(
    main, arguments, name, worker_environment, monkeypatch, capsys
):
    worker_environment(arguments)

    stopped_at_first_sleep(main, monkeypatch, interrupt, KeyboardInterrupt)

    lines = json_lines(capsys.readouterr().out)
    assert [line["event"] for line in lines] == ["worker started", "worker stopped"]
    assert {line["worker"] for line in lines} == {name}


@pytest.mark.parametrize(("main", "arguments", "name"), WORKERS)
def test_worker_stops_cleanly_on_sigterm(
    main,
    arguments,
    name,
    worker_environment,
    office_database_url,
    open_connections,
    monkeypatch,
    capsys,
):
    worker_environment(arguments)
    before = signal.getsignal(signal.SIGTERM)

    exit_info = stopped_at_first_sleep(main, monkeypatch, terminate, SystemExit)

    assert exit_info.value.code == 0
    stopped = json_lines(capsys.readouterr().out)[-1]
    assert stopped["event"] == "worker stopped"
    assert stopped["worker"] == name
    assert open_connections(office_database_url) == 0
    assert signal.getsignal(signal.SIGTERM) == before


@pytest.mark.parametrize(("main", "arguments", "_name"), WORKERS)
def test_worker_touches_its_heartbeat_after_a_successful_tick(
    main, arguments, _name, worker_environment, heartbeat_file, monkeypatch
):
    worker_environment(arguments)

    stopped_at_first_sleep(main, monkeypatch, interrupt, KeyboardInterrupt)

    assert heartbeat.fresh(heartbeat_file)


@pytest.mark.parametrize(("main", "arguments", "_name"), WORKERS)
def test_worker_backs_off_without_a_heartbeat_while_the_database_is_unreachable(
    main,
    arguments,
    _name,
    worker_environment,
    office_database_url,
    heartbeat_file,
    monkeypatch,
    capsys,
):
    worker_environment(arguments)
    missing = make_url(office_database_url).set(database=f"office_missing_{uuid.uuid4().hex}")
    monkeypatch.setenv("DATABASE_URL", missing.render_as_string(hide_password=False))
    sleeps = []

    def sleep(seconds):
        sleeps.append(seconds)
        if len(sleeps) == 3:
            interrupt()

    monkeypatch.setattr(time, "sleep", sleep)
    with pytest.raises(KeyboardInterrupt):
        main()

    assert sleeps == [2, 4, 8]
    assert not heartbeat_file.exists()
    failures = [
        line
        for line in json_lines(capsys.readouterr().out)
        if line["event"] == "worker step failed"
    ]
    assert [line["step"] for line in failures] == ["close due runs", "deliver pending pushes"] * 3
