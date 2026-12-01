# 04: Maintain and browse both shop menus

Status: done
Blocked by: [01: Bootstrap and sign into the private office](01-bootstrap-private-office.md)
Parent: [Approved office-ordering specification](../../office-ordering/spec.md)

**What to build:** A designated menu maintainer maintains both shop menus and office members browse current choices with clear prices and availability.

- [x] Maintainers can add, edit, reorder, retire and mark items unavailable across the coffee shop and bakery. Ordinary members can browse but cannot mutate menus through UI or API. Use runtime-maintained content; prototype names/items/prices are examples. Initial content belongs to Nemanja.Tomic operationally without hardcoding account privileges.
- [x] Coffee offers Blend and Specialty with independent prices that may differ; Specialty is selected before adding. Juice, hot chocolate and non-coffee items have no coffee-choice selector. No structured size/milk/other option groups or automatic note surcharges.
- [x] Prevent new selection of unavailable/retired items. Preserve stable references needed by future snapshot requests and history instead of destructive menu deletion. Corrections are reported outside the app; no correction-reporting workflow.
- [x] Phone and desktop browse/maintenance views use the shared design system and show the price appropriate to the visible choice. Quantity/request submission is delivered by ticket 06, not a fake saved request.
- [x] Prove maintainer edit/reorder/availability/retirement and member-visible persistence through Playwright, including denied member mutation and separate choice pricing. Add backend validation and focused accessible coffee-choice/maintenance interactions plus stories for item kinds, availability, validation, loading and failures.

## Implementation and verification context

Use the approved spec and its resolved decision provenance as authority. No product discovery is required. Use existing shared design-system and application test seams where available; add only the pieces this slice needs. All application behavior is server-authorized and PostgreSQL-backed; applicable tests use synthetic isolated data and never notify colleagues. Add component stories and focused units with behavior changes, and run the relevant full-stack Playwright workflows before completion. Record checks that cannot run. Operational slices record equivalent plan/smoke/recovery evidence on isolated resources. Do not alter the parent spec or resolved decision tickets as part of claiming/completing this ticket.

## Comments

### Implementation verification — 1 December 2026

- Added migration 0003 and runtime-maintained, initially empty coffee-shop and bakery menus. Stable item IDs survive editing and retirement; there is no destructive deletion endpoint. PostgreSQL constraints and API validation enforce coffee/non-coffee price shapes and nonnegative, finite prices with at most two decimal places.
- Added explicit menu-maintainer authorization using the shared locked membership/session recheck. Administrator and maintainer grants remain independent; existing sessions lose mutation privileges when the grant is revoked.
- Added responsive shared-design-system browsing and maintenance, Specialty by default, independent choice prices, non-coffee items without coffee controls, disabled unavailable choices, hidden retired browse items, accessible editing and move controls, validation/pending/failure states, and five-second/focus/reconnection refresh while preserving an open editor. Request submission remains ticket 06.
- Passed: 131 backend unit/PostgreSQL integration tests; 14 frontend units; 48 Linux Storybook interaction/visual checks with all four new phone/desktop baselines visually reviewed; Prettier, ESLint, TypeScript, Ruff and staged public-configuration audit. Playwright MCP exercised synthetic add, choice pricing, edit, availability, reorder, retirement and persistence at phone/desktop widths without overflow.
- Review against starting commit 69cbab2: Standards found duplicated authorization logic, resolved by sharing the locked access check; one optional frontend price-type modeling suggestion remains. Spec found missing menu polling, fixed and covered by an already-open member view observing availability/retirement without reload. No hard standards or remaining spec findings.
- Browser verification initially caught inconsistent decimal formatting immediately after save and a missing post-reload test wait; both corrected. Firefox reproducibly crashed on the test's allTextContents call on macOS and Linux; the equivalent persisted adjacent-item order assertion passes the focused Linux Firefox workflow.
- Final integrated browser run: all 36 workflows passed across desktop Chromium/Firefox/WebKit and phone, including two-user menu persistence, separate prices, denied member mutation, edit/reorder, automatic availability/retirement propagation and reload persistence. Existing service-restart phase checks were not rerun because this slice does not change session/restart behavior; remote CI and physical-iPhone release acceptance were not run locally. Disposable test resources were removed after verification.
