# 03: The menu stream and push delivery use the same rules

Status: done
Blocked by: 02

Parent: [Office access](../spec.md)
Spec stories: 7, 11

**What to build:** The menu stream and push delivery ask the access module whether someone still has office access, instead of repeating the rules. Nothing changes for colleagues.

## Acceptance criteria

- [x] `stream_session` and `read_state` in the menus feature use `require_office_access` and `has_office_access`. The stream still ends when the sign-in, the membership or the account ends, and still answers a rejected visitor with the normal error status.
- [x] The menu stream still holds no database connection between checks. `test_menu_stream.py` and `test_simultaneous_requests.py` pass unchanged.
- [x] `eligible` in push delivery uses `has_office_access` and adds only the check of the person's notification preferences.
- [x] No file in `backend/office` outside `access.py` decides whether someone has office access by reading `revoked_at`, `expires_at`, `enabled`, `active` and `temporary_password_expires_at` itself. Account code may still read them to manage a colleague, a password or a security token.
- [x] Tests show that a queued push is not sent after signing out, an expired sign-in, an ended membership and a reset to a temporary password. Existing tests that already show one of these count.
- [x] Finding all eligible devices with one query is left for spec 6 on the map.
- [x] `database.md` describes the menu stream's check with the new names, and `access.md` says that the menu stream and push use the same rules.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass.

## Comments

- Commit `298483f`. The code review also moved the menu stream to the `Clock` name (`2ea993d`).
- The Sonar scan of the finished branch passed on 2026-12-31, with 639 backend tests.
