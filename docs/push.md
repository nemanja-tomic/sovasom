# Device notifications

Push is optional. Configure a stable VAPID P-256 key pair and a contact subject
(`mailto:` or HTTPS) using `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and
`VAPID_SUBJECT` in private operator configuration. The public key is URL-safe
base64 of the uncompressed public point. The private key is the py-vapid encoded
private key or PEM. Never commit either operator configuration or device endpoints.
For a native worker, `VAPID_PRIVATE_KEY_FILE` can read a private PEM file instead.
Both Compose stacks pass VAPID settings to the API and worker; the worker needs
outbound HTTPS. An unconfigured API keeps the app usable and disables opt-in.

Enable notifications separately for each browser/device sign-in. Account categories
apply across enabled devices. Signing out, credential replacement, session expiry,
or losing office membership makes a subscription ineligible at delivery time.
Deleted subscription/session rows cascade to delivery work; deleting an account must
also delete its login sessions, alongside its cascading notification preferences.

The baseline is original encrypted Web Push with a visible service-worker notification,
including while the application is open. iPhone use requires a Home Screen app on
iOS 16.4 or later. Installation identity and icons ship with the frontend. Minimum
and current iOS delivery still require ticket 18's real-device acceptance; browser
emulation cannot prove Apple delivery.

New-run work is committed with announcement and targets currently eligible devices
except the runner. Preference changes do not enqueue historical events. Workers lease
work for one minute, recover interrupted claims, and retry transient failures at most
five times within five minutes (or the original closing deadline, whichever is sooner).
Closed or ended runs are suppressed. Provider 404/410 responses delete subscriptions;
other permanent client errors stop retrying. Dispatch is best effort: a crash after
external acceptance can duplicate a notification. A notification tag consolidates
visible copies; no supplementary in-app push notice is emitted.

For isolated integration tests only, run `uv run --frozen python -m
office.notifications.recording --output /tmp/office-push-recording.jsonl` with a
synthetic database and `PYTHONPATH=backend`. This replaces only the external
transport, runs real database-backed lifecycle/delivery work, and records payloads
without network delivery. Never point it at an office installation. Recording
files are local verification evidence and must stay outside tracked paths.

Dependencies verified on 2 December 2026: [pywebpush 2.5.0](https://pypi.org/project/pywebpush/2.5.0/)
and [cryptography 51.0.0](https://pypi.org/project/cryptography/51.0.0/), pinned with their lockfile.
