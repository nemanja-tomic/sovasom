# Device notifications

Push is optional. Configure a stable VAPID P-256 key pair and a contact subject (`mailto:` or HTTPS)
using `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` in private operator configuration.
The public key is URL-safe base64 of the uncompressed public point. The private key is the py-vapid
encoded private key or PEM. Never commit either operator configuration or device endpoints. For a
native worker, `VAPID_PRIVATE_KEY_FILE` can read a private PEM file instead. Both Compose stacks
pass VAPID settings to the API and worker; the worker needs outbound HTTPS. An unconfigured API
keeps the app usable and disables opt-in.

## Configure the existing deployment

Use the existing private host-setup JSON file referenced by `host_setup` in
`.scratch/private/deployment.json` (or your saved `--config` file). Add these three top-level fields
alongside the existing hostname/database/backup settings:

```json
{
  "vapid_public_key": "REPLACE_WITH_VAPID_PUBLIC_KEY",
  "vapid_private_key": "REPLACE_WITH_VAPID_PRIVATE_KEY",
  "vapid_subject": "mailto:REPLACE_WITH_CONTACT_EMAIL"
}
```

Merge these fields into the existing file; retain its other settings. Public key is the generated
URL-safe base64 public key. Private key is its matching generated private key: URL-safe base64
raw/DER or unencrypted PEM (use JSON `\n` escapes for PEM line breaks). Subject is a real contact
email prefixed with `mailto:`, or a contact HTTPS URL. It is not another key. Keep the private file
outside version control and retain a recovery copy in your password manager. Keep `bootstrap`
removed after initial office initialization.

The setup commands validate the P-256 key pair and contact before uploading or writing
configuration. Keys travel through the existing `HOST_SETUP_JSON` GitHub **secret**, then verified
SSH stdin to the mini. No separate GitHub Actions variables or frontend environment variables are
needed. Host provisioning writes `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` to the
deployment's 0600 `runtime.env`; release Compose supplies them to both API and worker. Reruns
preserve configured push values when omitted. Changing an existing key pair is rejected because
established subscriptions depend on it; subject changes are allowed.

After editing the private JSON, validate without uploading:

```sh
uv run --frozen python scripts/configure-github.py --non-interactive --check
```

Publish the updated scripts to `main` before invoking the GitHub host-setup workflow. Publishing
also triggers the normal release workflow; it does not apply the new host settings by itself.

When ready to apply, run the same command without `--check`, run **Configure existing Mac mini** on
the revision containing this support, then run **Release to the Mac mini** to recreate API/worker
with the new runtime settings. Host configuration alone writes settings; it does not restart running
services. Refresh the app after release and enable notifications separately on each device.

## Troubleshooting

| Symptom                     | Check                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Opt-in unavailable          | Confirm all three VAPID settings reached API and worker; release after host configuration.                                           |
| No iPhone permission prompt | Use the installed Home Screen app and its explicit notification control.                                                             |
| No delivery                 | Check category, device/session eligibility, worker activity and outbound HTTPS; use a different actor to test actor-excluded events. |
| Stale or duplicate event    | Compare current state and expiry with [delivery rules](reference/notifications.md). Delivery is best effort.                         |

For notification audiences, retries, reminders and recording-worker tests, see
[notification behavior](reference/notifications.md). Real-device delivery and the exact supported
iOS version require [release acceptance](release-acceptance.md); browser emulation does not prove
Apple delivery.
