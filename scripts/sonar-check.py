"""Run the SonarQube Cloud analysis that gates the release of `main`."""

import argparse
import contextlib
import fnmatch
import hashlib
import json
import os
import socket
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import IO, cast

REPO = Path(__file__).resolve().parents[1]
NPM = "npm.cmd" if sys.platform == "win32" else "npm"
# The only place the scanner version is defined; the build server calls this script.
SCANNER_IMAGE = "sonarsource/sonar-scanner-cli:12.5.0.4351_8.5.0"
DEFAULT_HOST = "https://sonarcloud.io"
POSTGRES_IMAGE = "postgres:19.0"
SCANNER_GATE_MARKER = "QUALITY GATE STATUS"
PAGE_SIZE = 500
COVERAGE_REPORTS = ("coverage.xml", "frontend/coverage/lcov.info")
# Ignored like the reports; written only after both suites pass on a clean commit.
COVERAGE_RECORD = REPO / "coverage" / "sonar-check.json"
# Paths inside the scanner container; the truststore path is the image's default location.
CA_BUNDLE = "/opt/corporate-ca.pem"
TRUSTSTORE = "/opt/sonar-scanner/.sonar/ssl/truststore.p12"
# Builds one PKCS12 truststore from the JVM defaults plus every certificate in the bundle in a
# single JVM, because one keytool run per certificate takes minutes under emulation.
TRUSTSTORE_BUILDER = """\
set -euo pipefail
bundle=$1 truststore=$2 secret=$3
shift 3
mkdir -p "$(dirname "$truststore")"
cat > "$HOME/Truststore.java" <<'EOF'
import java.io.*;
import java.security.KeyStore;
import java.security.cert.CertificateFactory;
import java.util.Collections;

class Truststore {
    public static void main(String[] args) throws Exception {
        char[] secret = args[3].toCharArray();
        // Reading trusted certificates needs no secret; null skips the integrity check.
        KeyStore defaults = KeyStore.getInstance(new File(args[0]), (char[]) null);
        KeyStore store = KeyStore.getInstance("PKCS12");
        store.load(null, secret);
        for (String alias : Collections.list(defaults.aliases())) {
            store.setCertificateEntry(alias, defaults.getCertificate(alias));
        }
        int index = 0;
        try (InputStream in = new FileInputStream(args[1])) {
            for (var cert : CertificateFactory.getInstance("X.509").generateCertificates(in)) {
                store.setCertificateEntry("corporate-ca-" + index++, cert);
            }
        }
        try (OutputStream out = new FileOutputStream(args[2])) {
            store.store(out, secret);
        }
        System.out.println("Trusting " + index + " certificates from SSL_CERT_FILE.");
    }
}
EOF
java "$HOME/Truststore.java" "$JAVA_HOME/lib/security/cacerts" "$bundle" "$truststore" "$secret"
exec /usr/bin/entrypoint.sh "$@"
"""


def run(command, cwd=REPO, env=None, stdout=None):
    return subprocess.run(command, cwd=cwd, env=env, stdout=stdout, check=False).returncode == 0


def backend_tests(*args, database_url=None):
    database = contextlib.nullcontext(database_url) if database_url else disposable_postgres()
    with database as url:
        if url is None:
            print("Could not start the disposable PostgreSQL container.", file=sys.stderr)
            return False
        env = {**os.environ, "TEST_DATABASE_URL": url}
        return run(["uv", "run", "--frozen", "pytest", "--numprocesses=auto", *args], env=env)


def test_backend_command():
    return int(not backend_tests())


def coverage_reports(database_url=None):
    # The frontend suite is much faster, so its failures surface before the backend suite runs.
    frontend = run([NPM, "run", "test", "--", "--coverage"], REPO / "frontend")
    return frontend and backend_tests(
        "--cov", "--cov-report=xml:coverage.xml", database_url=database_url
    )


