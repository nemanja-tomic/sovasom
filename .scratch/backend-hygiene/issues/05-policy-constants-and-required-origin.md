# 05: Policy constants and a required public origin

Status: ready-for-agent
Blocked by: 04

Parent: [Backend hygiene](../spec.md)
Spec stories: 7, 8

**What to build:** Move scattered policy literals into one named-constants module and make `public_origin` a required setting.

## Acceptance criteria

- [ ] One policy constants module defines: temporary password lifetime (24 h), session lifetime (30 days), closing-reminder lead time (2 minutes), maximum delivery attempts (5), push expiry (5 minutes), delivery retry delay (1 minute), delivery backoff base, and `OFFICE_TIMEZONE = "Europe/Belgrade"`.
- [ ] Every current literal for these values uses the constants, including the duplicated 24 h in `accounts/colleagues.py` and `accounts/credentials.py`, the 2-minute lead in `runs/routes.py` and `notifications/delivery.py`, and `ZoneInfo("Europe/Belgrade")` in `runs/routes.py`. No behaviour changes.
- [ ] `Settings.public_origin` has no default. Startup without `PUBLIC_ORIGIN` fails with a clear message. Tests, the conftest setup subprocess and every CLI invocation path supply it.
- [ ] Tests cover the missing-origin failure and that the constants drive the behaviour they replace (for example session expiry and reminder scheduling).
- [ ] `docs/reference/configuration.md` documents the required `public_origin` and points to the policy constants module. It explains the Settings-vs-constants rule, and that the timezone is a constant because the frontend hard-codes the same zone.
- [ ] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments
