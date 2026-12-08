# Certificates and ports

Use this reference from [deployment](deployment.md) or [operations](operations.md). Keep actual
hostnames, router mappings, certificate/account files and evidence in private operator
configuration. PostgreSQL port 5432 remains closed publicly.

## Choose a TLS mode

| Mode                             | Prerequisites                                                                                                      | Renewal                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Caddy automatic HTTPS (default)  | Public DNS points to the host; public TCP 80/443 challenges reach Caddy                                            | Caddy manages ACME and persists keys in its named volumes                  |
| DNS validation (`dns_tls: true`) | Route 53 certificate role, configured SSH access, installed certificate, and an existing `<root>/current` checkout | **Renew DNS TLS certificate** uses temporary OIDC credentials daily/manual |

`http_port` and `https_port` select Docker's host ports; `public_https_port` is the browser-facing
HTTPS port and becomes part of `PUBLIC_ORIGIN`. Router forwarding must connect the public port to
the configured host port, which maps to Caddy's container port 443. A nonstandard public HTTPS port
alone does not make HTTP/TLS ACME challenges reachable; use DNS validation or additional public
80/443 routing.

When local DNS resolves the hostname to the host's LAN address and the router maps a public port to
a different host port, LAN browsers connect to the public port on the host directly. Set
`lan_https_port` to `public_https_port` so Docker also publishes Caddy's port 443 there; it must
differ from `http_port` and `https_port`.

**Fresh DNS-only installation limitation:** the current certificate controller runs its host helper
from `<root>/current`, which only exists after a release is activated. It cannot issue the first
certificate on a completely fresh root as-is. Where public 80/443 can be made available, first
establish a default-TLS release and then switch modes below. Otherwise an initial issuance/bootstrap
implementation and verification is required before following the DNS-only deployment path. Do not
treat an unrun renewal workflow as proof that initial issuance will work.

## Configure or change TLS

On the operator workstation, edit the existing private
[host setup JSON](reference/configuration.md#host-setup-json); preserve its other settings. Upload
it through the
[GitHub configuration command](../infra/README.md#3-give-github-actions-its-configuration), then run
**Configure existing Mac mini** on **main**. Host setup writes settings but does not restart
services.

For default TLS, run **Release to the Mac mini**, then verify public HTTPS, redirects and sign-in
through the exact configured public origin without certificate bypasses.

For DNS TLS on an established installation:

1. Apply/review foundation changes for the dedicated certificate role using independent operator
   access; re-run GitHub configuration so `CERTIFICATE_ROLE_ARN` matches the applied output.
2. Set `dns_tls` to `true` in the private JSON and apply host setup as above.
3. Run **Renew DNS TLS certificate** on **main** and confirm successful installation.
4. Run **Release to the Mac mini** to select the file-backed certificate, then verify its public
   chain, hostname, expiry and application origin.

## Renewal and failure

The DNS workflow checks daily at 03:23 UTC and supports manual runs. Certbot renews only when
needed. Its role permits zone discovery, change-status reads and changes to only the app's
`_acme-challenge` TXT record; it cannot manage infrastructure or read backups. The controller
retrieves private ACME state through verified SSH, runs the pinned Certbot Route 53 image and sends
the certificate/state on SSH stdin. The host validates the PEM pair, switches the served directory
and reloads Caddy.

ACME state lives at `<root>/tls/acme.tar.gz`; only `<root>/tls/served` mounts into Caddy, read-only.
No AWS credentials are stored on the host. Renewal uses the same maintenance concurrency group and
host lock as releases and refuses active maintenance. Treat failures as needing attention before
certificate expiry; inspect SSH, role/DNS permission, maintenance and Caddy reload status, then
retry the workflow. Keep private state out of workflow artifacts and repository history.
