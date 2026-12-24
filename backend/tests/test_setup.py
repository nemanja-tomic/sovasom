import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
from conftest import PUBLIC_ORIGIN
from dotenv import dotenv_values, set_key
from fastapi.testclient import TestClient


def test_setup_is_atomic_and_reruns_never_change_credentials(database_url, tmp_path):
    from office.app import create_app
    from office.config import Settings

    secret = tmp_path / ".env"
    repository = Path(__file__).resolve().parents[2]
    working = tmp_path / "operator"
    working.mkdir()
    (working / "alembic.ini").write_text(
        f"[alembic]\nscript_location = {repository}/backend/migrations\n"
    )

    def setup(email, name, password):
        secret.write_text("# Runtime configuration stays after setup\n")
        for key, value in {
            "DATABASE_URL": database_url,
            "PUBLIC_ORIGIN": PUBLIC_ORIGIN,
            "INITIAL_EMAIL": email,
            "INITIAL_DISPLAY_NAME": name,
            "INITIAL_PASSWORD": password,
        }.items():
            set_key(secret, key, value)
        return subprocess.run(
            [Path(sys.executable).with_name("office-setup"), "--env-file", str(secret)],
            env={
                key: value
                for key, value in os.environ.items()
                if not key.startswith("INITIAL_") and key not in {"DATABASE_URL", "PUBLIC_ORIGIN"}
            },
            cwd=working,
            capture_output=True,
            text=True,
        )

    invalid = setup("bad email", "First colleague", "a synthetic long password")
    assert invalid.returncode != 0
    assert secret.exists()
    assert (
        dotenv_values(secret, interpolate=False)["INITIAL_PASSWORD"] == "a synthetic long password"
    )
    assert "a synthetic long password" not in invalid.stdout + invalid.stderr
    short = setup("first@example.com", "First colleague", "short123")
    assert short.returncode == 1
    assert "INITIAL_PASSWORD must contain 12 to 1024 characters" in short.stderr
    assert "short123" not in short.stdout + short.stderr
    assert dotenv_values(secret, interpolate=False)["INITIAL_PASSWORD"] == "short123"
    first = setup("first@example.com", "First colleague", "a synthetic long password")
    assert first.returncode == 0, first.stderr
    assert dotenv_values(secret) == {"DATABASE_URL": database_url, "PUBLIC_ORIGIN": PUBLIC_ORIGIN}
    assert secret.stat().st_mode & 0o777 == 0o600
    again = setup("changed@example.com", "Changed colleague", "a changed synthetic password")
    assert again.returncode == 0, again.stderr
    assert dotenv_values(secret) == {"DATABASE_URL": database_url, "PUBLIC_ORIGIN": PUBLIC_ORIGIN}
    with TestClient(
        create_app(
            Settings(_env_file=None, database_url=database_url, public_origin=PUBLIC_ORIGIN)
        ),
        base_url="https://testserver",
    ) as client:
        token = client.get("/api/auth/csrf").json()["csrf_token"]
        response = client.post(
            "/api/auth/login",
            json={"email": "first@example.com", "password": "a synthetic long password"},
            headers={"Origin": "https://testserver", "X-CSRF-Token": token},
        )
        assert response.status_code == 200
        assert response.json()["account"]["display_name"] == "First colleague"
        assert response.json()["account"]["is_administrator"] is True
        assert response.json()["account"]["is_menu_maintainer"] is True
        assert client.get("/api/office/home").status_code == 200


def test_stdin_bootstrap_ignores_and_preserves_ambient_dotenv(database_url, tmp_path):
    repository = Path(__file__).resolve().parents[2]
    (tmp_path / "alembic.ini").write_text(
        f"[alembic]\nscript_location = {repository}/backend/migrations\n"
    )
    ambient = tmp_path / ".env"
    original = (
        "VAPID_PRIVATE_KEY_FILE=/nonexistent/synthetic-key\nINITIAL_PASSWORD='do not consume'\n"
    )
    ambient.write_text(original)
    result = subprocess.run(
        [Path(sys.executable).with_name("office-setup"), "--stdin"],
        env={**os.environ, "DATABASE_URL": database_url, "PUBLIC_ORIGIN": PUBLIC_ORIGIN},
        input=json.dumps(
            {
                "email": "synthetic@example.com",
                "display_name": "Synthetic",
                "password": "a synthetic long password",
            }
        ),
        cwd=tmp_path,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr
    assert ambient.read_text() == original


def test_unexpected_failure_prints_only_a_fixed_message(monkeypatch, capsys):
    from office import setup

    def failing_settings(**_):
        raise RuntimeError("synthetic secret in driver error")

    monkeypatch.setattr(setup, "Settings", failing_settings)
    monkeypatch.setattr(sys, "argv", ["office-setup", "--stdin"])
    with pytest.raises(SystemExit) as exit_info:
        setup.main()
    assert exit_info.value.code == 1
    stderr = capsys.readouterr().err
    assert stderr == "Setup failed. Check runtime configuration and database connectivity.\n"


def test_missing_public_origin_names_the_setting(database_url, tmp_path):
    env = {key: value for key, value in os.environ.items() if key != "PUBLIC_ORIGIN"}
    result = subprocess.run(
        [Path(sys.executable).with_name("office-setup"), "--stdin"],
        env={**env, "DATABASE_URL": database_url},
        input=json.dumps({}),
        cwd=tmp_path,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 1
    assert result.stderr == "Setup failed: Set PUBLIC_ORIGIN to the public HTTPS origin.\n"
