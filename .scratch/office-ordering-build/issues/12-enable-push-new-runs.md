# 12: Enable device push and receive new-run notifications

Status: done
Blocked by: [03: Manage profiles and recover credentials](03-profile-and-credential-recovery.md), [05: Announce the office’s single active run](05-announce-active-run.md)
Parent: [Approved office-ordering specification](../../office-ordering/spec.md)

**What to build:** A colleague optionally enables notifications on each device, manages account-wide categories and receives privacy-preserving new-run pushes through durable delivery.

- [x] Provide explicit Enable notifications and iOS Home Screen guidance, manifest/app identity/icons and a same-origin service worker compatible with the researched original Web Push baseline. Request permission only after the user gesture. Unsupported/denied/revoked states preserve full app use without repeated prompts; no email/SMS fallback.
- [x] Show three account-wide category controls, initially selected when push is enabled: New runs, Closing reminders, Updates to runs I joined. Distinguish category settings from per-device/session delivery status. Changes affect future delivery without replay; later tickets activate the other event types.
- [x] Register subscriptions with authenticated account/session ownership; store endpoint/encryption material server-side. Send new-run events to all eligible enabled devices of current members except the runner, subject to current category/access/session checks. Logout, expiry, credential revocation or membership loss stops future delivery; account deletion must erase newly introduced personal data.
- [x] Write notification intent with the announcement business transaction into PostgreSQL. Implement durable worker claims/recovery, bounded useful retries/TTL, stale-event suppression and invalid/expired endpoint cleanup. Use encrypted standards-based push/VAPID with private keys server-side and a replaceable external transport. Do not promise exactly-once external dispatch or guaranteed receipt.
- [x] Lock-screen messages include only permitted run/runner/event/time information, never request items, notes or prices. Taps load current run state and recheck access. Original Web Push remains visibly displayed even in foreground; deduplicate supplementary in-app notices.
- [x] Integrated Playwright exercises preferences, subscription ownership, new-run audience and multi-session revocation with real PostgreSQL/worker and a recording transport only. Test atomic outbox creation, crash/claim recovery, retry expiry, stale/invalid endpoints and category changes; include denied/unsupported/enabled/expired UI states and stories. Real Apple delivery evidence is reserved for ticket 18, not inferred from WebKit.

## Implementation and verification context

Use the approved spec and its resolved decision provenance as authority. No product discovery is required. Use existing shared design-system and application test seams where available; add only the pieces this slice needs. All application behavior is server-authorized and PostgreSQL-backed; applicable tests use synthetic isolated data and never notify colleagues. Add component stories and focused units with behavior changes, and run the relevant full-stack Playwright workflows before completion. Record checks that cannot run. Operational slices record equivalent plan/smoke/recovery evidence on isolated resources. Do not alter the parent spec or resolved decision tickets as part of claiming/completing this ticket.

## Comments

Implemented 2 December 2026: session-owned subscriptions, independent account categories,
visible original Web Push service worker/manifest/icons, transactional PostgreSQL delivery
work with recoverable claims, TTL/retries/current eligibility and an encrypted VAPID transport.
The ordinary worker sends push; the explicitly invoked isolated recording worker never does.

Verification: 173 backend tests passed; 31 frontend unit tests passed; frontend formatting,
ESLint, TypeScript and Ruff passed; 50 Storybook tests passed. All 10 new notification visual
checks passed and layouts were inspected. The full visual run had 50 existing-screen baseline
mismatches; the unchanged starting commit reproduces the sign-in mismatch (6,918 pixels),
confirming a pre-existing local rendering difference. Existing baselines were preserved.
Chromium full-stack test passed with PostgreSQL and recording worker: category persistence,
subscription ownership, two enabled devices, independent logout, credential reset, private
payloads and current-state links. Playwright MCP exercised sign-in and category changes across
reload in the isolated local app. Tests cover atomic rollback, claim crash/recovery, useful
expiry, send-time clock refresh, stale cancellation and provider endpoint removal.

Standards review: direct cryptography pin fixed; no remaining findings. Spec review: send-time
clock and acceptance coverage findings fixed; no remaining findings. Actual Apple delivery and
minimum/current real iPhone acceptance remain ticket 18. No real colleague pushes were sent.

Follow-up build fix, 2 December 2026: the ten notification baselines were mistakenly
created on macOS, while CI uses the pinned Linux Playwright image. Reproduced the exact
screenshot failure in that image, regenerated only the ten affected snapshots there,
and visually reviewed all changed images. The complete CI component command now passes
all 110 tests, including the 50 previously mismatching existing-screen visuals. Added a
non-Linux snapshot-writing guard and documented the required container workflow.
Frontend formatting, ESLint, TypeScript, all 31 unit tests and the Storybook build pass.
The native update command is rejected with a pointer to the container instructions.

Push operator setup follow-up: configure-github accepts and validates the three optional
VAPID fields in private host setup JSON, including matching P-256 pairs and raw/DER/PEM
private key normalization. Provisioning persists them in the protected runtime file,
preserves keys on omitted-field reruns and rejects accidental rotation. The existing
secret/SSH/Compose path carries them to API and worker. Documentation records input
locations and the configure/release sequence. Full backend validation passed 183 tests;
the additional valid-but-mismatched-key regression also passed. Ruff passed. Operator
secret upload, host configuration and deployment remain intentionally unexecuted pending
user input; private key material was not read or modified during implementation.
