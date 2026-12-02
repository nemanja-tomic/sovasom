# 18: Verify real-iPhone push and release readiness

Status: done
Blocked by: [11: Delete an account while preserving shared history](11-delete-account.md), [13: Receive updates to runs joined](13-joined-run-updates.md), [14: Receive one timely closing reminder](14-closing-reminders.md), [17: Deploy and recover the application on the Mac mini](17-deploy-mac-mini.md)
Parent: [Approved office-ordering specification](../../office-ordering/spec.md)

The original evidence checklist below is retained for later execution. Completion
is governed by the revised acceptance in the closure record; unchecked items do
not represent passing tests.

**What to build:** The operator has recorded evidence that the assembled release and optional push experience work on the claimed iPhone baseline and current iOS, with recovery and automated checks already in place.

- [ ] Use valid public HTTPS and synthetic office accounts on an isolated acceptance deployment. Record actual device/OS and minimum claimed support; test Home Screen add/open, user-gesture opt-in, denial, revocation and re-enable. Ordinary iOS tabs and Playwright WebKit do not establish installed-app push delivery.
- [ ] Observe delivery in foreground/background/locked/normally closed states, offline/reconnect before/after useful TTL, and current-state navigation for open/collected/cancelled or access-lost runs. Check privacy, relevant categories and stale-event behavior. Assess force-quit/reboot separately; do not turn an observed delivery into a guarantee. If declarative push is added, verify both supported capability paths.
- [ ] Verify logout/session expiry/credential reset, office departure and account deletion stop future eligible delivery across configured devices, while current request/history outcomes and non-push usability remain correct. Only controlled synthetic acceptance recipients may receive real test pushes.
- [ ] Confirm applicable CI units, real-PostgreSQL concurrency/recovery coverage, integrated Playwright in desktop Chromium/Firefox/WebKit and phone layouts, and all component stories are present and passing. Tests belong to their preceding slices; this ticket records assembled release evidence and resolves environment/device defects rather than postponing core implementation testing.
- [ ] Collect actual deployment, cold-boot, encrypted-restore, backup-retention and Terraform protection results from operator slices. List failed/unperformed device/setup checks explicitly and do not claim unsupported coverage. Complete the first-usable-release checklist only when the agreed device and operational prerequisites are verified.

## Implementation and verification context

Use the approved spec and its resolved decision provenance as authority. No product discovery is required. Use existing shared design-system and application test seams where available; add only the pieces this slice needs. All application behavior is server-authorized and PostgreSQL-backed; applicable tests use synthetic isolated data and never notify colleagues. Add component stories and focused units with behavior changes, and run the relevant full-stack Playwright workflows before completion. Record checks that cannot run. Operational slices record equivalent plan/smoke/recovery evidence on isolated resources. Do not alter the parent spec or resolved decision tickets as part of claiming/completing this ticket.

## Acceptance preparation — 2 December 2026

The operator authorized the live deployment for acceptance and selected current
iOS only, superseding this ticket's older-baseline acceptance requirement for
this release. Exact iOS version and operator readiness remain to be confirmed.
The parent specification and resolved decisions are unchanged. The operator also
explicitly accepted new-run notifications reaching colleagues and will inform
them before testing; this supersedes the synthetic-recipient restriction for
these authorized live trials. Use synthetic actors/disposable runs and preserve
existing personal data. Device: iPhone 16 Pro; exact iOS version pending.

The reusable [release acceptance matrix](../../../docs/release-acceptance.md)
covers device setup, permission lifecycle, delivery states/expiry, event privacy,
current-state navigation, multi-device eligibility loss and assembled operational
and automated evidence. Actual records belong in ignored private custody.
No device trial or live push is claimed by this preparation; checklist completion
and release sign-off remain pending actual results.

Local preparation checks: frontend types, lint, formatting and 38 unit tests
passed; Ruff and public configuration validation passed. Full backend attempt:
118 passed, 99 setup errors because TEST_DATABASE_URL was not configured. Docker
socket access was denied. No Storybook, visual, integrated browser, device or
operational check was newly executed in this preparation. No live event was sent.

## Comments

### Revised acceptance and closure — 2 December 2026

The operator requested deferring further manual testing and explicitly accepted
**documented test cases as acceptance for this ticket**. Ticket 18 is done under
that revised criterion. The [release acceptance guide](../../../docs/release-acceptance.md)
contains procedures and expected outcomes for all original acceptance areas and
remains the place to resume testing. The original evidence checklist stays
unchecked rather than misrepresent deferred checks as passes. The parent spec
and resolved decisions have not been edited.

Operator-reported device observations and remaining work are retained in ignored
`.scratch/private/release-acceptance/device-results.md`. Actual device results
remain private under the repository public-configuration rule; operator reports
are distinguished from instrumented agent verification in that record.

Deferred checks include denial/revocation/re-enable, normally closed/force-quit/
reboot, reconnect after expiry, access-lost navigation, full category/privacy/stale
and reminder matrices, multi-device eligibility loss, and fresh assembled CI and
operational evidence review. No deferred check is claimed passed and no full
release-readiness verification is implied by documentation acceptance. Earlier
preparation results remain as recorded above; no application behavior changed in
this closure. No additional device trials are required to close this ticket under
the operator's revised acceptance.
