# 11: Delete an account while preserving shared history

Status: done
Blocked by: [10: Leave, remove and restore office membership](10-membership-lifecycle.md)
Parent: [Approved office-ordering specification](../../office-ordering/spec.md)

**What to build:** After confirming an account holder’s request, an administrator irreversibly deletes their personal account data without destroying shared run history.

- [x] Expose a separate administrator-assisted deletion with explicit confirmation after the account holder’s request is confirmed. Apply membership-removal and active-run effects first within a consistent operation; block deletion of the last administrator.
- [x] Delete credentials, email, display name, preferences and any device registrations. Remove identifying run/request attribution and display Deleted colleague. Retain shared run/item/quantity/outcome history, and clear free-text notes from that person’s requests.
- [x] Old sessions cannot access office data or qualify for future push. A later account, including one with a reused email, has no link to the deleted identity, requests or former grants. Membership removal alone must continue retaining named history.
- [x] Prove deletion, active-run handling, anonymized history, note erasure and inaccessible old sessions through full-stack tests; use application/PostgreSQL tests for last-administrator and concurrent access boundaries. Include deletion confirmation, irreversible outcome and denial/failure UI tests/stories. Later notification persistence must preserve these erasure rules.

## Implementation and verification context

Use the approved spec and its resolved decision provenance as authority. No product discovery is required. Use existing shared design-system and application test seams where available; add only the pieces this slice needs. All application behavior is server-authorized and PostgreSQL-backed; applicable tests use synthetic isolated data and never notify colleagues. Add component stories and focused units with behavior changes, and run the relevant full-stack Playwright workflows before completion. Record checks that cannot run. Operational slices record equivalent plan/smoke/recovery evidence on isolated resources. Do not alter the parent spec or resolved decision tickets as part of claiming/completing this ticket.

## Completion record

- Confirmed deletion applies membership and active-run rules in one PostgreSQL transaction. Deletion erases account records and device data, clears request notes, and keeps shared items, quantities and outcomes under Deleted colleague. Migration 0012 supports erasure after the joined-run notification migration.
- The full backend suite passed 217 tests, including concurrent deletion and history access, reused email, device erasure, and cancellation delivery after runner deletion.
- Prettier, ESLint, TypeScript, Ruff, the staged public configuration check, and both frontend builds passed. The frontend suite passed 38 unit tests, 68 Storybook interactions, and 70 visual regression checks. The desktop and phone deletion baselines were inspected.
- Deletion and notification recording workflows passed in Chromium, Firefox, WebKit, and the phone viewport. Playwright MCP also verified confirmation, backing out, and persistence after reload.
