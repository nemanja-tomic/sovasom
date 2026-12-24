import os
import subprocess
import sys
from pathlib import Path

import pytest

BIN = Path(sys.executable).parent


@pytest.mark.parametrize(
    "script", ["office-setup", "office-recover-admin", "office-recording-worker"]
)
def test_command_script_starts_and_prints_its_own_usage(script):
    result = subprocess.run(
        [BIN / script, "--help"], capture_output=True, text=True, timeout=60, check=False
    )

    assert result.returncode == 0, result.stderr
    assert result.stdout.startswith(f"usage: {script} ")


def run_worker_without(names, cwd, **extra):
    # Run outside the checkout so no .env supplies the removed configuration.
    env = {key: value for key, value in os.environ.items() if key not in names}
    return subprocess.run(
        [BIN / "office-worker"],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
        cwd=cwd,
        env={**env, **extra},
    )


def test_worker_script_starts_and_refuses_missing_database_configuration(tmp_path):
    result = run_worker_without(
        {"DATABASE_URL", "DATABASE_PASSWORD", "DATABASE_PASSWORD_FILE"},
        tmp_path,
        PUBLIC_ORIGIN="https://testserver",
    )

    assert result.returncode == 1
    assert "Set DATABASE_PASSWORD or DATABASE_URL" in result.stderr


def test_worker_script_refuses_to_start_without_a_public_origin(tmp_path):
    result = run_worker_without(
        {"PUBLIC_ORIGIN"},
        tmp_path,
        DATABASE_URL="postgresql+psycopg://unused@localhost/unused",
    )

    assert result.returncode == 1
    assert "Set PUBLIC_ORIGIN to the public HTTPS origin" in result.stderr


def test_api_entry_point_refuses_to_start_without_a_public_origin(tmp_path):
    env = {key: value for key, value in os.environ.items() if key != "PUBLIC_ORIGIN"}
    result = subprocess.run(
        [sys.executable, "-c", "import office.main"],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
        cwd=tmp_path,
        env={**env, "DATABASE_URL": "postgresql+psycopg://unused@localhost/unused"},
    )

    assert result.returncode == 1
    assert "Set PUBLIC_ORIGIN to the public HTTPS origin" in result.stderr
