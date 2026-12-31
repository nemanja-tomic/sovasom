# 06: Send pushes without holding the office lock

Status: done
Blocked by: 03

Parent: [Office access](../spec.md)
Spec stories: 2, 7, 16

**What to build:** A slow push service no longer delays anyone in the app. The worker checks a message under the office lock, releases the lock, sends the message, and then saves the result.

Example: a push service needs 3 seconds. Today a colleague who submits a request in that time waits for up to 3 seconds. After this ticket the request is saved at once.

The spec's section "Sending a push" has the three steps and the reasons. Read [ADR 0002](../../../docs/adr/0002-one-office-lock.md) first.

## Acceptance criteria

- [x] While a message is being sent, the worker holds no office lock, no open transaction and no database connection.
- [x] Everything decided before sending is saved first, including a closing reminder's new expiry time.
- [x] The result is saved in a new transaction that takes the office lock. It is skipped when the delivery is gone, is already completed, or has another claim.
- [x] A test with a transport that waits shows that a colleague's change is saved while the message is being sent.
- [x] Tests show that nothing fails when, during sending, the colleague signs out, or their account is deleted together with the delivery.
- [x] A test shows that a result is not saved over another worker's newer claim.
- [x] Which messages are sent, their text, retries, waiting times, expiry, removing expired subscriptions and logging don't change. The existing push, reminder and joined-update tests pass without changes to what they expect.
- [x] `take_office_lock` is the only code in `backend/office` that locks the `installation` row.
- [x] The rest of `deliver_pending` keeps its structure where possible, because spec 6 on the map reworks it.
- [x] `notifications.md` and `database.md` describe the three steps, and that someone who signs out just before sending may still get that message.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass.

## Comments

- Commit `c005764`. The one-minute claim starts again just before sending, so that a long wait for the lock doesn't
  let a second worker send the same message.
- With several workers, a closing reminder can be sent twice when the deadline is shortened while it is being sent.
  `notifications.md` describes this. Spec 6 on the map can solve it.
- Sending is covered by the backend tests, not by the browser check.
- The code review added a test for an account that is deleted while the result is saved (`2ea993d`).
- The Sonar scan of the finished branch passed on 2026-12-31, with 639 backend tests.
