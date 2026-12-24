# Operations

Use this page for an existing installation. For a fresh installation, follow
[deployment](deployment.md). Run operator commands from a trusted checkout; host commands run
through the configured backend runtime or verified SSH as indicated.

## Common tasks

| Task                                                   | Procedure                                                                  |
| ------------------------------------------------------ | -------------------------------------------------------------------------- |
| Release current main                                   | [Routine releases](deployment.md#routine-releases)                         |
| Failed release, rollback or database password rotation | [Host recovery](mac-mini-deployment.md#failure-rollback-and-rotation)      |
| Backup status, retry or restore                        | [Backup and recovery](backup-recovery.md)                                  |
| TLS renewal or port changes                            | [Certificates](certificates.md)                                            |
| Enable or diagnose device notifications                | [Push](push.md)                                                            |
| Renew AWS login or join existing state                 | [Operator workstation](../infra/local-setup/README.md)                     |
| Change public IP or DNS                                | [Infrastructure workflow](../infra/README.md#4-verify-the-github-workflow) |
| Retire infrastructure                                  | [Teardown](../infra/README.md#teardown-and-full-retirement)                |
| Collect candidate/device acceptance evidence           | [Release acceptance](release-acceptance.md)                                |

## Current operational limitations

The operator accepted backup/recovery and host deployment on 2 December 2026. That acceptance
includes these implementation exceptions:

- Deployment maintenance and database password rotation stop web/backend only; the worker remains
  running. Treat worker quiescence as unresolved when planning migrations, backups and rotation; the
  maintenance marker alone does not stop it.
- The VAPID private key uses container environment configuration and is copied into each release
  `.env`. It is not an external mounted secret. Treat those files and Docker administrator access as
  sensitive.
- Full-stack E2E runs nightly/manual and does not gate deployment.
- Device acceptance has documented cases; remaining execution was deferred. Ticket closure does not
  establish real-device delivery or a tested iOS baseline.

For a fresh DNS-only deployment, also check the
[initial certificate limitation](certificates.md#choose-a-tls-mode).

These are accepted limitations, not fixes. New installations need their own verification and private
release decision. Keep deployment identifiers, actual results, device details and credentials in
ignored `.scratch/private/` or private operator custody.

## Recover a locked-out sole administrator

If the sole active administrator is locked out, a trusted operator with database access can run the
separately named command from the configured backend runtime:

```sh
office-recover-admin --email admin@example.com
```

The backend image has the command on its `PATH`. From a source checkout, prefix it with
`uv run --frozen`. The command requires an initialized installation and the existing sole active
administrator's email; it cannot create an administrator or grant permissions. Confirm identity
outside the app, privately hand over its once-shown temporary password, and keep its output out of
logs, tickets and source control. It revokes all existing sessions and requires personal-password
replacement within 24 hours. If multiple administrators remain, use another administrator's in-app
reset. Bootstrap remains a no-op after initialization and cannot reset credentials.
