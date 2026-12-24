# 02: Add ty type checking

Status: done
Blocked by: 01

Parent: [Backend hygiene](../spec.md)
Spec stories: 1

**What to build:** Add ty as a pinned dev dependency, run it over all Python in pre-commit and CI, and fix every diagnostic.

## Acceptance criteria

- [x] ty is pinned with `==` in the dev dependency group at the latest stable release, verified against official sources when the ticket starts (1.5.0 when grilled). `pyproject.toml` and `uv.lock` are updated together.
- [x] ty configuration in `pyproject.toml` covers `backend/office`, `backend/migrations`, `backend/tests` and `scripts` with default rules. Until ticket 03 installs the package, it resolves `office` through a search path pointing at `backend`.
- [x] Every diagnostic is fixed (26 at grilling time, including `None` handling such as `runs/routes.py` calling `ended_at.isoformat()`). No baseline file, no blanket ignores. Any single-line suppression carries a stated reason.
- [x] `uv run --frozen ty check` runs in `.husky/pre-commit` and the CI backend job. A failure blocks the commit.
- [x] `AGENTS.md` (Commit checks) and `backend/AGENTS.md` require ty.
- [x] `docs/reference/backend/tooling.md` gains a ty section with a Decision entry: why ty (Astral toolchain, speed, FastAPI skill's pick) over mypy or pyright, and why annotation coverage is deferred.
- [x] Behaviour changes made to satisfy ty are covered by tests.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments

- 2026-12-20 (agent): Implemented on branch `backend-hygiene`, uncommitted for developer review. ty 1.5.0 was still the latest release on PyPI. It reported 27 diagnostics, all fixed:
  - Rebound parameters in `accounts/routes.py`: the re-read rows get their own names.
  - `NewColleague` is now a plain `BaseModel`. It had subclassed `Permissions`, which ty rejects because it narrowed the field types.
  - Two behaviour changes, each covered by new tests:
    - `scripts/local-tls.py`: a missing, corrupt or non-EC CA now raises `LocalTlsError` with guidance instead of `AttributeError` or a raw `ValueError`, covered in `test_local_tls.py`.
    - `scripts/verify-stack.py`: a state `.env` without `PUBLIC_ORIGIN` now gets the localhost-origin `ValueError` instead of a `KeyError`, covered in `test_verify_stack.py`.
  - Test typing fixes: a `SonarCli` dataclass replaces the function attributes, and `log_message` overrides use the base signature.
  - Four `typing.cast` calls, each with a comment naming the invariant that ty cannot see: the `webpush` return value, the history `ended_at` filter, and `Popen` `stdout=PIPE` in `sonar-check.py` and `verify-stack.py`.

  ty also covers `infra/`, which already passed, so that "all Python" holds; `infra/check_teardown.py` is the only Python file outside the four listed paths. No baseline file and no `ty: ignore`. ty, `ruff check`, `ruff format --check` and the full backend suite (347 passed) pass.
- 2026-12-21 (agent): Sonar `scan` passed on `backend-hygiene` at 8603116 (frontend 79 and backend 350 tests passed; quality gate OK, no new-code issues or hotspots). Review follow-ups in that commit: `delivery.py` reads the push status through a small `PushResponse` protocol instead of importing `requests`, and `NewColleague` stays a standalone model, matching the FastAPI/SQLModel create-vs-update pattern.
