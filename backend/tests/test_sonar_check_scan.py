"""Sonar check `scan` CLI behavior in real temporary git repositories (synthetic data)."""

import datetime
import ipaddress
import json
import os
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
from collections.abc import Callable
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import ClassVar
from urllib.parse import parse_qs, urlparse

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

pytestmark = pytest.mark.repo_tooling

REPO = Path(__file__).resolve().parents[2]
TOKEN = "synthetic-sonar-token-0123456789"
PROJECT = "example-org_example-project"
BRANCH = "sample-feature"
VALIDATE = "/api/authentication/validate"


class FakeSonarApi(BaseHTTPRequestHandler):
    gate = "OK"
    requests: ClassVar[list[tuple[str, dict[str, list[str]], str | None]]] = []
    issue_pages = 1
    token_valid = True
    validate_body: ClassVar[bytes | None] = None

    def do_GET(self):
        url = urlparse(self.path)
        query = parse_qs(url.query)
        type(self).requests.append((url.path, query, self.headers.get("Authorization")))
        page = int(query.get("p", ["1"])[0])
        bodies = {
            VALIDATE: {"valid": type(self).token_valid},
            "/api/qualitygates/project_status": {"projectStatus": {"status": type(self).gate}},
            "/api/issues/search": {
                "paging": {"total": type(self).issue_pages},
                "issues": [
                    {
                        "component": f"{PROJECT}:backend/office/a.py",
                        "line": 12,
                        "rule": "python:S1234",
                        "severity": "MAJOR",
                        "message": "Synthetic issue" + ("" if page == 1 else f" page {page}"),
                    }
                ],
            },
            "/api/hotspots/search": {
                "hotspots": [
                    {
                        "component": f"{PROJECT}:scripts/b.py",
                        "line": 3,
                        "ruleKey": "python:S5678",
                        "vulnerabilityProbability": "HIGH",
                        "message": "Synthetic hotspot",
                    }
                ]
            },
        }
        body = json.dumps(bodies.get(url.path, {})).encode()
        validate_body = type(self).validate_body
        if url.path == VALIDATE and validate_body is not None:
            body = validate_body
        self.send_response(200)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        pass


@pytest.fixture
def api():
    FakeSonarApi.gate = "OK"
    FakeSonarApi.issue_pages = 1
    FakeSonarApi.token_valid = True
    FakeSonarApi.validate_body = None
    FakeSonarApi.requests = []
    server = HTTPServer(("127.0.0.1", 0), FakeSonarApi)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    server.server_close()


def issue_certificate(subject, issuer, issuer_key, public_key, extensions):
    now = datetime.datetime.now(datetime.UTC)
    builder = (
        x509.CertificateBuilder()
        .subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, subject)]))
        .issuer_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, issuer)]))
        .public_key(public_key)
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(minutes=5))
        .not_valid_after(now + datetime.timedelta(days=1))
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(public_key), critical=False)
    )
    for extension, critical in extensions:
        builder = builder.add_extension(extension, critical=critical)
    return builder.sign(issuer_key, hashes.SHA256())


@pytest.fixture
def proxied_api(tmp_path):
    """Serve the fake API over TLS signed by a proxy-style CA that strict X.509 checks reject."""
    ca_key = ec.generate_private_key(ec.SECP256R1())
    ca = issue_certificate(
        "Synthetic Inspection CA",
        "Synthetic Inspection CA",
        ca_key,
        ca_key.public_key(),
        [
            # TLS-inspecting proxies often omit the critical flag that RFC 5280 requires.
            (x509.BasicConstraints(ca=True, path_length=None), False),
            (
                x509.KeyUsage(False, False, False, False, False, True, True, False, False),
                True,
            ),
        ],
    )
    server_key = ec.generate_private_key(ec.SECP256R1())
    leaf = issue_certificate(
        "127.0.0.1",
        "Synthetic Inspection CA",
        ca_key,
        server_key.public_key(),
        [
            (x509.BasicConstraints(ca=False, path_length=None), True),
            (
                x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]),
                False,
            ),
            (x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), False),
            (
                x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()),
                False,
            ),
        ],
    )
    bundle = tmp_path / "inspection-ca.pem"
    bundle.write_bytes(ca.public_bytes(serialization.Encoding.PEM))
    chain = tmp_path / "server.pem"
    chain.write_bytes(
        server_key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
        + leaf.public_bytes(serialization.Encoding.PEM)
    )
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(chain)
    server = HTTPServer(("127.0.0.1", 0), FakeSonarApi)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"https://127.0.0.1:{server.server_port}", bundle
    server.shutdown()
    server.server_close()


