# Device notifications

Push is optional. Configure a stable VAPID P-256 key pair and a contact subject
(`mailto:` or HTTPS) using `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and
`VAPID_SUBJECT` in private operator configuration. The public key is URL-safe
base64 of the uncompressed public point. The private key is the py-vapid encoded
private key or PEM. Never commit either operator configuration or device endpoints.
For a native worker, `VAPID_PRIVATE_KEY_FILE` can read a private PEM file instead.
Both Compose stacks pass VAPID settings to the API and worker; the worker needs
outbound HTTPS. An unconfigured API keeps the app usable and disables opt-in.

## Configure the existing deployment

Use the existing private host-setup JSON file referenced by `host_setup` in
`.scratch/private/deployment.json` (or your saved `--config` file). Add these
three top-level fields alongside the existing hostname/database/backup settings:

```json
{
  "vapid_public_key": "REPLACE_WITH_VAPID_PUBLIC_KEY",
  "vapid_private_key": "REPLACE_WITH_VAPID_PRIVATE_KEY",
  "vapid_subject": "mailto:REPLACE_WITH_CONTACT_EMAIL"
}
```

Merge these fields into the existing file; retain its other settings. Public key
is the generated URL-safe base64 public key. Private key is its matching generated
private key: URL-safe base64 raw/DER or unencrypted PEM (use JSON `\n` escapes for
PEM line breaks). Subject is a real contact email prefixed with `mailto:`, or a
contact HTTPS URL. It is not another key. Keep the private file outside version
control and retain a recovery copy in your password manager. Keep `bootstrap`
removed after initial office initialization.

The setup commands validate the P-256 key pair and contact before uploading or
writing configuration. Keys travel through the existing `HOST_SETUP_JSON` GitHub
**secret**, then verified SSH stdin to the mini. No separate GitHub Actions
variables or frontend environment variables are needed. Host provisioning writes
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` to the deployment's
0600 `runtime.env`; release Compose supplies them to both API and worker. Reruns
preserve configured push values when omitted. Changing an existing key pair is
rejected because established subscriptions depend on it; subject changes are allowed.

After editing the private JSON, validate without uploading:

```sh
uv run --frozen python scripts/configure-github.py --non-interactive --check
```

Publish the updated scripts to `main` before invoking the GitHub host-setup
workflow. Publishing also triggers the normal release workflow; it does not apply
the new host settings by itself.

When ready to apply, run the same command without `--check`, run **Configure
existing Mac mini** on the revision containing this support, then run **Release
to the Mac mini** to recreate API/worker with the new runtime settings. Host
configuration alone writes settings; it does not restart running services. Refresh
the app after release and enable notifications separately on each device.

Enable notifications separately for each browser/device sign-in. Account categories
apply across enabled devices. Signing out, credential replacement, session expiry,
or losing office membership makes a subscription ineligible at delivery time.
Deleted subscription/session rows cascade to delivery work; deleting an account must
also delete its login sessions, alongside its cascading notification preferences.

The baseline is original encrypted Web Push with a visible service-worker notification,
including while the application is open. iPhone use requires a Home Screen app on
iOS 16.4 or later. Installation identity and icons ship with the frontend. The
operator selected current iOS only for release support on 2 December 2026;
the capability floor above is not a tested support claim. Record the exact tested
version and device using [release acceptance](release-acceptance.md). Real-device
delivery still requires ticket 18 acceptance; browser emulation cannot prove Apple
delivery.

New-run work is committed with announcement and targets currently eligible devices
except the runner. Preference changes do not enqueue historical events. Workers lease
work for one minute, recover interrupted claims, and retry transient failures at most
five times within five minutes (or the original closing deadline, whichever is sooner).
Closed or ended runs are suppressed. Provider 404/410 responses delete subscriptions;
other permanent client errors stop retrying. Dispatch is best effort: a crash after
external acceptance can duplicate a notification. A notification tag consolidates
visible copies. Open windows show a deduplicated supplementary notice for eight
seconds; its link reloads current authorized run state.

Joined-run updates are committed with deadline, early-close, collection and
cancellation mutations. Submitted-request holders receive them except the actor;
administrator cancellation also includes the runner. Membership departure applies
the same audience rules and send-time access checks. Automatic empty cancellation
and routine request or unavailable-quantity edits send no push. Collection says
Items collected; only affected colleagues see Some items were unavailable, without
item details. Each event expires after five minutes, and superseded deadlines or
lifecycle states are suppressed.

For isolated integration tests only, run `uv run --frozen python -m
office.notifications.recording --output /tmp/office-push-recording.jsonl` with a
synthetic database and `PYTHONPATH=backend`. This replaces only the external
transport, runs real database-backed lifecycle/delivery work, and records payloads
without network delivery. Never point it at an office installation. Recording
files are local verification evidence and must stay outside tracked paths.

Dependencies verified on 2 December 2026: [pywebpush 2.5.0](https://pypi.org/project/pywebpush/2.5.0/)
and [cryptography 51.0.0](https://pypi.org/project/cryptography/51.0.0/), pinned with their lockfile.

Closing reminders are reconciled every worker poll against the current deadline.
Runs announced for two minutes or less skip reminders unless their deadline is
subsequently edited. At two minutes remaining (or immediately after shortening),
currently eligible colleagues without a submitted request receive one logical
reminder across their enabled devices. Withdrawal before dispatch restores eligibility.
The durable colleague/run decision survives restarts, device removal and extensions;
individual devices reuse the leased, bounded delivery mechanism. Dispatch rechecks
submission, membership, category and session validity. Closed or expired runs never
replay reminders. The worker runs continuously, including outside office hours and
for runs announced at 14:59; no per-reminder GitHub schedule is required.