def coverage_record(commit):
    return {
        "commit": commit,
        "reports": {
            name: hashlib.sha256((REPO / name).read_bytes()).hexdigest()
            for name in COVERAGE_REPORTS
        },
    }


def reusable_coverage(commit):
    """Return whether the reports on disk come from a passing run of both suites on commit."""
    try:
        return json.loads(COVERAGE_RECORD.read_text()) == coverage_record(commit)
    except OSError, ValueError:
        return False


def branch_coverage_reports():
    """Generate the coverage reports, reusing those of a passing run on the same commit."""
    commit = git_output("rev-parse", "HEAD", cwd=REPO)[1]
    if reusable_coverage(commit):
        print(f"Reusing coverage reports from the passing run on commit {commit[:12]}.")
        return True
    COVERAGE_RECORD.unlink(missing_ok=True)
    if not coverage_reports():
        return False
    COVERAGE_RECORD.parent.mkdir(exist_ok=True)
    COVERAGE_RECORD.write_text(json.dumps(coverage_record(commit)))
    return True


def require_token(guidance):
    if os.environ.get("SONAR_TOKEN"):
        return True
    print(f"SONAR_TOKEN is not set. {guidance}", file=sys.stderr)
    return False


def sonar_host():
    return os.environ.get("SONAR_HOST_URL") or DEFAULT_HOST


def corporate_ca_bundle():
    """Return the absolute path of the exported CA bundle, or None when none is exported."""
    # Docker rejects a relative bind-mount source.
    bundle = os.environ.get("SSL_CERT_FILE")
    return os.path.abspath(bundle) if bundle else None


def scanner_command(host, arguments):
    # Environment pass-through keeps the token out of the command line.
    command = [
        "docker",
        "run",
        "--rm",
        "-e",
        "SONAR_TOKEN",
        "-e",
        f"SONAR_HOST_URL={host}",
        "-v",
        f"{REPO}:/usr/src",
    ]
    bundle = corporate_ca_bundle()
    if not bundle:
        return [*command, SCANNER_IMAGE, *arguments]
    # Behind a TLS-inspecting proxy the scanner must trust the CA bundle the developer exports.
    # The throwaway store holds only public certificates; a random secret avoids a fixed credential.
    secret = uuid.uuid4().hex
    return [
        *command,
        "--mount",
        f"type=bind,source={bundle},target={CA_BUNDLE},readonly",
        "--entrypoint",
        "bash",
        SCANNER_IMAGE,
        "-c",
        TRUSTSTORE_BUILDER,
        "trust-corporate-ca",
        CA_BUNDLE,
        TRUSTSTORE,
        secret,
        f"-Dsonar.scanner.truststorePath={TRUSTSTORE}",
        f"-Dsonar.scanner.truststorePassword={secret}",
        "-Dsonar.scanner.connectTimeout=60",
        "-Dsonar.scanner.socketTimeout=300",
        "-Dsonar.scanner.responseTimeout=300",
        *arguments,
    ]


def scan(host, extra_arguments=()):
    """Run the scanner, echoing its output. Return (succeeded, reached_gate)."""
    command = scanner_command(host, ["-Dsonar.qualitygate.wait=true", *extra_arguments])
    reached_gate = False
    with subprocess.Popen(
        command, cwd=REPO, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True
    ) as process:
        # stdout=PIPE guarantees a stream.
        for line in cast(IO[str], process.stdout):
            print(line, end="", flush=True)
            reached_gate = reached_gate or SCANNER_GATE_MARKER in line
    return process.returncode == 0, reached_gate


def main_command():
    if not require_token("Export the SonarQube Cloud token."):
        return 1
    host = sonar_host()
    if not coverage_reports(os.environ.get("TEST_DATABASE_URL")):
        print("Test suites failed; not scanning.", file=sys.stderr)
        return 1
    if not scan(host)[0]:
        print("SonarQube Cloud analysis or quality gate failed.", file=sys.stderr)
        return 1
    print("Quality gate passed.")
    return 0


