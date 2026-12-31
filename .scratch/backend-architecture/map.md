# Backend architecture review follow-up

Label: wayfinder:map

Source: [Architecture review: sovasom backend](review.html), 20 December 2026.

## Destination

Work through the review's deepening candidates and standards findings as a sequence of small specs, each grilled, specified, ticketed and shipped on its own. This map tracks the order, what each spec absorbs from the review, and what has been parked so nothing from the review is dropped between specs.

## Notes

- Specs run one at a time in the order below. Each spec has its own `.scratch/<feature-slug>/` directory and branch, following the branching strategy in `AGENTS.md`.
- Hygiene comes first because its checks (Ruff, ty, drift test, logging) are the safety net for the refactors after it.
- The review's top recommendation is candidate 2 (transactions and domain errors) as the first step of candidate 1 (Run lifecycle). They follow hygiene in that order.
- Review candidate 6 (packaging, entry points, lifespan) is absorbed into Backend hygiene.
- Use `GLOSSARY.md` terminology. Record a decision as an ADR in `docs/adr/` only when it is hard to reverse, surprising without context and the result of a real trade-off. Other backend decisions go in the "Decisions" section of the relevant `docs/reference/backend/*.md` file.

## Planned specs

1. **Backend hygiene** (`backend-hygiene`): Ruff rules and format check, ty, packaging and entry points, runtime builder and lifespan, configuration constants, JSON logging with request IDs, worker guard and heartbeat, model/migration drift test, constraint naming convention. See [spec](../backend-hygiene/spec.md).
2. **Transactions and domain errors** (`transactions-and-domain-errors`, review candidate 2): the session dependency owns commit and rollback and commits before the response is sent, and typed domain errors have one translating handler. See [spec](../transactions-and-domain-errors/spec.md).
   - Closing due runs stays in the request's transaction. The review proposed its own transaction, but that releases the office lock before the request acts on the run, so a run could pass its closing deadline unnoticed.
   - Also carries: validation messages that reach the client, `IntegrityError` mapped by constraint name, Ruff `TRY`, and a fix for menu streams that each hold a database connection.
3. **Run lifecycle** (`run-lifecycle`, review candidate 1): one module owns every Run transition and its side effects. See [spec](../run-lifecycle/spec.md).
   - Also carries: removing the `run_close_jobs` table, and `RunStatus` as the first of the parked StrEnum domain values.
4. **Office access** (`office-access`, review candidate 3): one access module and typed dependency aliases. See [spec](../office-access/spec.md).
   - [ADR 0002](../../docs/adr/0002-one-office-lock.md) answers the review's question about the office-wide `Installation` lock: every change keeps it, and reads no longer take it.
   - Also carries: sending a push without holding the office lock, which the review missed, roles as the second of the parked StrEnum domain values, and typed names for the clock and settings.
5. **Response schemas as the HTTP interface** (review candidate 4): Pydantic response models, OpenAPI export, generated frontend client, one Money type.
   - Also carries: removing `/api/office/home`, which only repeats the access check of `/api/auth/session`. App windows open during the release would show "Connection lost" until reloaded, so plan for them.
6. **Push delivery category policies** (review candidate 5): delivery engine with per-category policies, one eligibility query. Office access already moves the sending itself outside the office lock.

## Parked (not yet assigned to a spec)

- **Move repo-tooling tests out of `backend/tests`** (review: "Repo tooling tests mixed into backend tests"). Its own small spec.
- **Serve the office timezone from the backend.** The frontend hard-codes `Europe/Belgrade` (`RunsPanel.tsx`, `RunScreens.tsx`) and Backend hygiene makes it a backend constant. Serve it to the frontend, then promote it to a setting.
- **Ruff `ANN` and annotation coverage.** Tighten module by module as the refactors above touch each module.
- Remaining standards findings: StrEnum domain values other than run statuses and roles, router-level config, `max_body_size`, N+1 queries, ORM relationships and cascades, writes on reads, migration downgrade tests, readiness check against the migration head, fat route modules, lazy-import cycles, REST verb consistency, login throttling, proxy headers. Most fold into specs 2–6; assign the rest when those specs are grilled.
- Native FastAPI OpenTelemetry, once a log/trace collector exists.

## Decisions so far

Link each spec here as it reaches `Status: done`.

- [Run lifecycle](../run-lifecycle/spec.md): every change to a Run goes through `office/runs/lifecycle.py`, and
  `run_close_jobs` is removed.
- [Office access](../office-access/spec.md): `office/accounts/access.py` holds the access rules, and every route names its
  check. Changes take the office lock, reads don't, and nothing holds it while a push is sent
  ([ADR 0002](../../docs/adr/0002-one-office-lock.md)).
