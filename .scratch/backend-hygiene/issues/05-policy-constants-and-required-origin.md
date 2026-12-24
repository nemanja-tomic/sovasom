# 05: Policy constants and a required public origin

Status: done
Blocked by: 04

Parent: [Backend hygiene](../spec.md)
Spec stories: 7, 8

**What to build:** Move scattered policy literals into one named-constants module and make `public_origin` a required setting.

## Acceptance criteria

- [x] One policy constants module defines: temporary password lifetime (24 h), session lifetime (30 days), closing-reminder lead time (2 minutes), maximum delivery attempts (5), push expiry (5 minutes), delivery retry delay (1 minute), delivery backoff base, and `OFFICE_TIMEZONE = "Europe/Belgrade"`.
- [x] Every current literal for these values uses the constants, including the duplicated 24 h in `accounts/colleagues.py` and `accounts/credentials.py`, the 2-minute lead in `runs/routes.py` and `notifications/delivery.py`, and `ZoneInfo("Europe/Belgrade")` in `runs/routes.py`. No behaviour changes.
- [x] `Settings.public_origin` has no default. Startup without `PUBLIC_ORIGIN` fails with a clear message. Tests, the conftest setup subprocess and every CLI invocation path supply it.
- [x] Tests cover the missing-origin failure and that the constants drive the behaviour they replace (for example session expiry and reminder scheduling).
- [x] `docs/reference/configuration.md` documents the required `public_origin` and points to the policy constants module. It explains the Settings-vs-constants rule, and that the timezone is a constant because the frontend hard-codes the same zone.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments

- 2026-12-22: Implemented, uncommitted, for review.
  - Constants live in `backend/office/constants.py`. Callers read them as `constants.NAME` at the point of use, so tests can patch one value and watch session expiry, temporary-password expiry (create and reset) and reminder scheduling follow it. Existing tests keep their literal 30 days, 24 h and 2 minutes to show behaviour is unchanged.
  - The initial-reminder rule `duration_minutes > 2` is now `closes_at - now > CLOSING_REMINDER_LEAD`, the same comparison. Migration `0010_closing_reminders.py` keeps its literal `> 2` on purpose: a past migration must not change when policy does.
  - A missing or empty `PUBLIC_ORIGIN` fails `Settings` with "Set PUBLIC_ORIGIN to the public HTTPS origin". `office-setup` now prints the fixed messages of Settings validators rather than "Check runtime configuration". `office-recover-admin` keeps its fixed failure message.
  - `scripts/verify-backup.py` runs `office-setup` on the host, so it now supplies the origin.
  - ty, `ruff check`, `ruff format --check` and the backend suite pass. The Sonar `scan` refuses a dirty tree, so it waits for the commit and the status stays `ready-for-agent`.
- 2026-12-23: Sonar `scan` passed on `backend-hygiene` at 57004db (quality gate OK).
