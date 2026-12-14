# 02: Clone the backend test database from a template

Status: done
Type: task
Blocked by: 01

Part of the [Faster Sonar check spec](../spec.md).

## What to build

The `office` fixture in `backend/tests/conftest.py` runs `python -m office.setup` in a subprocess and creates a fresh database for every test. Run that setup once per test session into a template database, and give each test a `CREATE DATABASE … TEMPLATE` clone. Tests that use `database_url` directly still get an empty database. Check what `office.setup` does besides the database before you assume a clone is equivalent.

Measure `pytest` wall time and `--durations=20` before and after on this machine. Add `pytest-xdist` (latest stable, exact pin, lockfile updated) only if it gives a further clear gain and the whole suite passes reliably in parallel. If you add it, keep the CI and `sonar-check.py` invocations correct, coverage included.

## Acceptance criteria

- [x] Whole backend suite passes, test count unchanged
- [x] Before/after timings recorded under `## Comments` in this ticket
- [x] Ruff passes

## Comments

- `office.setup --stdin` only migrates and bootstraps the database; it neither reads nor edits `.env`. A clone is therefore equivalent. Each test process now runs it once into a template database, and `office` tests get a `CREATE DATABASE … TEMPLATE` clone. Tests that use only `database_url` still get an empty database. Tests that use both get the same clone.
- Measured on this machine (14 cores) against one disposable `postgres:19.0` container, with the coverage options from `scan` (`--cov --cov-report=xml:coverage.xml --durations=20`). Every run passed 314 tests.

  | Run                                    | Wall time      |
  | -------------------------------------- | -------------- |
  | Before (setup subprocess per test)     | 943 s (15:43)  |
  | Template clone, serial                 | 752 s (12:32)  |
  | Template clone, `--numprocesses=auto`  | 173 s (2:53)   |

- `--durations=20` is the same before and after the template change. The slowest calls are tooling tests that spawn subprocesses, which the coverage subprocess patch slows down: `test_configure_github.py` at 30 s, 29 s and seven at 15 to 16 s, `test_local_tls.py` at 11 s and `test_backup.py` at 10 s. Per-test setup never reached the top 20, so most of the remaining serial time is tooling tests. pytest-xdist is the gain that remains.
- Added `pytest-xdist==3.9.0` (latest on PyPI). `scripts/sonar-check.py` passes `--numprocesses=auto` to every backend run, so CI `test-backend`, `main` and local `scan` all run in parallel. Each worker builds its own template. Three runs in a row with coverage passed. The coverage XML matches a serial run line for line: 2747 of 3183 lines, including `office/setup.py` and the script subprocesses. `sonar-check.py test-backend` without coverage takes 31 s.
