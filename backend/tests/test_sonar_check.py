"""Sonar check CLI behavior with fake tools and a fake SonarQube Cloud API (synthetic data)."""

import json
import os
import runpy
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

pytestmark = pytest.mark.repo_tooling

REPO = Path(__file__).resolve().parents[2]
TOKEN = "synthetic-sonar-token-0123456789"


@pytest.mark.parametrize(
    ("platform", "launcher"), [("win32", "npm.cmd"), ("darwin", "npm"), ("linux", "npm")]
)
def test_npm_launcher_for_preflight_and_coverage(platform, launcher, monkeypatch):
    with monkeypatch.context() as patch:
        patch.setattr(sys, "platform", platform)
        script = runpy.run_path(str(REPO / "scripts/sonar-check.py"))

    calls = []

    def fail_run(command, cwd, **kwargs):
        calls.append((command, cwd))
        return False

    monkeypatch.setitem(script["coverage_reports"].__globals__, "run", fail_run)
    assert script["preflight_failure"]("https://example.invalid")
    assert not script["coverage_reports"]()
    assert calls == [
        ([launcher, "ls", "--all"], REPO / "frontend"),
        ([launcher, "run", "test", "--", "--coverage"], REPO / "frontend"),
    ]


class FakeSonarApi(BaseHTTPRequestHandler):
    gate = "OK"

    def do_GET(self):
        body = json.dumps({"projectStatus": {"status": type(self).gate}}).encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        pass


@pytest.fixture
def api():
    FakeSonarApi.gate = "OK"
    server = HTTPServer(("127.0.0.1", 0), FakeSonarApi)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    server.server_close()


def fake_tool(directory, name, body):
    path = directory / name
    path.write_text(
        f"#!{sys.executable}\n"
        "import json, os, sys\n"
        "with open(os.environ['COMMAND_LOG'], 'a') as f:\n"
        f"    f.write(json.dumps({{'tool': '{name}', 'args': sys.argv[1:], 'cwd': os.getcwd(),"
        " 'has_token': 'SONAR_TOKEN' in os.environ}) + '\\n')\n" + body
    )
    path.chmod(0o700)


@pytest.fixture
def sonar(tmp_path, api):
    log = tmp_path / "commands"
    fake_tool(tmp_path, "uv", "sys.exit(int(os.environ.get('FAIL_TOOL') == 'uv'))\n")
    fake_tool(tmp_path, "npm", "sys.exit(int(os.environ.get('FAIL_TOOL') == 'npm'))\n")
    # The fake scanner waits for the gate through the API like the real one.
    fake_tool(
        tmp_path,
        "docker",
        """
import urllib.request
host = next(a.split('=', 1)[1] for a in sys.argv if a.startswith('SONAR_HOST_URL='))
if host == 'https://sonarcloud.io':
    sys.exit(0)
try:
    status = json.load(urllib.request.urlopen(host + '/api/qualitygates/project_status'))
except OSError:
    print('ERROR: SonarQube Cloud unreachable'); sys.exit(1)
if status['projectStatus']['status'] != 'OK':
    print('ERROR: Quality gate failed'); sys.exit(1)
""",
    )

    def run(**env):
        result = subprocess.run(
            [sys.executable, str(REPO / "scripts/sonar-check.py"), "main"],
            env={
                **os.environ,
                "PATH": str(tmp_path) + os.pathsep + os.environ["PATH"],
                "COMMAND_LOG": str(log),
                "SONAR_TOKEN": TOKEN,
                "SONAR_HOST_URL": api,
                "TEST_DATABASE_URL": "postgresql://synthetic@localhost/test",
                **env,
            },
            capture_output=True,
            text=True,
        )
        calls = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
        return result, calls

    return run


def test_passing_gate_generates_coverage_then_scans_main(sonar):
    result, calls = sonar()

    assert result.returncode == 0, result.stderr
    assert [call["tool"] for call in calls] == ["npm", "uv", "docker"]
    assert "--cov-report=xml:coverage.xml" in calls[1]["args"]
    assert "--numprocesses=auto" in calls[1]["args"]
    assert "--coverage" in calls[0]["args"]
    assert calls[0]["cwd"].endswith("frontend")
    scanner = calls[2]["args"]
    assert "-Dsonar.qualitygate.wait=true" in scanner
    assert not any("sonar.branch" in argument for argument in scanner)
    assert calls[2]["has_token"]


def test_failing_gate_fails_the_check(sonar):
    FakeSonarApi.gate = "ERROR"

    result, calls = sonar()

    assert result.returncode != 0
    assert calls[-1]["tool"] == "docker"


def test_unreachable_sonarqube_cloud_fails_the_check(sonar):
    result, _ = sonar(SONAR_HOST_URL="http://127.0.0.1:9")

    assert result.returncode != 0


@pytest.mark.parametrize("tool", ["uv", "npm"])
def test_failing_test_suite_prevents_scanning(sonar, tool):
    result, calls = sonar(FAIL_TOOL=tool)

    assert result.returncode != 0
    assert "docker" not in [call["tool"] for call in calls]


def test_host_defaults_to_sonarqube_cloud(sonar):
    result, calls = sonar(SONAR_HOST_URL="")

    assert result.returncode == 0, result.stderr
    assert "SONAR_HOST_URL=https://sonarcloud.io" in calls[-1]["args"]


def test_token_stays_out_of_arguments_and_output(sonar):
    FakeSonarApi.gate = "ERROR"

    result, calls = sonar()

    assert TOKEN not in result.stdout + result.stderr
    assert TOKEN not in json.dumps(calls)
    assert "SONAR_TOKEN" in calls[-1]["args"]


def test_missing_token_stops_before_any_work(sonar):
    result, calls = sonar(SONAR_TOKEN="")

    assert result.returncode != 0
    assert "SONAR_TOKEN" in result.stderr
    assert calls == []