def git_output(*args, cwd=None):
    """Return the exit code and stripped stdout of a git command (current directory by default)."""
    result = subprocess.run(["git", *args], cwd=cwd, check=False, capture_output=True, text=True)
    return result.returncode, result.stdout.strip()


def is_ancestor(commit, descendant, cwd=None):
    # An unknown commit (for example after a rewrite) is simply not an ancestor.
    return git_output("merge-base", "--is-ancestor", commit, descendant, cwd=cwd)[0] == 0


def project_key():
    for line in (REPO / "sonar-project.properties").read_text().splitlines():
        if line.startswith("sonar.projectKey="):
            return line.split("=", 1)[1].strip()
    raise SystemExit("sonar.projectKey is missing from sonar-project.properties.")


# --- scan: local scan of the current branch ---


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@contextlib.contextmanager
def disposable_postgres():
    """Yield a TEST_DATABASE_URL for a synthetic PostgreSQL container removed on exit."""
    name = f"sonar-check-{uuid.uuid4().hex[:8]}"
    port = free_port()
    password = uuid.uuid4().hex
    try:
        started = run(
            [
                "docker",
                "run",
                "-d",
                "--name",
                name,
                "-e",
                "POSTGRES_DB=office",
                "-e",
                "POSTGRES_USER=office",
                "-e",
                "POSTGRES_PASSWORD",
                "-p",
                f"127.0.0.1:{port}:5432",
                POSTGRES_IMAGE,
            ],
            env={**os.environ, "POSTGRES_PASSWORD": password},
        )
        ready = started and wait_for_postgres(name)
        yield (f"postgresql+psycopg://office:{password}@127.0.0.1:{port}/office" if ready else None)
    finally:
        run(["docker", "rm", "-f", name])


def wait_for_postgres(name, attempts=60):
    # The image first runs a temporary server reachable only through its socket, so ask over TCP.
    query = ["docker", "exec", name, "psql", "-h", "127.0.0.1", "-U", "office", "-d", "office"]
    for _ in range(attempts):
        if run([*query, "-c", "select 1"]):
            return True
        time.sleep(1)
    return False


def tls_context():
    """Return the TLS context for SonarQube Cloud requests; None keeps urllib's default."""
    bundle = corporate_ca_bundle()
    if not bundle:
        return None
    context = ssl.create_default_context(cafile=bundle)
    # Python 3.13+ applies strict RFC 5280 checks that TLS-inspecting proxy CAs often fail, for
    # example a non-critical Basic Constraints extension. Chain and hostname checks stay on.
    context.verify_flags &= ~ssl.VERIFY_X509_STRICT
    return context


def sonar_api(host, path, params, method="GET"):
    request = urllib.request.Request(  # noqa: S310
        f"{host}{path}?{urllib.parse.urlencode(params)}",
        method=method,
        data=b"" if method == "POST" else None,
        headers={"Authorization": f"Bearer {os.environ['SONAR_TOKEN']}"},
    )
    with urllib.request.urlopen(request, timeout=60, context=tls_context()) as response:  # noqa: S310
        body = response.read()
    return json.loads(body) if body else {}


def sonar_pages(host, path, field, params):
    """Collect `field` from every page of a SonarQube Cloud list endpoint."""
    items = []
    page = 1
    while True:
        body = sonar_api(host, path, {**params, "p": page, "ps": PAGE_SIZE})
        batch = body.get(field, [])
        items += batch
        total = body.get("paging", {}).get("total")
        if not batch or total is None or len(items) >= total:
            return items
        page += 1


def finding_line(item, rule, severity):
    path = item["component"].split(":", 1)[-1]
    return f"{path}:{item.get('line', 0)} {item[rule]} {item[severity]} {item['message']}"


