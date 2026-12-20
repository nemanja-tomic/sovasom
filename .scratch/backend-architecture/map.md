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
2. **Transactions and domain errors** (review candidate 2): the session dependency owns commit and rollback, settling due runs moves to its own transaction, typed domain errors with one translating handler. Also carries:
   - **Validation messages reach the client** (review: "Validation messages discarded"). Return field-level messages from `RequestValidationError` without inputs, and remove the hand-written check in `edit_profile`.
   - **Map `IntegrityError` by constraint name** (review: "IntegrityError as control flow"). Unblocked by the constraint naming convention in Backend hygiene.
   - Revisit Ruff `TRY` once typed domain errors exist.
3. **Run lifecycle** (review candidate 1): one module owns every Run transition and its side effects.
4. **Office access** (review candidate 3): one access module and typed dependency aliases. Includes the review's call to record or change the office-wide `Installation` lock as an ADR.
5. **Response schemas as the HTTP interface** (review candidate 4): Pydantic response models, OpenAPI export, generated frontend client, one Money type.
6. **Push delivery category policies** (review candidate 5): delivery engine with per-category policies, one eligibility query.

## Parked (not yet assigned to a spec)

- **Move repo-tooling tests out of `backend/tests`** (review: "Repo tooling tests mixed into backend tests"). Its own small spec.
- **Serve the office timezone from the backend.** The frontend hard-codes `Europe/Belgrade` (`RunsPanel.tsx`, `RunScreens.tsx`) and Backend hygiene makes it a backend constant. Serve it to the frontend, then promote it to a setting.
- **Ruff `ANN` and annotation coverage.** Tighten module by module as the refactors above touch each module.
- Remaining standards findings: StrEnum domain values, typed `app.state` dependencies, router-level config, `max_body_size`, `Depends(max_concurrency=…)`, N+1 queries, ORM relationships and cascades, writes on reads, migration downgrade tests, readiness check against the migration head, fat route modules, lazy-import cycles, misplaced modules (`database()`, `/office/home`), REST verb consistency, login throttling, proxy headers. Most fold into specs 2–6; assign the rest when those specs are grilled.
- Native FastAPI OpenTelemetry, once a log/trace collector exists.

## Decisions so far

- None yet. Link each spec here as it reaches `Status: done`.
