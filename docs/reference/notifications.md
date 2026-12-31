# Notification behavior

For keys and host configuration, use [push setup](../push.md). For real-device trials, use
[release acceptance](../release-acceptance.md).

## Eligibility and delivery

Enable notifications separately for each browser/device sign-in. Account categories apply across
enabled devices. Signing out, credential replacement, session expiry, or losing office membership
makes a subscription ineligible at delivery time. Deleted subscription/session rows cascade to
delivery work; deleting an account must also delete its login sessions, alongside its cascading
notification preferences.

The baseline is original encrypted Web Push with a visible service-worker notification, including
while the application is open. iPhone use requires a Home Screen app on iOS 16.4 or later.
Installation identity and icons ship with the frontend. The operator selected current iOS only for
release support on 2 December 2026; the capability floor above is not a tested support claim. Record
the exact tested version and device using [release acceptance](../release-acceptance.md). Remaining
real-device trials are documented but unperformed; browser emulation cannot prove Apple delivery.

New-run work is committed with announcement and targets currently eligible devices except the
runner. Preference changes do not enqueue historical events. Workers lease work for one minute,
recover interrupted claims, and retry transient failures at most five times within five minutes (or
the original closing deadline, whichever is sooner). Closed or ended runs are suppressed. Provider
404/410 responses delete subscriptions; other permanent client errors stop retrying. Dispatch is
best effort: a crash after external acceptance can duplicate a notification. A notification tag
consolidates visible copies. Open windows show a deduplicated supplementary notice for eight
seconds; its link reloads current authorized run state.

### Sending a message

A push service can take up to 10 seconds to answer, and nobody else in the office waits for it. After
a worker claims a delivery, `deliver_pending` in `office/notifications/delivery.py` works in three
steps:

1. Take the [office lock](../adr/0002-one-office-lock.md), check that the message should still go
   out and build it. Save everything decided so far, such as a closing reminder's new expiry time,
   and release the lock. The one-minute claim starts again here, so time spent waiting for the lock
   doesn't shorten it.
2. Send the message, with no lock, no open transaction and no database connection.
3. Take the lock again and save the result. Nothing is saved when the delivery is gone, is already
   completed or was claimed by another worker in the meantime.

This has two consequences:

- Someone who signs out, loses access or turns off a category between steps 1 and 2 can still get
  that one message. The same goes for a run that changes in that moment.
- When several workers run, a runner who shortens the deadline while a closing reminder is being
  sent makes that reminder due at once. Another worker can then send it a second time, and the
  notification tag consolidates the two.

Step 3 takes the lock because deleting an expired subscription also deletes its deliveries. Deleting
an account touches the same rows in a different order, so without the lock the two could block each
other.

Joined-run updates are committed with deadline, early-close, collection and cancellation mutations.
Submitted-request holders receive them except the actor; administrator cancellation also includes
the runner. Membership departure applies the same audience rules and send-time access checks.
Automatic empty cancellation and routine request or unavailable-quantity edits send no push.
Collection says Items collected; only affected colleagues see Some items were unavailable, without
item details. Each event expires after five minutes, and superseded deadlines or lifecycle states
are suppressed.

## Closing reminders

Closing reminders are reconciled every worker poll against the current deadline. Runs announced for
two minutes or less skip reminders unless their deadline is subsequently edited. At two minutes
remaining (or immediately after shortening), currently eligible colleagues without a submitted
request receive one logical reminder across their enabled devices. Withdrawal before dispatch
restores eligibility. The durable colleague/run decision survives restarts, device removal and
extensions; individual devices reuse the leased, bounded delivery mechanism. Dispatch rechecks
submission, membership, category and session validity. Closed or expired runs never replay
reminders. The worker runs continuously, including outside office hours and for runs announced at
14:59; no per-reminder GitHub schedule is required.

## Isolated transport testing

For isolated integration tests only, run
`uv run --frozen office-recording-worker --output /tmp/office-push-recording.jsonl`
with a synthetic database. This replaces only the external transport, runs
real database-backed lifecycle/delivery work, and records payloads without network delivery. Never
point it at an office installation. Recording files are local verification evidence and must stay
outside tracked paths.