def new_code_findings(host, key, branch):
    scope = {"branch": branch, "inNewCodePeriod": "true"}
    issues = sonar_pages(
        host, "/api/issues/search", "issues", {"componentKeys": key, "resolved": "false", **scope}
    )
    hotspots = sonar_pages(
        host,
        "/api/hotspots/search",
        "hotspots",
        {"projectKey": key, "status": "TO_REVIEW", **scope},
    )
    return [finding_line(i, "rule", "severity") for i in issues] + [
        finding_line(h, "ruleKey", "vulnerabilityProbability") for h in hotspots
    ]


def precondition_failure(branch):
    """Return the refusal message when the local scan could differ from the build server's."""
    # The untracked issue tracker holds the specs and is not scanned, so it is not "dirty".
    lines = git_output("status", "--porcelain", "--", ".", ":(exclude).scratch", cwd=REPO)[
        1
    ].splitlines()
    if lines:
        untracked = any(line.startswith("??") for line in lines)
        tracked = any(not line.startswith("??") for line in lines)
        kind = " and ".join(
            [*(["uncommitted"] if tracked else []), *(["untracked"] if untracked else [])]
        )
        return f"The working tree has {kind} changes. Commit them first (or remove them)."
    if git_output("fetch", "origin", "main", cwd=REPO)[0] != 0:
        return "Could not fetch origin/main. Check the network and the origin remote."
    if not is_ancestor("origin/main", "HEAD", cwd=REPO):
        return (
            f"Branch {branch} does not contain the latest origin/main. Merge origin/main into it."
        )
    if fnmatch.fnmatchcase(branch, "branch-*") or fnmatch.fnmatchcase(branch, "release-*"):
        return (
            f"Branch name {branch} matches SonarQube Cloud's long-lived pattern "
            "(branch-* or release-*). Rename it to the spec's feature slug."
        )
    if not (REPO / ".scratch" / branch / "spec.md").is_file():
        return (
            f"No spec found at .scratch/{branch}/spec.md. "
            "Name the branch after the spec's feature slug."
        )
    return None


def preflight_failure(host):
    """Return the refusal message when the scan would fail for an environment reason."""
    # Without --all, npm ls ignores missing transitive packages.
    if not run([NPM, "ls", "--all"], REPO / "frontend", stdout=subprocess.DEVNULL):
        return (
            "Frontend dependencies do not match package.json "
            "(missing, extraneous or invalid packages). Run npm ci in frontend/, then rerun."
        )
    return corporate_ca_failure() or sonar_connection_failure(host)


def corporate_ca_failure():
    bundle = corporate_ca_bundle()
    if not bundle:
        return None
    if not os.path.isfile(bundle):
        return (
            f"SSL_CERT_FILE points to {bundle}, which is not a file. "
            "Export the path of your organization's PEM CA bundle."
        )
    # Docker splits the --mount value on commas.
    if "," in bundle:
        return (
            f"The SSL_CERT_FILE path {bundle} contains a comma, which Docker cannot mount. "
            "Move or link the bundle to a path without commas and export that path."
        )
    return None


def sonar_connection_failure(host):
    try:
        valid = sonar_api(host, "/api/authentication/validate", {}).get("valid") is True
    except urllib.error.HTTPError as error:
        if error.code not in (401, 403):
            return unreachable(host, error)
        valid = False
    except OSError as error:
        return unreachable(host, error)
    except ValueError:
        # A proxy sign-in or block page answers with HTML instead of the API's JSON.
        return unreachable(host, "the response was not JSON, so a proxy may have answered")
    if not valid:
        return (
            f"SONAR_TOKEN is not valid for {host}. Generate a new token "
            "(see docs/reference/sonarqube-cloud.md) and export it."
        )
    return None


def unreachable(host, error):
    return (
        f"Could not reach SonarQube Cloud at {host}: {error}. Check the network, "
        "SONAR_HOST_URL and, behind a TLS-inspecting proxy, SSL_CERT_FILE."
    )


