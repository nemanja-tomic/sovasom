# Mac mini host reference

Follow [deployment](deployment.md) for the complete first-install sequence and
[operations](operations.md) for common tasks and current limitations. This guide owns host
preparation, release mechanics and failure recovery. The application includes the worker and
ordering workflows; operational acceptance is recorded separately from implementation and must be
repeated for a new installation.

## Establish the host

Use the existing Intel mini and macOS/Docker Desktop, never a self-hosted Actions runner. Check the
exact model, macOS support, free encrypted disk space, installed Desktop version and organization
licensing against the current
[Mac requirements](https://docs.docker.com/desktop/setup/install/mac-install/). Record the actual
versions and licensing decision privately; a successful Docker probe cannot establish vendor OS
support or licensing. Do not silently use an unsupported old Desktop. The repo's `.tool-versions`
pins CLI/Compose tooling; install/verify those tools, uv, Python and age using the existing setup
guidance. Keep at least two CPUs/4 GiB assigned to Desktop plus disk headroom for database, backups,
builds and multiple releases; measure actual usage before acceptance.

Use a dedicated deployment macOS user owning the running Desktop context. Enable Remote Login for
that user, install only the dedicated public SSH key and restrict network access appropriately.
Docker access grants control of this user's containers; this is a trusted deployment identity, not a
sandbox. Preserve an independent administrator recovery path. Obtain SSH host keys through an
independent trusted channel. Never substitute unverified `ssh-keyscan` output. Check
`docker context show`, `docker info`, `docker compose version`, `uv --version` and `age --version`
through **noninteractive SSH**, with the user logged in and Desktop running. Ensure its PATH
resolves the pinned tools. Create the private absolute deployment root, mode 0700, owned by this
user, outside any checkout. Do not reuse a local development Compose installation's volumes.

Enable Docker Desktop's start-at-login setting, prevent unattended host sleep while serving, and
review power/network settings. FileVault remains enabled; cold boot requires a human unlock/login.
The host setup writes a per-user LaunchAgent that retries the accepted release every 30 seconds
after login. Load it as that user with
`launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.office.recovery.plist` (one shell
line). A `maintenance` file suppresses recovery during deployments; do not remove it after a failed
migration without assessing the schema. Inspect launchctl status without logging secret inputs.
Initial source tools stay at `<root>/tools`; retain them for the LaunchAgent. Provisioning must run
on the target mini, not the operator laptop.

## Configuration and custody

Prepare the [host setup JSON and configuration files](reference/configuration.md). Use
[GitHub configuration](../infra/README.md#3-give-github-actions-its-configuration) to upload them,
then follow the host-setup/release sequence in
[deployment](deployment.md#5-configure-the-host-and-release). For TLS ports/DNS validation, use
[certificates](certificates.md); for VAPID, use [push configuration](push.md). Database password
changes require coordinated rotation below; changing setup JSON cannot rotate an initialized
PostgreSQL role.

The deployment root is 0700 and `runtime.env`/bootstrap inputs are 0600. The database password file
is 0444 inside that private root so the unprivileged container UID can read a Desktop bind mount.
Verify host traversal restrictions and actual container reads; Compose ownership/mode overrides are
not assumed to work. Database, backend and worker mount the database secret. Caddy receives no
database or VAPID credentials; DNS TLS mounts its certificate/key directory read-only. See
[VAPID custody limitations](operations.md#current-operational-limitations). Never print rendered
Compose configuration or secret inputs into public logs.

## Release protocol

**Release to the Mac mini** runs on pushes to main and manually. Its reusable verification job runs
the full backend/PostgreSQL suite and frontend format/lint/types/units/Storybook/visual checks
before publishing linux/amd64 GHCR images. Pull requests run the same verification separately;
pushes to main do not trigger a duplicate standalone verification run. Full-stack Playwright runs
separately every night at 02:37 UTC against the latest main revision, and can also be triggered
manually. These end-to-end checks do not gate deployment. The deploy job checks main has not
superseded its source revision. The shared `office-host-maintenance` concurrency group serializes
setup, backups and releases. Do not run independent controllers concurrently outside Actions.

Builds use existing dependency pins; no credentials enter build arguments or image layers. Images
deploy by GHCR digest, never a mutable tag. Configure each private GHCR package to grant this
repository's Actions token read access. Pulling uses a job-scoped `GITHUB_TOKEN` transmitted on SSH
stdin. An explicit temporary Docker config with inline auths bypasses `docker login`'s native helper
auto-selection; no Desktop config/helper is copied. Pulls retain the user's selected Docker socket
explicitly when changing config directories. Normal success/failure cleanup invokes `docker logout`
and removes the directory. See
[Docker credential storage](https://docs.docker.com/reference/cli/docker/login/). Forced
process/host termination can leave a `registry-*` directory: inspect/remove it privately after
confirming no deployment is active. Tokens expire; this is not a substitute for cleanup. Verify
Keychain/default-helper state before and after both successful and failed real private pulls, and
prove an expired token fails. Do not assume a synthetic CLI test establishes those outcomes.

Release sources and nonsecret image metadata live in `<root>/releases/<git-sha>`. The controller
stops web/backend before the database probe; it does not stop the worker. Account for the
[maintenance exception](operations.md#current-operational-limitations). Existing databases require
this invocation's encrypted backup, S3 upload, exact-version download and checksum verification.
Failure/unknown state leaves maintenance active and blocks migrations. A proven empty database can
initialize without an archive. Health-checked startup precedes activation of `<root>/current`;
`active.json` and `previous.json` record image source and schema revision. Do not prune old
images/releases/volumes automatically. Retain at least the active and prior accepted release plus
matching recovery inputs.

Caddy serves the SPA and same-origin `/api/*`; PostgreSQL remains private. TLS issuance, renewal and
port mapping are covered in [certificates](certificates.md).

## Failure, rollback and rotation

A failed release leaves maintenance in effect. Inspect the fixed failure message and private host
state; no schema downgrade is automatic. From a trusted controller with job-scoped
credentials/configuration, run
`scripts/deploy.py --config "$DEPLOY_CONFIG" --release "$CANDIDATE_SHA" rollback` through
`uv run --frozen` (one shell line, serialized). The host refuses rollback if the database revision
is different from the retained previous release's recorded revision. Equal schema is a conservative
prerequisite, not proof of semantic compatibility: exercise sign-in/access/data on an isolated copy
before accepting that image pair. Images must still be cached; pull pinned old digests privately if
needed. A source SHA whose image digests have changed is rejected; release new source to change its
images. If schema differs, deploy a forward fix or restore the verified pre-migration archive into
an isolated new database and validate it before a deliberate cutover. Never overwrite the live
database or claim that reverting an image undoes its migration.

For database rotation, first back up/upload and stop concurrent jobs. Save both old/new passwords in
the manager and update the deployment copy in `HOST_SETUP_JSON` as part of the same maintenance
operation. Send JSON containing `password` on verified SSH stdin to
`scripts/deploy-host.py --root "$DEPLOY_ROOT" --release "$ACTIVE_SHA" rotate-password` through
`uv run --frozen` on the mini. The command stops web/backend (not the worker), stages the
replacement outside source, executes actual `ALTER ROLE`, replaces the mounted file and recreates
services. On failure retain both custody copies and `database-password.next`, assess which role
credential is active and retry deliberately; recovery stays suppressed. Verify authenticated TCP
connections reject the old password and accept the new one, and re-login via the app. SSH rotation
installs/test-connects the new key before revoking the old key and replacing GitHub's copy. VAPID
key-pair replacement is rejected by setup; it needs a separately designed subscription migration.
Retain old age private identities independently until all corresponding archives expire.

## Required private acceptance record

For a new installation or recovery drill, use disposable isolated data/resources and avoid notifying
colleagues. Any authorized live-device trial must follow the separate
[release acceptance procedure](release-acceptance.md). Record actual commands, times and results
under ignored `.scratch/private/` or private custody:

- Host/OS/Desktop support, licensing, SSH context, resources, source permissions and real secret
  reads as the backend UID; unchanged setup/migration reruns preserve account/password/grants.
  Bootstrap input is gone from host and GitHub.
- Private GHCR successful/failed/expired pulls; no auth left in config/Keychain/helper; successful
  health startup; external HTTPS chain, redirects, SPA deep links and API.
- Real off-host archive restore and sign-in; denied upload prevents migration; first empty
  installation; schema-compatible image rollback and incompatible refusal.
- Real PostgreSQL role rotation, new credential login, old credential denial and retained
  independent backup/AWS/key recovery. No private identities on the mini.
- Manual cold power-off/boot, FileVault unlock/login, Desktop automatic startup, LaunchAgent
  recovery without a release job, health and persisted sign-in/data. Repeat normal restarts and
  verify failed maintenance does not auto-resume.
- Current application/browser workflows, worker restart reconciliation and outbound push
  connectivity; actual device delivery is covered by release acceptance.

Repository tests do not establish live host, registry, DNS/AWS, cold-boot or device outcomes. The
operator accepted the existing host deployment on 2 December 2026 with the
[documented exceptions](operations.md#current-operational-limitations). Record new
installation/candidate results privately; that prior acceptance does not demonstrate a new
deployment passed.
