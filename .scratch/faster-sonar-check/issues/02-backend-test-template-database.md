# 02: Clone the backend test database from a template

Status: ready-for-agent
Type: task
Blocked by: 01

Part of the [Faster Sonar check spec](../spec.md).

## What to build

The `office` fixture in `backend/tests/conftest.py` runs `python -m office.setup` in a subprocess and creates a fresh database for every test. Run that setup once per test session into a template database, and give each test a `CREATE DATABASE … TEMPLATE` clone. Tests that use `database_url` directly still get an empty database. Check what `office.setup` does besides the database before you assume a clone is equivalent.

Measure `pytest` wall time and `--durations=20` before and after on this machine. Add `pytest-xdist` (latest stable, exact pin, lockfile updated) only if it gives a further clear gain and the whole suite passes reliably in parallel. If you add it, keep the CI and `sonar-check.py` invocations correct, coverage included.

## Acceptance criteria

- [ ] Whole backend suite passes, test count unchanged
- [ ] Before/after timings recorded under `## Comments` in this ticket
- [ ] Ruff passes