def scan_command():
    if not require_token(
        "Create a SonarQube Cloud token and export it (see docs/reference/sonarqube-cloud.md)."
    ):
        return 1
    branch = git_output("rev-parse", "--abbrev-ref", "HEAD", cwd=REPO)[1]
    if branch == "main":
        print(
            "Refusing to scan main. Switch to the spec branch for your ticket "
            "(git switch -c <spec-slug>).",
            file=sys.stderr,
        )
        return 1
    failure = precondition_failure(branch)
    if failure:
        print(f"Refusing to scan: {failure}", file=sys.stderr)
        return 1
    host = sonar_host()
    key = project_key()
    failure = preflight_failure(host)
    if failure:
        print(f"Refusing to scan: {failure}", file=sys.stderr)
        return 1
    if not branch_coverage_reports():
        print("Test suites failed; not scanning.", file=sys.stderr)
        return 1
    scanned, reached_gate = scan(host, [f"-Dsonar.branch.name={branch}"])
    # A failed gate still fails the scanner; any other failure leaves no fresh result to read.
    if not scanned and not reached_gate:
        print(
            "The scanner failed before the quality gate was evaluated; "
            "not reading results (they would be stale).",
            file=sys.stderr,
        )
        return 1
    try:
        gate = sonar_api(
            host, "/api/qualitygates/project_status", {"projectKey": key, "branch": branch}
        )["projectStatus"]["status"]
        findings = new_code_findings(host, key, branch)
    except OSError as error:
        print(f"Could not read the result from SonarQube Cloud: {error}", file=sys.stderr)
        return 1
    print(f"Quality gate: {gate}")
    print("\n".join(findings))
    print(f"{host}/dashboard?{urllib.parse.urlencode({'id': key, 'branch': branch})}")
    return 0 if scanned and gate == "OK" else 1


# --- Branch cleanup: prune-merged (build server) and cleanup (local) ---


def prune_merged_command():
    if not require_token("Export the SonarQube Cloud token."):
        return 1
    host = sonar_host()
    key = project_key()
    main_commit = git_output("rev-parse", "HEAD")[1]
    try:
        branches = sonar_pages(host, "/api/project_branches/list", "branches", {"project": key})
        for branch in branches:
            if branch.get("isMain"):
                continue
            name = branch["name"]
            if is_ancestor(branch.get("commit", {}).get("sha", ""), main_commit):
                sonar_api(
                    host,
                    "/api/project_branches/delete",
                    {"project": key, "branch": name},
                    method="POST",
                )
                print(f"Deleted {name}: its analysed commit is in main.")
            else:
                print(f"Kept {name}: its analysed commit is not in main.")
    except (OSError, ValueError, KeyError) as error:
        print(f"Pruning SonarQube Cloud branches failed: {error}", file=sys.stderr)
        return 1
    return 0


def cleanup_command():
    branch = git_output("branch", "--show-current")[1]
    if not branch or branch == "main":
        print("Check out the spec branch to clean up; main is never deleted.", file=sys.stderr)
        return 1
    if not is_ancestor(branch, "main"):
        print(
            f"Branch {branch} is not merged into main. "
            "Merge it into main first, then rerun cleanup.",
            file=sys.stderr,
        )
        return 1
    if subprocess.run(["git", "switch", "main"], check=False).returncode != 0:
        return 1
    if subprocess.run(["git", "branch", "-d", branch], check=False).returncode != 0:
        return 1
    print(f"Deleted local branch {branch}.")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command")
    commands.add_parser("scan", help="Scan the current branch locally (default)")
    commands.add_parser("main", help="Scan main with coverage and wait for the quality gate")
    commands.add_parser("prune-merged", help="Delete SonarQube Cloud branches merged into main")
    commands.add_parser("cleanup", help="Delete the current local branch once merged into main")
    commands.add_parser("test-backend", help="Run backend tests against disposable PostgreSQL")
    arguments = parser.parse_args()
    handlers = {
        "scan": scan_command,
        "main": main_command,
        "prune-merged": prune_merged_command,
        "cleanup": cleanup_command,
        "test-backend": test_backend_command,
    }
    sys.exit(handlers[arguments.command or "scan"]())


if __name__ == "__main__":
    main()
