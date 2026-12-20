# 08: Fail on model/migration drift

Status: ready-for-agent
Blocked by: 03

Parent: [Backend hygiene](../spec.md)
Spec stories: 15

**What to build:** A backend test that migrates an empty database to head and fails on any difference between the models and the migrated schema, and fixes any drift it finds.

## Acceptance criteria

- [ ] A pytest test in the backend suite migrates a fresh test database to head and runs Alembic's metadata comparison against `Base.metadata` with every model registered. It fails with the list of differences when any exist.
- [ ] Any drift found on first run (for example around `runs.runner_id` nullability) is fixed in the models or with a new migration, whichever matches production's actual schema.
- [ ] The test runs in CI and `sonar-check scan` through the existing suite, with no new CI step.
- [ ] A deliberate model change without a migration makes the test fail (shown once while developing, not committed).
- [ ] `docs/reference/backend/database.md` is created with the drift test: what it covers, and that Alembic does not compare CHECK constraints or names. Its Decisions cover a suite test over a separate CI step.
- [ ] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments
