"""Sonar check `prune-merged` and `cleanup` with real git and a fake API (synthetic data)."""

import json
import os
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any, ClassVar
from urllib.parse import parse_qs, urlparse

import pytest
from test_sonar_check import REPO, TOKEN

pytestmark = pytest.mark.repo_tooling

GIT_ENV = {
    "GIT_AUTHOR_NAME": "Synthetic",
    "GIT_AUTHOR_EMAIL": "synthetic@example.com",
    "GIT_COMMITTER_NAME": "Synthetic",
    "GIT_COMMITTER_EMAIL": "synthetic@example.com",
}


class FakeBranchApi(BaseHTTPRequestHandler):
    branches: ClassVar[list[dict[str, Any]]] = []
    deleted: ClassVar[list[str]] = []
    auth: ClassVar[list[str | None]] = []

    def respond(self, payload):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(payload).encode())

    def do_GET(self):
        type(self).auth.append(self.headers.get("Authorization"))
        if urlparse(self.path).path == "/api/project_branches/list":
            self.respond({"branches": type(self).branches})

    def do_POST(self):
        type(self).auth.append(self.headers.get("Authorization"))
        parsed = urlparse(self.path)
        if parsed.path == "/api/project_branches/delete":
            type(self).deleted.append(parse_qs(parsed.query)["branch"][0])
        self.respond({})

    def log_message(self, format, *args):
        pass


@pytest.fixture
def api():
    FakeBranchApi.branches, FakeBranchApi.deleted, FakeBranchApi.auth = [], [], []
    server = HTTPServer(("127.0.0.1", 0), FakeBranchApi)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    server.server_close()


def git(repo, *args):
    result = subprocess.run(
        ["git", *args],
        cwd=repo,
        env={**os.environ, **GIT_ENV},
        capture_output=True,
        text=True,
        check=True,
    )
    return result.stdout.strip()


def commit(repo, name):
    (repo / name).write_text(name)
    git(repo, "add", name)
    git(repo, "commit", "-m", name)
    return git(repo, "rev-parse", "HEAD")


@pytest.fixture
def repo(tmp_path):
    path = tmp_path / "repo"
    path.mkdir()
    git(path, "init", "-b", "main")
    commit(path, "base")
    return path


def sonar(repo, command, host=None, **env):
    return subprocess.run(
        [sys.executable, str(REPO / "scripts/sonar-check.py"), command],
        cwd=repo,
        env={
            **os.environ,
            "SONAR_TOKEN": TOKEN,
            **({"SONAR_HOST_URL": host} if host else {}),
            **env,
        },
        capture_output=True,
        text=True,
        check=False,
    )


def branch_entry(name, sha, is_main=False):
    return {"name": name, "isMain": is_main, "commit": {"sha": sha}}


def test_prune_merged_deletes_only_branches_analysed_in_main_history(repo, api):
    git(repo, "switch", "-c", "merged-feature")
    merged_sha = commit(repo, "merged")
    git(repo, "switch", "main")
    git(repo, "merge", "--ff-only", "merged-feature")
    git(repo, "switch", "-c", "unmerged-feature")
    unmerged_sha = commit(repo, "unmerged")
    git(repo, "switch", "main")
    main_sha = git(repo, "rev-parse", "main")
    FakeBranchApi.branches = [
        branch_entry("main", main_sha, is_main=True),
        branch_entry("merged-feature", merged_sha),
        branch_entry("unmerged-feature", unmerged_sha),
        branch_entry("rewritten-feature", "0" * 40),
    ]

    result = sonar(repo, "prune-merged", api)

    assert result.returncode == 0, result.stderr
    assert FakeBranchApi.deleted == ["merged-feature"]
    assert "Deleted merged-feature" in result.stdout
    assert "Kept unmerged-feature" in result.stdout
    assert "Kept rewritten-feature" in result.stdout
    assert TOKEN not in result.stdout + result.stderr
    assert all(header is not None and TOKEN in header for header in FakeBranchApi.auth)


def test_prune_merged_without_token_stops(repo, api):
    result = sonar(repo, "prune-merged", api, SONAR_TOKEN="")

    assert result.returncode == 1
    assert "SONAR_TOKEN" in result.stderr


def test_cleanup_deletes_merged_branch_and_switches_to_main(repo):
    git(repo, "switch", "-c", "sonar-check")
    commit(repo, "work")
    git(repo, "switch", "main")
    git(repo, "merge", "--ff-only", "sonar-check")
    git(repo, "switch", "sonar-check")

    result = sonar(repo, "cleanup", SONAR_HOST_URL="http://127.0.0.1:9")

    assert result.returncode == 0, result.stderr
    assert git(repo, "branch", "--show-current") == "main"
    assert git(repo, "branch", "--list", "sonar-check") == ""


def test_cleanup_refuses_unmerged_branch_with_guidance(repo):
    git(repo, "switch", "-c", "sonar-check")
    commit(repo, "work")

    result = sonar(repo, "cleanup")

    assert result.returncode == 1
    assert "not merged into main" in result.stderr
    assert "Merge" in result.stderr
    assert git(repo, "branch", "--list", "sonar-check") != ""


def test_cleanup_refuses_main(repo):
    result = sonar(repo, "cleanup")

    assert result.returncode == 1
    assert "main" in result.stderr
