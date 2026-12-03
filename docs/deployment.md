# Deployment

Follow this sequence for a fresh installation. The deployment automation targets an **Intel Mac mini
running macOS/Docker Desktop**, with GitHub-hosted release jobs, GHCR images, Route 53 DNS and S3
state/backups. Other hosts need an adapted and verified deployment procedure. Local source builds
are covered by [development](development.md).

The workflows select one deployment through repository-level settings. Creating another environment
alongside it needs separate configuration/state and workflow selection; changing the current
repository variables redirects the existing jobs. Terraform workspaces are not an environment
selector here.

Run local commands from a trusted operator checkout. Keep actual account IDs, hostnames, IPs,
profiles, credentials and evidence in ignored private files or your password manager. Public
examples use `REPLACE_WITH_*` placeholders.

## 1. Prepare operator access

Follow [operator workstation setup](../infra/local-setup/README.md) through tool installation, your
own IAM/MFA login and identity verification. Also have GitHub CLI access to manage this repository's
Actions variables/secrets, uv, age and `ssh-keygen`. Ensure the workflows are on `main` and restrict
workflow administration.

**Ready when:** your AWS identity/account are correct, tools resolve permanently, and independent
recovery access exists outside the host and GitHub.

## 2. Create infrastructure and DNS

In [the infrastructure reference](../infra/README.md), complete
[foundation bootstrap](../infra/README.md#bootstrap-the-retained-foundation), including OIDC
discovery and migration of the same initial state to S3. Then
[plan](../infra/README.md#1-create-the-dns-plan) and
[apply DNS](../infra/README.md#2-apply-the-dns-plan). Review every plan before apply. If
infrastructure already exists,
[join its state](../infra/local-setup/README.md#foundation-already-exists-fresh-checkout) instead of
bootstrapping it again.

**Ready when:** retained state/backup storage, workflow roles and the DNS record exist; both
initialized roots plan without changes. Keep OIDC ownership and backend configuration for the
private handoff.

## 3. Prepare the host and private inputs

Follow [host preparation](mac-mini-deployment.md#establish-the-host), then prepare the
[private configuration](reference/configuration.md#host-setup-json). Generate the database/bootstrap
passwords, dedicated SSH identity and backup encryption identity on a trusted machine; keep recovery
originals independently accessible. Install only the SSH public key on the host and independently
verify its host key.

Choose your [TLS mode and port mapping](certificates.md#choose-a-tls-mode). For optional
notifications, generate a stable matching VAPID pair and add the
[push fields](push.md#configure-the-existing-deployment) to the same host JSON now.

**Ready when:** noninteractive verified SSH reaches Docker/uv/age as the deployment user, the
private root exists, router/DNS settings match the chosen TLS mode, and the three private input
files (SSH key, known hosts, host JSON) are ready.

## 4. Configure GitHub

Run the
[GitHub configuration procedure](../infra/README.md#3-give-github-actions-its-configuration). It
reads applied Terraform outputs and private inputs, validates them and uploads the repository
settings. It does not configure the host or deploy images. See
[configuration flow](reference/configuration.md) if a value is unclear.

Run **Manage application infrastructure**, branch **main**, operation **plan**. It should
authenticate through OIDC and report no changes.

**Ready when:** repository settings are uploaded and the workflow can read the intended remote state
using the intended role.

## 5. Configure the host and release

In GitHub **Actions**, select **Configure existing Mac mini**, choose **Run workflow** on **main**,
and wait for success. For DNS TLS, first resolve the
[fresh-root prerequisite](certificates.md#choose-a-tls-mode), then run **Renew DNS TLS certificate**
successfully before deploying the DNS-TLS-enabled image. Then run **Release to the Mac mini** on
**main** and inspect its verification, publication and deployment jobs.

An empty installation initializes once. Existing databases require the release's verified off-host
backup before migration. Read the [release protocol](mac-mini-deployment.md#release-protocol) and
[current exceptions](operations.md#current-operational-limitations) before upgrading an existing
database; failures can leave maintenance active.

After successful initialization, remove `bootstrap` from the private host JSON and rerun the saved
GitHub configuration command to replace `HOST_SETUP_JSON`. Retain the recovery originals in your
password manager. Load/check the recovery LaunchAgent as described in host preparation after the
host tools are installed.

**Ready when:** release activation succeeds, the public HTTPS app and sign-in work, and one-time
bootstrap inputs are removed from host/GitHub.

## 6. Verify and hand off

Verify [backup/freshness and isolated restore](backup-recovery.md),
[host recovery](mac-mini-deployment.md#required-private-acceptance-record) and candidate/device
checks in [release acceptance](release-acceptance.md). Record actual passes, failures, unperformed
checks and accepted exceptions privately. Prior operator acceptance does not verify a new
installation.

**Finished when:** an operator records the release decision and another authorized operator can
retrieve configuration, recovery keys and instructions independently. Use
[operations](operations.md) for ongoing work.

## Routine releases

Pushes to `main` run verification, publish digest-pinned images and deploy them; **Release to the
Mac mini** also supports manual execution on `main`. Host setup is only needed for configuration
changes. It writes settings without restarting the application, so follow it with a release to apply
changed runtime settings.

Full-stack E2E runs nightly/manual and does not gate releases. For candidate sign-off, run it
against the candidate and collect [acceptance evidence](release-acceptance.md). On failure, use
[recovery](mac-mini-deployment.md#failure-rollback-and-rotation); an image rollback does not reverse
database migrations.
