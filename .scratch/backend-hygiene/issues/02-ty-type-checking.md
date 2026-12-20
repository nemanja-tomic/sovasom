# 02: Add ty type checking

Status: ready-for-agent
Blocked by: 01

Parent: [Backend hygiene](../spec.md)
Spec stories: 1

**What to build:** Add ty as a pinned dev dependency, run it over all Python in pre-commit and CI, and fix every diagnostic.

## Acceptance criteria

- [ ] ty is pinned with `==` in the dev dependency group at the latest stable release, verified against official sources when the ticket starts (1.5.0 when grilled). `pyproject.toml` and `uv.lock` are updated together.
- [ ] ty configuration in `pyproject.toml` covers `backend/office`, `backend/migrations`, `backend/tests` and `scripts` with default rules. Until ticket 03 installs the package, it resolves `office` through a search path pointing at `backend`.
- [ ] Every diagnostic is fixed (26 at grilling time, including `None` handling such as `runs/routes.py` calling `ended_at.isoformat()`). No baseline file, no blanket ignores. Any single-line suppression carries a stated reason.
- [ ] `uv run --frozen ty check` runs in `.husky/pre-commit` and the CI backend job. A failure blocks the commit.
- [ ] `AGENTS.md` (Commit checks) and `backend/AGENTS.md` require ty.
- [ ] `docs/reference/backend/tooling.md` gains a ty section with a Decision entry: why ty (Astral toolchain, speed, FastAPI skill's pick) over mypy or pyright, and why annotation coverage is deferred.
- [ ] Behaviour changes made to satisfy ty are covered by tests.
- [ ] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments
