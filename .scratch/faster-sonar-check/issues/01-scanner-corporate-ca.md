# 01: Scanner trusts the corporate CA

Status: ready-for-agent
Type: task
Blocked by: None (can start immediately)

Part of the [Faster Sonar check spec](../spec.md).

## What to build

When `SSL_CERT_FILE` is set, the scanner container started by `scan()` in `scripts/sonar-check.py` trusts every certificate in that PEM bundle in addition to the JVM defaults, and uses longer connect and response timeouts. When it is unset, the Docker command is unchanged.

A recipe proven on this machine: mount the bundle read-only, override the entrypoint with `sh -c`, copy the image JVM's `cacerts` (under `/usr/lib/jvm/java-21-amazon-corretto/lib/security/`) to a temp file, import each certificate in the bundle with `keytool`, then run `sonar-scanner` with `-Dsonar.scanner.truststorePath=<file> -Dsonar.scanner.truststorePassword=changeit -Dsonar.scanner.connectTimeout=60 -Dsonar.scanner.socketTimeout=300 -Dsonar.scanner.responseTimeout=300` plus the existing arguments. Setting `javax.net.ssl.trustStore` through `SONAR_SCANNER_OPTS` was not enough. Find a cleaner equivalent if one exists. The token must stay out of the command line.

## Acceptance criteria

- [ ] With `SSL_CERT_FILE` set, `uv run --frozen python scripts/sonar-check.py scan` reaches SonarQube Cloud on this machine with no manual Docker commands
- [ ] Without it, the Docker command is identical to today's
- [ ] Tests in `backend/tests/test_sonar_check*.py` cover both cases
- [ ] `docs/reference/sonarqube-cloud.md` explains corporate-proxy setup
