# Backend

This guidance supplements the root `AGENTS.md` for the backend project, root Python configuration, and Python tooling elsewhere in the repository.

## Agent skills

Use `fastapi` (`.agents/skills/fastapi/SKILL.md`) when writing or reviewing FastAPI code.

## Errors

Reject a request by raising a domain error: a class in the feature's `errors.py` with a category from `office/errors.py` as its parent. Never raise `HTTPException` or build an error body by hand. Before adding or changing an error, read `docs/reference/backend/errors.md`.

## Access

Every route declares its access check with a name from `office/dependencies.py`, such as `LockedMember`. Before adding a route or changing an access rule, read `docs/reference/backend/access.md`.

## Runs

Change a Run only through `office/runs/lifecycle.py`. Before adding or changing an action on a Run, read `docs/reference/backend/runs.md`.

## Development tools

- Use uv for backend dependency management, Python installation, and virtual environment management. Run backend commands through `uv run` from the repository root, where `pyproject.toml` and `uv.lock` live.
- Use Ruff for backend static analysis, linting, and formatting. Run `uv run ruff check` and `uv run ruff format --check` before completing backend work, even when no commit is being made. The rule set and its reasons are in `docs/reference/backend/tooling.md`.
- Use ty for type checking all Python in `backend/`, `scripts/` and `infra/`. Run `uv run ty check` before completing backend work, even when no commit is being made. Its configuration and suppression rules are in `docs/reference/backend/tooling.md`.

## Versions and dependencies

- Pin the exact Python version in `.python-version` and declare the supported Python version in `pyproject.toml`.
- Pin all direct runtime and development dependencies to exact versions using `==` in backend dependency declarations.
- Commit `uv.lock` to pin transitive dependencies.

## Testing

- Add or update unit tests and integration tests for new or changed backend code, and run the relevant suites.
- Cover business rules, validation, error cases, and database interactions where applicable.