def fake_tool(directory, name, body):
    path = directory / name
    path.write_text(
        f"#!{sys.executable}\n"
        "import json, os, sys\n"
        "with open(os.environ['COMMAND_LOG'], 'a') as f:\n"
        f"    f.write(json.dumps({{'tool': '{name}', 'args': sys.argv[1:],"
        " 'database_url': os.environ.get('TEST_DATABASE_URL')}) + '\\n')\n" + body
    )
    path.chmod(0o700)


def write_spec(repo, slug):
    (repo / ".scratch" / slug).mkdir(parents=True, exist_ok=True)
    (repo / ".scratch" / slug / "spec.md").write_text("# Synthetic spec\n")


def git(repo, *args):
    subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True)


@pytest.fixture
def scan_checkout():
    cache = REPO / ".pytest_cache"
    cache.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="sonar-check-", dir=cache) as checkout:
        yield Path(checkout)


@dataclass
class SonarCli:
    """Runs `sonar-check.py` in the temporary checkout; returns the result and tool calls."""

    repo: Path
    origin: Path
    run: Callable[..., tuple[subprocess.CompletedProcess[str], list[dict]]]
    # The result and tool calls of the latest run that `rerun` compares against.
    last: tuple[subprocess.CompletedProcess[str] | None, list[dict]] = (None, [])

    def __call__(self, *args, **env):
        return self.run(*args, **env)


@pytest.fixture
def sonar(tmp_path, api, scan_checkout):
    repo = scan_checkout
    (repo / "scripts").mkdir()
    (repo / "frontend").mkdir()
    shutil.copyfile(REPO / "scripts/sonar-check.py", repo / "scripts/sonar-check.py")
    # The real ignore rules keep the coverage reports from counting as a dirty tree.
    shutil.copyfile(REPO / ".gitignore", repo / ".gitignore")
    (repo / "sonar-project.properties").write_text(f"sonar.projectKey={PROJECT}\n")
    git(repo, "init", "-b", "main")
    git(repo, "-c", "user.name=T", "-c", "user.email=t@example.invalid", "add", ".")
    git(repo, "-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-m", "init")
    origin = tmp_path / "origin.git"
    subprocess.run(
        ["git", "init", "--bare", "-b", "main", str(origin)], check=True, capture_output=True
    )
    git(repo, "remote", "add", "origin", str(origin))
    git(repo, "push", "origin", "main")
    git(repo, "checkout", "-b", BRANCH)
    # The tracker is untracked in real checkouts, so it must not count as a dirty tree.
    write_spec(repo, BRANCH)

    tools = tmp_path / "bin"
    tools.mkdir()
    log = tmp_path / "commands"
    fake_tool(
        tools,
        "uv",
        "if '--cov-report=xml:coverage.xml' in sys.argv:\n"
        "    open('coverage.xml', 'w').write('<coverage/>')\n"
        "sys.exit(int(os.environ.get('FAIL_TOOL') == 'uv'))\n",
    )
    fake_tool(
        tools,
        "npm",
        "if '--coverage' in sys.argv:\n"
        "    os.makedirs('coverage', exist_ok=True)\n"
        "    open('coverage/lcov.info', 'w').write('TN:\\n')\n"
        "step = 'npm-ls' if sys.argv[1] == 'ls' else 'npm'\n"
        "sys.exit(int(os.environ.get('FAIL_TOOL') == step))\n",
    )
    fake_tool(
        tools,
        "docker",
        """
import ssl, urllib.request
if sys.argv[1] == 'run' and '-d' in sys.argv:
    sys.exit(int(os.environ.get('FAIL_TOOL') == 'postgres'))
if sys.argv[1] != 'run':
    sys.exit(0)
# The real scanner leaves its work directory in the mounted checkout.
os.makedirs('.scannerwork', exist_ok=True)
open('.scannerwork/report-task.txt', 'w').write('synthetic')
host = next(a.split('=', 1)[1] for a in sys.argv if a.startswith('SONAR_HOST_URL='))
# Like the scanner's JVM, accept CAs that Python's strict X.509 mode rejects.
context = ssl.create_default_context()
context.verify_flags &= ~ssl.VERIFY_X509_STRICT
gate_url = host + '/api/qualitygates/project_status'
status = json.load(urllib.request.urlopen(gate_url, context=context))
if os.environ.get('FAIL_TOOL') == 'scanner':
    print('ERROR: analysis failed')
    sys.exit(1)
if status['projectStatus']['status'] != 'OK':
    print('INFO: QUALITY GATE STATUS: FAILED')
    sys.exit(1)
""",
    )

    def run(*args, **env):
        # Developer machines may export a corporate CA bundle; each test opts in explicitly.
        inherited = {k: v for k, v in os.environ.items() if k != "SSL_CERT_FILE"}
        result = subprocess.run(
            [sys.executable, str(repo / "scripts/sonar-check.py"), *args],
            cwd=repo,
            env={
                **inherited,
                "PATH": str(tools) + os.pathsep + os.environ["PATH"],
                "COMMAND_LOG": str(log),
                "SONAR_TOKEN": TOKEN,
                "SONAR_HOST_URL": api,
                "TEST_DATABASE_URL": "postgresql://developer:real@localhost/real",
                **env,
            },
            capture_output=True,
            text=True,
        )
        calls = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
        return result, calls

    return SonarCli(repo, origin, run)


def container_calls(calls, verb):
    return [c for c in calls if c["tool"] == "docker" and c["args"][0] == verb]


def suite_calls(calls):
    return [c for c in calls if c["tool"] == "uv" or (c["tool"] == "npm" and c["args"][0] != "ls")]


def test_passing_scan_is_the_default_and_scans_the_branch(sonar, api):
    result, calls = sonar()

    assert result.returncode == 0, result.stderr
    assert "OK" in result.stdout
    scanner = calls[-1]["args"]
    assert f"-Dsonar.branch.name={BRANCH}" in scanner
    assert "-Dsonar.qualitygate.wait=true" in scanner
    assert f"{api}/dashboard?id={PROJECT}&branch={BRANCH}" in result.stdout


def scanner_call(calls):
    return next(c for c in container_calls(calls, "run") if "-d" not in c["args"])["args"]


def test_scanner_command_is_unchanged_without_a_corporate_ca(sonar, api):
    result, calls = sonar()

    assert result.returncode == 0, result.stderr
    assert scanner_call(calls) == [
        "run",
        "--rm",
        "-e",
        "SONAR_TOKEN",
        "-e",
        f"SONAR_HOST_URL={api}",
        "-v",
        f"{sonar.repo}:/usr/src",
        "sonarsource/sonar-scanner-cli:12.5.0.4351_8.5.0",
        "-Dsonar.qualitygate.wait=true",
        f"-Dsonar.branch.name={BRANCH}",
    ]


def test_scanner_trusts_the_corporate_ca_bundle(sonar, proxied_api):
    host, bundle = proxied_api

    result, calls = sonar(SONAR_HOST_URL=host, SSL_CERT_FILE=str(bundle))

    assert result.returncode == 0, result.stderr
    scanner = scanner_call(calls)
    mount = scanner[scanner.index("--mount") + 1].split(",")
    assert f"source={bundle}" in mount
    assert "readonly" in mount
    for argument in [
        "-Dsonar.scanner.connectTimeout=60",
        "-Dsonar.scanner.socketTimeout=300",
        "-Dsonar.scanner.responseTimeout=300",
        "-Dsonar.qualitygate.wait=true",
        f"-Dsonar.branch.name={BRANCH}",
    ]:
        assert argument in scanner
    assert any(a.startswith("-Dsonar.scanner.truststorePath=") for a in scanner)
    assert "SONAR_TOKEN" in scanner
    assert TOKEN not in json.dumps(calls)


def test_relative_corporate_ca_bundle_is_mounted_by_absolute_path(sonar, proxied_api):
    host, bundle = proxied_api

    result, calls = sonar(SONAR_HOST_URL=host, SSL_CERT_FILE=os.path.relpath(bundle, sonar.repo))

    assert result.returncode == 0, result.stderr
    scanner = scanner_call(calls)
    assert f"source={bundle}" in scanner[scanner.index("--mount") + 1].split(",")


def test_missing_corporate_ca_bundle_stops_before_any_suite(sonar, tmp_path):
    missing = tmp_path / "missing-ca.pem"

    result, calls = sonar(SSL_CERT_FILE=str(missing))

    assert result.returncode != 0
    assert f"SSL_CERT_FILE points to {missing}, which is not a file" in result.stderr
    assert suite_calls(calls) == []
    assert container_calls(calls, "run") == []


def test_corporate_ca_bundle_path_with_a_comma_stops_before_any_suite(sonar, proxied_api):
    host, bundle = proxied_api
    renamed = bundle.with_name("inspection,ca.pem")
    bundle.rename(renamed)

    result, calls = sonar(SONAR_HOST_URL=host, SSL_CERT_FILE=str(renamed))

    assert result.returncode != 0
    assert "contains a comma" in result.stderr
    assert suite_calls(calls) == []
    assert container_calls(calls, "run") == []


def test_results_are_read_through_a_proxy_ca_that_strict_checks_reject(sonar, proxied_api):
    host, bundle = proxied_api

    result, _ = sonar(SONAR_HOST_URL=host, SSL_CERT_FILE=str(bundle))

    assert result.returncode == 0, result.stderr
    assert "Quality gate: OK" in result.stdout
    assert "Synthetic issue" in result.stdout


def test_failing_gate_prints_findings_and_exits_nonzero(sonar):
    FakeSonarApi.gate = "ERROR"

    result, _ = sonar("scan")

    assert result.returncode != 0
    assert "ERROR" in result.stdout
    assert "backend/office/a.py:12 python:S1234 MAJOR Synthetic issue" in result.stdout
    assert "scripts/b.py:3 python:S5678 HIGH Synthetic hotspot" in result.stdout
    authenticated = [r for r in FakeSonarApi.requests if r[2] and r[0] != VALIDATE]
    assert len(authenticated) == 3
    for _path, query, auth in authenticated:
        assert query["branch"] == [BRANCH]
        assert auth == f"Bearer {TOKEN}"


def test_scanner_failure_does_not_read_stale_results(sonar):
    result, _ = sonar(FAIL_TOOL="scanner")

    assert result.returncode != 0
    assert "scanner failed" in result.stderr
    read = {r[0] for r in FakeSonarApi.requests}
    assert read <= {VALIDATE, "/api/qualitygates/project_status"}
    assert "Quality gate:" not in result.stdout


def test_all_pages_of_findings_are_listed(sonar):
    FakeSonarApi.issue_pages = 2

    result, _ = sonar()

    assert "Synthetic issue\n" in result.stdout
    assert "Synthetic issue page 2" in result.stdout


def test_postgres_readiness_is_checked_over_tcp(sonar):
    _, calls = sonar()

    probe = container_calls(calls, "exec")[0]["args"]
    assert "psql" in probe
    assert probe[probe.index("-h") + 1] == "127.0.0.1"


def test_backend_suite_uses_disposable_database_not_preset_one(sonar):
    result, calls = sonar()

    assert result.returncode == 0, result.stderr
    started = container_calls(calls, "run")[0]
    assert started["args"][-1] == "postgres:19.0"
    backend = next(c for c in calls if c["tool"] == "uv")
    assert "real" not in backend["database_url"]
    assert backend["database_url"].startswith("postgresql+psycopg://")
    assert len(container_calls(calls, "rm")) == 1


def test_failing_backend_suite_stops_before_scan_and_removes_container(sonar):
    result, calls = sonar(FAIL_TOOL="uv")

    assert result.returncode != 0
    assert not [c for c in container_calls(calls, "run") if "-d" not in c["args"]]
    assert len(container_calls(calls, "rm")) == 1


def test_frontend_suite_runs_before_backend_suite(sonar):
    result, calls = sonar()

    assert result.returncode == 0, result.stderr
    assert [c["tool"] for c in suite_calls(calls)] == ["npm", "uv"]


def test_failing_frontend_suite_skips_backend_suite_and_scan(sonar):
    result, calls = sonar(FAIL_TOOL="npm")

    assert result.returncode != 0
    assert "Test suites failed" in result.stderr
    assert [c["tool"] for c in suite_calls(calls)] == ["npm"]
    assert container_calls(calls, "run") == []


def test_container_is_removed_when_the_gate_fails(sonar):
    FakeSonarApi.gate = "ERROR"

    _, calls = sonar()

    assert len(container_calls(calls, "rm")) == 1


def test_missing_token_is_refused_with_guidance(sonar):
    result, calls = sonar(SONAR_TOKEN="")

    assert result.returncode != 0
    assert "SONAR_TOKEN" in result.stderr
    assert calls == []


def test_main_branch_is_refused_with_guidance(sonar):
    git(sonar.repo, "checkout", "main")

    result, calls = sonar()

    assert result.returncode != 0
    assert "main" in result.stderr
    assert calls == []


def test_token_stays_out_of_arguments_and_output(sonar):
    FakeSonarApi.gate = "ERROR"

    result, calls = sonar()

    assert TOKEN not in result.stdout + result.stderr
    assert TOKEN not in json.dumps(calls)


def assert_refused_before_any_container(result, calls, *words):
    assert result.returncode != 0
    for word in words:
        assert word in result.stderr.lower()
    assert calls == []


def test_uncommitted_change_is_refused(sonar):
    (sonar.repo / "sonar-project.properties").write_text("changed\n")

    result, calls = sonar()

    assert_refused_before_any_container(result, calls, "uncommitted", "commit")


def test_mixed_changes_are_labelled_as_both(sonar):
    (sonar.repo / "sonar-project.properties").write_text("changed\n")
    (sonar.repo / "notes.txt").write_text("scratch\n")

    result, calls = sonar()

    assert_refused_before_any_container(result, calls, "uncommitted and untracked")


def test_untracked_file_is_refused(sonar):
    (sonar.repo / "notes.txt").write_text("scratch\n")

    result, calls = sonar()

    assert_refused_before_any_container(result, calls, "untracked", "commit")


def test_branch_missing_latest_origin_main_is_refused(sonar):
    other = sonar.origin.parent / "other"
    subprocess.run(
        ["git", "clone", str(sonar.origin), str(other)],
        check=True,
        capture_output=True,
    )
    (other / "newer.txt").write_text("newer\n")
    git(other, "add", ".")
    git(other, "-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-m", "newer")
    git(other, "push", "origin", "main")

    result, calls = sonar()

    assert_refused_before_any_container(result, calls, "origin/main", "merge")


@pytest.mark.parametrize("name", ["branch-sample", "release-sample"])
def test_long_lived_branch_name_is_refused(sonar, name):
    git(sonar.repo, "checkout", "-b", name)
    write_spec(sonar.repo, name)

    result, calls = sonar()

    assert_refused_before_any_container(result, calls, "long-lived", "rename")


def test_branch_without_spec_is_refused(sonar):
    git(sonar.repo, "checkout", "-b", "typo-feature")

    result, calls = sonar()

    assert_refused_before_any_container(result, calls, ".scratch/typo-feature/spec.md")


def test_missing_frontend_dependencies_stop_before_any_suite(sonar):
    result, calls = sonar(FAIL_TOOL="npm-ls")

    assert result.returncode != 0
    assert "do not match package.json" in result.stderr
    assert "package-lock.json" not in result.stderr
    assert "npm ci" in result.stderr
    assert suite_calls(calls) == []
    assert container_calls(calls, "run") == []


def test_unreachable_sonarqube_cloud_stops_before_any_suite(sonar):
    result, calls = sonar(SONAR_HOST_URL="http://127.0.0.1:9")

    assert result.returncode != 0
    assert "Could not reach SonarQube Cloud at http://127.0.0.1:9" in result.stderr
    assert suite_calls(calls) == []
    assert container_calls(calls, "run") == []


def test_non_json_response_from_a_proxy_stops_before_any_suite(sonar, api):
    FakeSonarApi.validate_body = b"<html><body>Proxy sign-in</body></html>"

    result, calls = sonar()

    assert result.returncode != 0
    assert f"Could not reach SonarQube Cloud at {api}" in result.stderr
    assert "not JSON" in result.stderr
    assert "Traceback" not in result.stderr
    assert suite_calls(calls) == []
    assert container_calls(calls, "run") == []


def test_invalid_token_stops_before_any_suite(sonar):
    FakeSonarApi.token_valid = False

    result, calls = sonar()

    assert result.returncode != 0
    assert "SONAR_TOKEN is not valid" in result.stderr
    assert suite_calls(calls) == []
    assert container_calls(calls, "run") == []


