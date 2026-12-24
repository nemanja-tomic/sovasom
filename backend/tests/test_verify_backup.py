"""The recovery drill's database wait and sign-in check, against real PostgreSQL."""

import runpy
import socket
from pathlib import Path

import pytest
from conftest import BOOTSTRAP

REPO = Path(__file__).resolve().parents[2]


@pytest.fixture
def drill(monkeypatch):
    monkeypatch.syspath_prepend(str(REPO / "scripts"))
    return runpy.run_path(str(REPO / "scripts/verify-backup.py"))


def test_wait_for_database_returns_without_sleeping_once_postgres_answers(drill, database_url):
    sleeps = []
    drill["wait_for_database"](database_url, sleep=sleeps.append)
    assert sleeps == []


def test_wait_for_database_retries_then_reports_an_unreachable_port(drill):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    sleeps = []
    with pytest.raises(RuntimeError, match="Disposable PostgreSQL port is unreachable"):
        drill["wait_for_database"](
            f"postgresql+psycopg://office:synthetic@127.0.0.1:{port}/office",
            attempts=3,
            sleep=sleeps.append,
        )
    assert sleeps == [1, 1]


def test_recovered_sign_in_accepts_an_account_with_its_name_and_roles(drill, office):
    client, _, _ = office
    drill["check_recovered_sign_in"](client, BOOTSTRAP)


def test_recovered_sign_in_rejects_a_display_name_the_restore_did_not_keep(drill, office):
    client, _, _ = office
    with pytest.raises(AssertionError):
        drill["check_recovered_sign_in"](client, {**BOOTSTRAP, "display_name": "Someone else"})
