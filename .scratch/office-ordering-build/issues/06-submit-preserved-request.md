# 06: Submit a request with preserved item details

Status: done
Blocked by: [04: Maintain and browse both shop menus](04-maintained-shop-menus.md), [05: Announce the office’s single active run](05-announce-active-run.md)
Parent: [Approved office-ordering specification](../../office-ordering/spec.md)

**What to build:** A member, including the runner, chooses items from both menus and submits one durable request whose selected details remain stable as menus change.

- [x] Allow one request per colleague/run, quantities as positive whole numbers and optional notes per line. Coffee choices and differing notes remain distinct lines; show displayed prices and estimated total. Include the runner’s own items. Unsubmitted drafts never enter purchased quantities.
- [x] Submit only for current members strictly before the authoritative deadline. Exactly-at-deadline is too late even if worker transition or screen refresh lags. Validate menu availability, item identity, coffee applicability and current server prices rather than trusting a client-supplied snapshot.
- [x] Preserve submitted item names, coffee choices and displayed prices as snapshots. Later menu rename/reprice/retirement never deletes, substitutes or silently reprices these lines. Request summary remains readable after reload.
- [x] Adding requests activates non-empty deadline transition to Shopping while retaining the active slot; request changes are rejected there. Full consolidated shopping/collection is ticket 08. Avoid an intermediate implementation that cancels a populated run as empty.
- [x] Prove request submission by member and runner, persistence after reload and menu-edit snapshot preservation end-to-end. Test duplicate-request/concurrent submission enforcement and exact deadline races against PostgreSQL, invalid quantities/choices and permissions. Include frontend selection/summary interactions and stories for drafts, notes, choice separation, validation and request-lock/error states.

## Implementation and verification context

Use the approved spec and its resolved decision provenance as authority. No product discovery is required. Use existing shared design-system and application test seams where available; add only the pieces this slice needs. All application behavior is server-authorized and PostgreSQL-backed; applicable tests use synthetic isolated data and never notify colleagues. Add component stories and focused units with behavior changes, and run the relevant full-stack Playwright workflows before completion. Record checks that cannot run. Operational slices record equivalent plan/smoke/recovery evidence on isolated resources. Do not alter the parent spec or resolved decision tickets as part of claiming/completing this ticket.

## Completion

Implemented durable request snapshots, server-authorized submission and populated-run Shopping transitions, with draft/summary UI, stories and visual baselines. Review addressed stale-state refresh, shared TextField reuse and acceptance-test coverage.

Verification: the complete backend suite passed all 153 tests. Six focused PostgreSQL request tests and 22 frontend units passed; type checking, ESLint, Prettier, Ruff and staged public-configuration checks passed. All 30 Storybook interaction checks passed. Runner/member full-stack snapshot workflows passed in all eight Chromium, Firefox, WebKit and phone cases. Playwright MCP verified submission and reload on an isolated synthetic stack. All eight new request visual baselines passed and were visually reviewed. The broader visual suite reported 30 failures in existing baselines; an unchanged-starting-commit menu test reproduced the identical 7,759-pixel difference, so those baselines were retained. No external notifications or personal data used.
