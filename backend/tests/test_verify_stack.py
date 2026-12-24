"""Verification CLI behavior at the Docker/npm process boundary."""

import json
import os
import runpy
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

import pytest
from dotenv import dotenv_values

REPO = Path(__file__).resolve().parents[2]


def test_windows_npm_runs_through_node_without_a_command_shell(tmp_path, monkeypatch):
    npm_command = runpy.run_path(str(REPO / "scripts/verify-stack.py"))["npm_command"]
    install = tmp_path / "Node installation"
    cli = install / "node_modules/npm/bin/npm-cli.js"
    cli.parent.mkdir(parents=True)
    cli.touch()
    node = str(install / "node.exe")
    launcher = str(install / "npm.cmd")
    monkeypatch.setitem(npm_command.__globals__, "sys", SimpleNamespace(platform="win32"))
    monkeypatch.setitem(
        npm_command.__globals__,
        "shutil",
        SimpleNamespace(which={"node.exe": node, "npm.cmd": launcher}.get),
    )

    assert npm_command() == [node, str(cli)]


@pytest.fixture
def harness(tmp_path):
    checkout = tmp_path / "checkout"
    (checkout / "scripts").mkdir(parents=True)
    (checkout / "frontend").mkdir()
    entrypoint = checkout / "scripts/verify-stack.py"
    entrypoint.write_text((REPO / "scripts/verify-stack.py").read_text())
    (checkout / "scripts/local-tls.py").write_text((REPO / "scripts/local-tls.py").read_text())
    (checkout / "scripts/setup.py").write_text("raise SystemExit(23)\n")
    root = tmp_path / "state"
    root.mkdir(mode=0o700)
    (root / "stack.json").write_text(
        json.dumps(
            {
                "version": 1,
                "project": "office-test-012345abcdef",
            }
        )
    )
    (root / ".env").write_text(
        "DATABASE_PASSWORD='synthetic-only'\nPUBLIC_ORIGIN='https://localhost:8443'\n"
        "SITE_ADDRESS='localhost'\nHTTP_PORT='8080'\nHTTPS_PORT='8443'\n"
    )
    commands = tmp_path / "commands"
    executable = (
        f"#!{sys.executable}\n"
        + """import json, os, sys
with open(os.environ['COMMAND_LOG'], 'a') as log:
 log.write(json.dumps({'tool':os.path.basename(sys.argv[0]), 'args':sys.argv[1:],
                      'project':os.environ.get('COMPOSE_PROJECT_NAME'),
                      'debug':os.environ.get('DEBUG'),
                      'run':os.environ.get('PLAYWRIGHT_RUN_ID')})+'\\n')
print('synthetic browser stdout', flush=True)
print('synthetic browser stderr', file=sys.stderr, flush=True)
sys.exit(int(os.environ.get('SYNTHETIC_EXIT', '0')))
"""
    )
    for tool in ["docker", "npm"]:
        path = tmp_path / tool
        path.write_text(executable)
        path.chmod(0o700)

    def run(*args, **env):
        return subprocess.run(
            [sys.executable, str(entrypoint), *args],
            env={
                **os.environ,
                "PATH": str(tmp_path) + os.pathsep + os.environ["PATH"],
                "COMMAND_LOG": str(commands),
                "COMPOSE_PROJECT_NAME": "operator-stack",
                "COMPOSE_FILE": "operator-compose.yaml",
                **env,
            },
            capture_output=True,
            text=True,
        )

    return run, root, commands


def test_focused_backend_run_reuses_stack_and_preserves_it_until_explicit_stop(harness):
    run, root, log = harness
    result = run(
        "run",
        "--state",
        str(root),
        "--suite",
        "backend",
        "--backend-test",
        "backend/tests/test_menus.py",
    )
    assert result.returncode == 0, result.stderr
    command = json.loads(log.read_text().splitlines()[0])
    assert command["tool"] == "docker"
    assert command["project"] == "office-test-012345abcdef"
    assert command["args"][-3:] == ["pytest", "-q", "backend/tests/test_menus.py"]
    assert (root / "stack.json").exists()
    result = run("stop", "--state", str(root))
    assert result.returncode == 0, result.stderr
    command = json.loads(log.read_text().splitlines()[-1])
    assert command["args"] == [
        "compose",
        "--profile",
        "test",
        "down",
        "--volumes",
        "--remove-orphans",
    ]
    assert not (root / "stack.json").exists()
    assert run("stop", "--state", str(root)).returncode != 0
    assert len(log.read_text().splitlines()) == 2


def test_excluding_tooling_keeps_browser_and_restart_checks(harness):
    run, root, log = harness
    result = run("run", "--state", str(root), "--exclude-tooling-tests")
    assert result.returncode == 0, result.stderr

    backend, browser, save, restart, ready, restore = map(json.loads, log.read_text().splitlines())
    assert backend["tool"] == "docker"
    assert backend["args"][-4:] == ["pytest", "-q", "-m", "not repo_tooling"]
    assert browser["tool"] == save["tool"] == restore["tool"] == "npm"
    assert browser["args"][-2:] == ["--grep-invert", "service restart"]
    assert save["args"][-2:] == restore["args"][-2:] == ["--grep", "service restart"]
    assert restart["args"] == ["compose", "restart", "db", "backend"]
    assert ready["args"] == ["compose", "up", "-d", "--wait", "backend", "web", "worker"]


def test_failed_diagnostic_retains_process_output_artifact_locations_and_stack(harness):
    run, root, log = harness
    result = run(
        "run",
        "--state",
        str(root),
        "--suite",
        "e2e",
        "--diagnostic",
        "--project",
        "chromium",
        "--grep",
        "a colleague can sign in",
        SYNTHETIC_EXIT="7",
    )
    assert result.returncode == 7
    command = json.loads(log.read_text().splitlines()[0])
    assert command["debug"] == "pw:browser"
    assert "--trace=on" in command["args"]
    assert "--workers=1" in command["args"]
    assert "--retries=0" in command["args"]
    assert "chromium" in command["args"]
    directory = root / "diagnostics" / command["run"]
    output = (directory / "browser.log").read_text()
    assert "synthetic browser stdout" in output
    assert "synthetic browser stderr" in output
    artifacts = json.loads((directory / "artifacts.json").read_text())
    assert artifacts["exit_code"] == 7
    assert artifacts["results"].endswith("/test-results/e2e/" + command["run"])
    assert artifacts["report"].endswith("/playwright-report/e2e/" + command["run"])
    assert (root / "stack.json").exists()
    assert len(log.read_text().splitlines()) == 1


def test_unbounded_diagnostics_and_unowned_state_are_rejected_before_docker(harness):
    run, root, log = harness
    rejected = run("run", "--state", str(root), "--suite", "e2e", "--diagnostic")
    assert rejected.returncode == 2
    assert "--project and --grep" in rejected.stderr
    (root / "stack.json").write_text('{"version":1,"project":"operator-stack"}')
    assert run("stop", "--state", str(root)).returncode == 1
    assert not log.exists()


@pytest.mark.parametrize("origin_line", ["", "PUBLIC_ORIGIN='https://example.com'\n"])
def test_state_without_a_localhost_origin_is_rejected_before_docker(harness, origin_line):
    run, root, log = harness
    (root / ".env").write_text(f"DATABASE_PASSWORD='synthetic-only'\n{origin_line}")

    result = run("stop", "--state", str(root))

    assert result.returncode == 1
    assert "Verification stacks must use a localhost HTTPS origin." in result.stderr
    assert not log.exists()


@pytest.mark.parametrize(
    ("arguments", "retained"),
    [
        (["verify"], False),
        (["verify", "--keep-running"], True),
        (["start"], True),
    ],
)
def test_setup_failure_cleans_only_ephemeral_stacks_and_keeps_recovery_state(
    harness, arguments, retained
):
    run, _, commands = harness
    result = run(*arguments)
    assert result.returncode == 23
    directory = Path(result.stdout.split("Verification state: ", 1)[1].splitlines()[0])
    assert (directory / "stack.json").exists() is retained
    assert (directory / "stopped.json").exists() is not retained
    assert commands.exists() is not retained


@pytest.mark.parametrize("with_ca", [False, True])
def test_new_stack_uses_trusted_certificate_only_when_a_ca_exists(tmp_path, monkeypatch, with_ca):
    stack_class = runpy.run_path(str(REPO / "scripts/verify-stack.py"))["TestStack"]
    data = tmp_path / "data"
    monkeypatch.setenv("LOCAL_TLS_DATA_DIR", str(data))
    if with_ca:
        module = runpy.run_path(str(REPO / "scripts/local-tls.py"))
        ca_cert, _ = module["ensure_ca"](data, datetime.now(UTC))
        # configure only wires a CA that the installer has marked as trusted.
        (data / "trusted").write_text(module["_fingerprint"](ca_cert))
    stack_class.create.__globals__["STATE_ROOT"] = tmp_path / "state"

    stack = stack_class.create()

    values = dotenv_values(stack.config)
    assert ("TLS_CONFIGURATION" in values) is with_ca
    assert (values.get("LOCAL_TLS_CERT_DIR") == str(data / "site")) is with_ca