def test_main_command_skips_local_safety_checks(sonar):
    (sonar.repo / "notes.txt").write_text("scratch\n")
    git(sonar.repo, "checkout", "-b", "release-1")

    result, _ = sonar("main")

    assert result.returncode == 0, result.stderr


def test_main_starts_disposable_postgres_when_no_test_database_is_supplied(sonar):
    result, calls = sonar("main", TEST_DATABASE_URL="")

    assert result.returncode == 0, result.stderr
    postgres, scanner = container_calls(calls, "run")
    assert "-d" in postgres["args"]
    assert "-Dsonar.qualitygate.wait=true" in scanner["args"]
    backend = next(call for call in calls if call["tool"] == "uv")
    assert backend["database_url"].startswith("postgresql+psycopg://")
    assert len(container_calls(calls, "rm")) == 1


def test_backend_suite_runs_with_disposable_postgres_without_sonar_token(sonar):
    result, calls = sonar("test-backend", SONAR_TOKEN="", TEST_DATABASE_URL="")

    assert result.returncode == 0, result.stderr
    (postgres,) = container_calls(calls, "run")
    assert "-d" in postgres["args"]
    backend = next(call for call in calls if call["tool"] == "uv")
    assert backend["args"] == ["run", "--frozen", "pytest", "--numprocesses=auto"]
    assert backend["database_url"].startswith("postgresql+psycopg://")
    assert len(container_calls(calls, "rm")) == 1


@pytest.mark.parametrize("command", ["main", "test-backend"])
def test_ci_commands_stop_and_clean_up_when_postgres_fails(sonar, command):
    result, calls = sonar(command, FAIL_TOOL="postgres", TEST_DATABASE_URL="")

    assert result.returncode != 0
    assert "Could not start the disposable PostgreSQL container" in result.stderr
    assert [call["args"][0] for call in calls if call["tool"] == "docker"] == ["run", "rm"]
    assert not [call for call in calls if call["tool"] == "uv"]


def commit_change(repo, name):
    (repo / name).write_text("synthetic change\n")
    git(repo, "add", name)
    git(repo, "-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-m", name)


def rerun(sonar, *args, **env):
    _, before = sonar.last
    result, calls = sonar(*args, **env)
    sonar.last = result, calls
    return result, calls[len(before) :]


@pytest.fixture
def scanned(sonar):
    result, calls = sonar()
    assert result.returncode == 0, result.stderr
    sonar.last = result, calls
    return sonar


def test_rerun_on_unchanged_commit_reuses_coverage_reports(scanned):
    result, calls = rerun(scanned)

    assert result.returncode == 0, result.stderr
    assert "Reusing coverage reports" in result.stdout
    assert suite_calls(calls) == []
    assert [c["args"][-1] for c in container_calls(calls, "run")] == [
        f"-Dsonar.branch.name={BRANCH}"
    ]


def test_new_commit_reruns_both_suites(scanned):
    commit_change(scanned.repo, "later.txt")

    result, calls = rerun(scanned)

    assert result.returncode == 0, result.stderr
    assert "Reusing" not in result.stdout
    assert [c["tool"] for c in suite_calls(calls)] == ["npm", "uv"]


def test_reports_from_a_failed_run_are_not_reused(scanned):
    passed = subprocess.run(
        ["git", "-C", str(scanned.repo), "rev-parse", "HEAD"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    commit_change(scanned.repo, "later.txt")
    assert rerun(scanned, FAIL_TOOL="uv")[0].returncode != 0
    git(scanned.repo, "reset", "--hard", passed)

    result, calls = rerun(scanned)

    assert result.returncode == 0, result.stderr
    assert [c["tool"] for c in suite_calls(calls)] == ["npm", "uv"]


def test_reports_changed_since_the_passing_run_are_not_reused(scanned):
    (scanned.repo / "frontend/coverage/lcov.info").write_text("TN:changed\n")

    result, calls = rerun(scanned)

    assert result.returncode == 0, result.stderr
    assert [c["tool"] for c in suite_calls(calls)] == ["npm", "uv"]


def test_main_command_always_runs_the_suites(scanned):
    result, calls = rerun(scanned, "main")

    assert result.returncode == 0, result.stderr
    assert [c["tool"] for c in suite_calls(calls)] == ["npm", "uv"]
