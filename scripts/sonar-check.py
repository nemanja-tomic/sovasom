"""Run the SonarQube Cloud analysis that gates the release of `main`."""

import argparse
import contextlib
import fnmatch
import json
import os
import socket
import subprocess
import sys
import time
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
# The only place the scanner version is defined; the build server calls this script.
SCANNER_IMAGE = "sonarsource/sonar-scanner-cli:12.5.0.4351_8.5.0"
DEFAULT_HOST = "https://sonarcloud.io"
POSTGRES_IMAGE = "postgres:19.0"
SCANNER_GATE_MARKER = "QUALITY GATE STATUS"
PAGE_SIZE = 500


def run(command, cwd=None, env=None):
    return subprocess.run(command, cwd=cwd or REPO, env=env, check=False).returncode == 0


def backend_tests(*args, database_url=None):
    database = contextlib.nullcontext(database_url) if database_url else disposable_postgres()
    with database as url:
        if url is None:
            print("Could not start the disposable PostgreSQL container.", file=sys.stderr)
            return False
        env = {**os.environ, "TEST_DATABASE_URL": url}
        return run(["uv", "run", "--frozen", "pytest", *args], env=env)


def test_backend_command():
    return int(not backend_tests())


def coverage_reports(database_url=None):
    backend = backend_tests("--cov", "--cov-report=xml:coverage.xml", database_url=database_url)
    return backend and run(["npm", "run", "test", "--", "--coverage"], REPO / "frontend")


def require_token(guidance):
    if os.environ.get("SONAR_TOKEN"):
        return True
    print(f"SONAR_TOKEN is not set. {guidance}", file=sys.stderr)
    return False


def sonar_host():
    return os.environ.get("SONAR_HOST_URL") or DEFAULT_HOST


def scan(host, extra_arguments=()):
    """Run the scanner, echoing its output. Return (succeeded, reached_gate)."""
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
        SCANNER_IMAGE,
        "-Dsonar.qualitygate.wait=true",
        *extra_arguments,
    ]
    reached_gate = False
    with subprocess.Popen(  # noqa: S603
        command, cwd=REPO, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True
    ) as process:
        for line in process.stdout:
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


def sonar_api(host, path, params, method="GET"):
    request = urllib.request.Request(  # noqa: S310
        f"{host}{path}?{urllib.parse.urlencode(params)}",
        method=method,
        data=b"" if method == "POST" else None,
        headers={"Authorization": f"Bearer {os.environ['SONAR_TOKEN']}"},
    )
    with urllib.request.urlopen(request, timeout=60) as response:  # noqa: S310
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
    if not coverage_reports():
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
