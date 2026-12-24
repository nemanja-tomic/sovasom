"""Verify a disposable synthetic office, or retain it for interactive browser work."""

import argparse
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import uuid
from pathlib import Path
from typing import IO, cast

import httpx
from dotenv import dotenv_values, set_key
from sqlalchemy import URL

REPO = Path(__file__).resolve().parents[1]
STATE_ROOT = REPO / ".scratch/private/verification"
BROWSER_EMAIL = "browser@example.com"
BROWSER_PASSWORD = "synthetic browser password only"  # noqa: S105


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def npm_command():
    if sys.platform != "win32":
        return ["npm"]

    node = shutil.which("node.exe")
    launcher = shutil.which("npm.cmd")
    if node and launcher:
        # Keep Playwright arguments out of cmd.exe, including regex metacharacters.
        cli = Path(launcher).with_name("node_modules") / "npm/bin/npm-cli.js"
        if cli.is_file():
            return [node, str(cli)]

    raise FileNotFoundError("Install the project Node.js version with npm available on PATH.")


class TestStack:
    def __init__(self, root):
        self.root = root.resolve()
        self.config = self.root / ".env"
        self.state = self.root / "stack.json"
        metadata = json.loads(self.state.read_text())
        # Only state created by this harness can select a Compose project for cleanup.
        if metadata.get("version") != 1 or not re.fullmatch(
            r"office-test-[a-f0-9]{12}", metadata.get("project", "")
        ):
            raise ValueError("Not a verification stack state directory.")
        values = dotenv_values(self.config, interpolate=False)
        origin = values.get("PUBLIC_ORIGIN") or ""
        if not re.fullmatch(r"https://localhost:[0-9]+", origin):
            raise ValueError("Verification stacks must use a localhost HTTPS origin.")
        self.origin = origin
        # Operator Compose and app settings must never redirect this test stack.
        self.env = {
            key: value
            for key, value in os.environ.items()
            if not key.startswith(("COMPOSE_", "DATABASE_", "INITIAL_", "PERSISTENCE_"))
            and key
            not in {
                "PUBLIC_ORIGIN",
                "SITE_ADDRESS",
                "HTTP_PORT",
                "HTTPS_PORT",
                "PLAYWRIGHT_RUN_ID",
                "PERSISTED_SESSION_FILE",
            }
        }
        self.env.update(
            {
                "COMPOSE_PROJECT_NAME": metadata["project"],
                "COMPOSE_ENV_FILES": str(self.config),
                "E2E_BASE_URL": origin,
                "OFFICE_TEST_STACK": "1",
                "TEST_DATABASE_URL": URL.create(
                    "postgresql+psycopg",
                    username="office",
                    host="db",
                    database="office",
                    password=values["DATABASE_PASSWORD"],
                ).render_as_string(hide_password=False),
            }
        )

    @classmethod
    def create(cls):
        STATE_ROOT.mkdir(parents=True, exist_ok=True)
        root = STATE_ROOT / uuid.uuid4().hex
        root.mkdir(mode=0o700)
        config = root / ".env"
        config.touch(mode=0o600)
        https_port = str(free_port())
        for key, value in {
            "DATABASE_PASSWORD": "synthetic:p@ss/$word#${UNCHANGED}",
            "SITE_ADDRESS": "localhost",
            "PUBLIC_ORIGIN": f"https://localhost:{https_port}",
            "HTTP_PORT": str(free_port()),
            "HTTPS_PORT": https_port,
            "INITIAL_EMAIL": "colleague@example.com",
            "INITIAL_DISPLAY_NAME": "Test colleague",
            "INITIAL_PASSWORD": "synthetic password only",
        }.items():
            set_key(config, key, value)
        subprocess.run(
            [
                sys.executable,
                str(REPO / "scripts/local-tls.py"),
                "configure",
                "--env-file",
                str(config),
            ],
            check=True,
        )
        state = root / "stack.json"
        state.touch(mode=0o600)
        state.write_text(
            json.dumps({"version": 1, "project": "office-test-" + uuid.uuid4().hex[:12]})
        )
        return cls(root)

    def run(self, *args, **kwargs):
        return subprocess.run(args, cwd=kwargs.pop("cwd", REPO), env=self.env, check=True, **kwargs)

    def prepare(self):
        self.run(
            sys.executable, "scripts/setup.py", "--env-file", str(self.config), "--backup-gated"
        )
        runtime = dotenv_values(self.config, interpolate=False)
        assert not any(key.startswith("INITIAL_") for key in runtime)
        rendered = json.loads(
            self.run(
                "docker",
                "compose",
                "config",
                "--format",
                "json",
                capture_output=True,
                text=True,
            ).stdout
        )
        for name, service in rendered["services"].items():
            environment = service.get("environment", {})
            assert not any(key.startswith("INITIAL_") for key in environment)
            if name == "web":
                assert "DATABASE_PASSWORD" not in environment
                assert "POSTGRES_PASSWORD" not in environment
        for key, value in {
            "INITIAL_EMAIL": "changed@example.com",
            "INITIAL_DISPLAY_NAME": "Changed",
            "INITIAL_PASSWORD": "changed synthetic password",
        }.items():
            set_key(self.config, key, value)
        self.run(
            sys.executable, "scripts/setup.py", "--env-file", str(self.config), "--backup-gated"
        )
        assert not any(key.startswith("INITIAL_") for key in dotenv_values(self.config))
        assert (
            dotenv_values(self.config, interpolate=False)["DATABASE_PASSWORD"]
            == runtime["DATABASE_PASSWORD"]
        )
        self.create_browser_account()

    def create_browser_account(self):
        # Exercise normal application APIs, with no production test endpoint.
        # The origin is validated as localhost, served by the stack's self-signed certificate.
        with httpx.Client(
            base_url=self.origin,
            verify=False,  # noqa: S501
            timeout=30,
            trust_env=False,
        ) as client:
            token = client.get("/api/auth/csrf").json()["csrf_token"]
            identity = client.post(
                "/api/auth/login",
                json={
                    "email": "colleague@example.com",
                    "password": "synthetic password only",
                },
                headers={"Origin": self.origin, "X-CSRF-Token": token},
            )
            identity.raise_for_status()
            created = client.post(
                "/api/office/colleagues",
                json={
                    "email": BROWSER_EMAIL,
                    "display_name": "Browser test colleague",
                    "is_administrator": True,
                    "is_menu_maintainer": True,
                },
                headers={"Origin": self.origin, "X-CSRF-Token": identity.json()["csrf_token"]},
            )
            created.raise_for_status()
            client.cookies.clear()
            token = client.get("/api/auth/csrf").json()["csrf_token"]
            identity = client.post(
                "/api/auth/login",
                json={
                    "email": BROWSER_EMAIL,
                    "password": created.json()["temporary_password"],
                },
                headers={"Origin": self.origin, "X-CSRF-Token": token},
            )
            identity.raise_for_status()
            saved = client.post(
                "/api/auth/setup-password",
                json={"password": BROWSER_PASSWORD},
                headers={"Origin": self.origin, "X-CSRF-Token": identity.json()["csrf_token"]},
            )
            saved.raise_for_status()
        credentials = self.root / "browser-account.json"
        credentials.touch(mode=0o600)
        credentials.write_text(
            json.dumps({"url": self.origin, "email": BROWSER_EMAIL, "password": BROWSER_PASSWORD})
        )

    def browser(self, args, extra=()):
        run_id = uuid.uuid4().hex
        self.env["PLAYWRIGHT_RUN_ID"] = run_id
        command = [*npm_command(), "run", "test:e2e", "--", *extra]
        if args.grep:
            command.extend(["--grep", args.grep])
        if args.project:
            command.extend(["--project", args.project])
        if not args.diagnostic:
            self.run(*command, cwd=REPO / "frontend")
            return
        command.extend(["--workers=1", "--retries=0", "--trace=on"])
        directory = self.root / "diagnostics" / run_id
        directory.mkdir(parents=True, mode=0o700)
        print(f"Browser diagnostics: {directory}", flush=True)
        with (directory / "browser.log").open("w") as log:
            env = {**self.env, "DEBUG": "pw:browser"}
            # Keep diagnostics outside Playwright's self-cleaning output directory.
            with subprocess.Popen(
                command,
                cwd=REPO / "frontend",
                env=env,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                errors="replace",
            ) as process:
                # stdout=PIPE guarantees a stream.
                for line in cast(IO[str], process.stdout):
                    print(line, end="", flush=True)
                    log.write(line)
                    log.flush()
                code = process.wait()
        (directory / "artifacts.json").write_text(
            json.dumps(
                {
                    "exit_code": code,
                    "results": str(REPO / "frontend/test-results/e2e" / run_id),
                    "report": str(REPO / "frontend/playwright-report/e2e" / run_id),
                }
            )
        )
        if code:
            raise subprocess.CalledProcessError(code, command)

    def verify(self, args):
        if args.suite in {"all", "backend"}:
            selection = ["-m", "not repo_tooling"] if args.exclude_tooling_tests else []
            self.run(
                "docker",
                "compose",
                "--profile",
                "test",
                "run",
                "--build",
                "--rm",
                "backend-tests",
                "uv",
                "run",
                "--frozen",
                "pytest",
                "-q",
                *selection,
                *args.backend_test,
            )
        if args.suite in {"all", "e2e"}:
            self.browser(args, ["--grep-invert", "service restart"])
            # Focused runs must not unexpectedly run every project's restart checks.
            if args.grep or args.project or args.diagnostic:
                return
            self.env["PERSISTED_SESSION_FILE"] = str(self.root / "browser-session")
            self.env["PERSISTENCE_PHASE"] = "save"
            self.browser(args, ["--grep", "service restart"])
            self.run("docker", "compose", "restart", "db", "backend")
            self.run("docker", "compose", "up", "-d", "--wait", "backend", "web", "worker")
            self.env["PERSISTENCE_PHASE"] = "restore"
            self.browser(args, ["--grep", "service restart"])

    def stop(self):
        self.run("docker", "compose", "--profile", "test", "down", "--volumes", "--remove-orphans")
        # Keep logs for failed runs, but make accidental reuse of a stopped stack explicit.
        self.state.rename(self.root / "stopped.json")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "command", nargs="?", choices=["verify", "start", "run", "stop"], default="verify"
    )
    parser.add_argument(
        "--state", type=Path, help="State directory printed by start/--keep-running"
    )
    parser.add_argument("--suite", choices=["all", "backend", "e2e"], default="all")
    parser.add_argument("--grep", help="Playwright test-name regular expression")
    parser.add_argument("--project", choices=["chromium"])
    parser.add_argument(
        "--backend-test", action="append", default=[], help="pytest path or node ID"
    )
    parser.add_argument(
        "--exclude-tooling-tests",
        action="store_true",
        help="Skip Sonar and MCP tooling tests in the backend suite",
    )
    parser.add_argument(
        "--keep-running",
        action="store_true",
        help="Retain stack even after test failure; stop explicitly",
    )
    parser.add_argument(
        "--diagnostic",
        action="store_true",
        help="Capture browser process output and always record traces",
    )
    args = parser.parse_args()
    if args.command in {"run", "stop"} and not args.state:
        parser.error("run and stop require --state")
    if args.command in {"verify", "start"} and args.state:
        parser.error("--state is for run and stop; new stacks allocate their own directory")
    if args.diagnostic and (args.suite != "e2e" or not args.project or not args.grep):
        parser.error("--diagnostic requires --suite e2e, --project and --grep")
    if (args.grep or args.project) and args.suite == "backend":
        parser.error("--grep and --project select E2E tests")
    if (args.backend_test or args.exclude_tooling_tests) and args.suite == "e2e":
        parser.error("--backend-test and --exclude-tooling-tests select backend tests")
    stack = None
    try:
        stack = TestStack(args.state) if args.state else TestStack.create()
        print(f"Verification state: {stack.root}", flush=True)
        if args.command == "stop":
            stack.stop()
            return
        retained = args.command in {"start", "run"} or args.keep_running
        try:
            if args.command in {"verify", "start"}:
                stack.prepare()
                print(f"Browser account: {stack.root / 'browser-account.json'}", flush=True)
            if args.command != "start":
                stack.verify(args)
        finally:
            if not retained:
                stack.stop()
            else:
                print(
                    "Stack retained. Stop with: uv run --frozen python scripts/verify-stack.py "
                    f"stop --state {stack.root}",
                    flush=True,
                )
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        print(f"Verification failed: {error}", file=sys.stderr)
        raise SystemExit(
            error.returncode if isinstance(error, subprocess.CalledProcessError) else 1
        ) from None


if __name__ == "__main__":
    main()
