# 03: Install office as a package with command scripts

Status: done
Blocked by: 02

Parent: [Backend hygiene](../spec.md)
Spec stories: 3, 4, 5

**What to build:** Make `office` an installed package built with `uv_build`, give each command a script, remove every `sys.path` workaround and leave one boot path for the API.

## Acceptance criteria

- [x] `[tool.uv] package = true` with the `uv_build` build backend, module `office` with module root `backend`. `uv.lock` is updated, and builds stay frozen.
- [x] `[project.scripts]` defines `office-worker`, `office-setup`, `office-recover-admin` and `office-recording-worker`. The `if __name__ == "__main__"` blocks are removed.
- [x] These workarounds are removed: pytest `pythonpath`, Alembic `prepend_sys_path`, Docker `ENV PYTHONPATH`, the conftest subprocess `PYTHONPATH`, and ty's temporary search path from ticket 02. Ruff sets `src = ["backend"]` and import sorting treats `office` as first-party.
- [x] `[tool.fastapi]` is deleted. `office/main.py` stays as the entry point, and the only boot path is `uvicorn office.main:app`. (Changed from deleting `main.py` and booting `create_app --factory`; see Comments.)
- [x] The runtime image installs the project and runs `.venv/bin` executables directly, not through `uv run`. The backend and worker commands in `compose.yaml` and `compose.release.yaml` use them. The image still runs as the unprivileged user, and does not ship uv.
- [x] Every caller of `python -m office.*` is moved to the scripts: compose files, `scripts/` (setup, deploy-host, verify-backup), tests (including the conftest template setup), the notifications Playwright helper and docs (`operations.md`, `backup-recovery.md`, `reference/notifications.md`, `reference/testing.md`).
- [x] `docs/reference/backend/runtime.md` is created, covering the package, scripts and single boot path, with Decisions.
- [x] Tests cover each script entry point resolving and starting (for example `--help` or a failure on missing configuration).
- [x] The runtime image builds, and `scripts/verify-stack.py start` brings backend, web and worker up healthy.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments

- 2026-12-21 (agent): Decisions changed with the developer before implementation:
  - `office/main.py` stays as the entry point (`app = create_app()`), and Docker boots `uvicorn office.main:app`. `[tool.fastapi]` is deleted: it was only read by the `fastapi` CLI, which the project does not install. `fastapi run` was rejected because it adds `fastapi-cli` to the runtime image only to wrap uvicorn.
  - `Dockerfile.backend` uses builder, test and runtime stages. The builder installs `office` non-editable into `/app/.venv`. The runtime copies only that environment plus `alembic.ini` and `backend/migrations`, with no uv and no source tree, and stays the last stage because releases build the default target. The test stage is editable so coverage keeps `backend/office` paths. `PYTHONUNBUFFERED=1` is set for every stage.
  - Moving `pyproject.toml` into `backend/` was considered and rejected; the reason is in `runtime.md`.
- 2026-12-21 (agent): Implemented, uncommitted for review. `uv_build==0.14.0` (latest on PyPI). CI's `uv sync --frozen --no-build` still installs the project and its scripts. Also removed `PYTHONPATH` from `verify-backup.py` and the backup-checks workflow, and the `prepend_sys_path` lines that `test_setup.py` wrote into its temporary `alembic.ini`. `src = ["backend"]` regrouped `office` imports into their own first-party group across the backend, tests and `scripts/verify-backup.py`. `deploy-host.py` calls the scripts by name. Rollback only runs `compose up` with the previous release's own compose file and image, so no older image runs the new commands. Checks: ty, `ruff check`, `ruff format --check`, full backend suite (354 passed), frontend prettier/eslint/check-types on the changed spec, runtime and test images built (runtime: user `office`, no uv, scripts on `PATH`), and `verify-stack.py start` brought db, backend, web and worker up healthy with `uvicorn office.main:app` and `office-worker` as PID 1. Sonar `scan` is pending until the changes are committed.
- 2026-12-21 (agent): Builder-stage Dockerfile verified. The runtime image is 354 MB (was 476 MB): user `office`, no uv, `office` imported from site-packages, `.venv` not writable by the app. `verify-stack.py start` was healthy, and `verify-stack.py run --suite backend --exclude-tooling-tests` passed 232 tests in the new test image. A full in-image run hits a collection error that predates this ticket: `backend/tests/test_mcp_config.py` reads `.codex/config.toml` at import time, and the test image does not copy it. It is on `main` too: it came in with f5a6e61 (Claude support, before this effort), whose import-time `parametrize` over `codex_server_names(...)` reads the file. `Dockerfile.backend` was the same on `main` and 8603116. Also, `-m "not repo_tooling"` does not avoid it because it happens during collection. The run above ignored that file. Not fixed here.
- 2026-12-21 (agent): Sonar `scan` on 5233e20 failed the quality gate on new security rating (C), from three `docker:S8541` findings: `uv sync` without `--no-build` in `Dockerfile.backend` can run third-party build scripts. Fixed, uncommitted: all four `uv sync` lines now use `--no-build --no-binary-package http-ece`, the same flags as CI. The locked `http-ece` publishes only an sdist and is the one named exception, and the first-party project is still built under `--no-build`. The runtime and test targets build, `office` imports from site-packages in the runtime image and from `backend/office` in the test image, `http_ece` imports, and the script test passes in the test image. Coverage on new code is 94.4%, with no hotspots or duplication. Rerun `scan` after committing.
- 2026-12-21 (agent): Sonar `scan` passed on `backend-hygiene` at 8b88086 (frontend 79 and backend 354 tests passed; quality gate OK).
