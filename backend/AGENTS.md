# Backend

This guidance supplements the root `AGENTS.md` for the backend project, root Python configuration, and Python tooling elsewhere in the repository.

## Agent skills

Use `fastapi` (`.agents/skills/fastapi/SKILL.md`) when writing or reviewing FastAPI code.

## Development tools

- Use uv for backend dependency management, Python installation, and virtual environment management. Run backend commands through `uv run` from the repository root, where `pyproject.toml` and `uv.lock` live.
- Use Ruff for backend static analysis and linting. Run `uv run ruff check` before completing backend work, even when no commit is being made.

## Versions and dependencies

- Pin the exact Python version in `.python-version` and declare the supported Python version in `pyproject.toml`.
- Pin all direct runtime and development dependencies to exact versions using `==` in backend dependency declarations.
- Commit `uv.lock` to pin transitive dependencies.

## Testing

- Add or update unit tests and integration tests for new or changed backend code, and run the relevant suites.
- Cover business rules, validation, error cases, and database interactions where applicable.
