# 01: One shared definition of Run statuses

Status: done
Blocked by: None

Parent: [Run lifecycle](../spec.md)
Spec stories: 13

**What to build:** The four Run statuses, and what counts as an active or an ended Run, are defined once. The backend uses these definitions instead of text typed by hand. Nothing changes for colleagues.

This comes first because the later tickets move the same lines.

## Acceptance criteria

- [x] `RunStatus` is a `StrEnum` next to the `Run` model, with `accepting`, `shopping`, `collected` and `cancelled`. "Active" (accepting, shopping) and "ended" (collected, cancelled) are each defined once beside it.
- [x] Python code in `backend/office` that sets or compares a Run status uses these definitions, including account code and push delivery. SQL text in the model's constraint and index may keep the literal text.
- [x] Push event types are left alone, although some share a word with a status: `event_type` values such as `"collected"` and `"cancelled"` are not Run statuses.
- [x] The column type, database rules, migrations and API responses are unchanged. The model/migration drift test passes without a new migration.
- [x] A test checks that the statuses in `RunStatus` are the ones that the database rule `runs_status_known` allows.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass.

## Comments

- Commit `06d371d`. `Run.status` stays typed as `str`: loaded values are plain strings and the spec keeps the
  column as `String(16)`.
- The Sonar scan of the finished branch passed on 2026-12-30, with 567 backend tests.
