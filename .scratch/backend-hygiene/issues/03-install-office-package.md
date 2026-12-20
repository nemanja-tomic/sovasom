# 03: Install office as a package with command scripts

Status: ready-for-agent
Blocked by: 02

Parent: [Backend hygiene](../spec.md)
Spec stories: 3, 4, 5

**What to build:** Make `office` an installed package built with `uv_build`, give each command a script, remove every `sys.path` workaround and leave one boot path for the API.

## Acceptance criteria

- [ ] `[tool.uv] package = true` with the `uv_build` build backend, module `office` with module root `backend`. `uv.lock` is updated, and builds stay frozen.
- [ ] `[project.scripts]` defines `office-worker`, `office-setup`, `office-recover-admin` and `office-recording-worker`. The `if __name__ == "__main__"` blocks are removed.
- [ ] These workarounds are removed: pytest `pythonpath`, Alembic `prepend_sys_path`, Docker `ENV PYTHONPATH`, the conftest subprocess `PYTHONPATH`, and ty's temporary search path from ticket 02. Ruff sets `src = ["backend"]` and import sorting treats `office` as first-party.
- [ ] `office/main.py` and `[tool.fastapi]` are deleted. The only boot path is `uvicorn office.app:create_app --factory`.
- [ ] The runtime image installs the project and runs `.venv/bin` executables directly, not through `uv run`. The backend and worker commands in `compose.yaml` and `compose.release.yaml` use them. The image still runs as the unprivileged user.
- [ ] Every caller of `python -m office.*` is moved to the scripts: compose files, `scripts/` (setup, deploy-host, verify-backup), tests (including the conftest template setup), the notifications Playwright helper and docs (`operations.md`, `backup-recovery.md`, `reference/notifications.md`, `reference/testing.md`).
- [ ] `docs/reference/backend/runtime.md` is created, covering the package, scripts and single boot path, with Decisions.
- [ ] Tests cover each script entry point resolving and starting (for example `--help` or a failure on missing configuration).
- [ ] The runtime image builds, and `scripts/verify-stack.py start` brings backend, web and worker up healthy.
- [ ] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments
