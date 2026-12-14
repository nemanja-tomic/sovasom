# 01: Scanner trusts the corporate CA

Status: done
Type: task
Blocked by: None (can start immediately)

Part of the [Faster Sonar check spec](../spec.md).

## What to build

When `SSL_CERT_FILE` is set, the scanner container started by `scan()` in `scripts/sonar-check.py` trusts every certificate in that PEM bundle in addition to the JVM defaults, and uses longer connect and response timeouts. When it is unset, the Docker command is unchanged.

A recipe proven on this machine: mount the bundle read-only, override the entrypoint with `sh -c`, copy the image JVM's `cacerts` (under `/usr/lib/jvm/java-21-amazon-corretto/lib/security/`) to a temp file, import each certificate in the bundle with `keytool`, then run `sonar-scanner` with `-Dsonar.scanner.truststorePath=<file> -Dsonar.scanner.truststorePassword=changeit -Dsonar.scanner.connectTimeout=60 -Dsonar.scanner.socketTimeout=300 -Dsonar.scanner.responseTimeout=300` plus the existing arguments. Setting `javax.net.ssl.trustStore` through `SONAR_SCANNER_OPTS` was not enough. Find a cleaner equivalent if one exists. The token must stay out of the command line.

## Acceptance criteria

- [x] With `SSL_CERT_FILE` set, `uv run --frozen python scripts/sonar-check.py scan` reaches SonarQube Cloud on this machine with no manual Docker commands
- [x] Without it, the Docker command is identical to today's
- [x] Tests in `backend/tests/test_sonar_check*.py` cover both cases
- [x] `docs/reference/sonarqube-cloud.md` explains corporate-proxy setup

## Comments

- Importing the 198-certificate bundle with one `keytool -importcert` per certificate took about 2.5 s per certificate under amd64 emulation (about 8 minutes in total). `scan()` instead runs one small Java program in the scanner image that copies the JVM defaults and adds every bundle certificate to a PKCS12 truststore in about 8 s, then hands over to the image's own entrypoint so the token and working-directory handling stay unchanged. The truststore secret is random per run.
- The first real scan passed the gate but `scan` could not read the result: Python 3.13+ strict X.509 checks reject the proxy CA (Basic Constraints not marked critical). With `SSL_CERT_FILE` set, the SonarQube Cloud API calls now use that bundle with only the strict flag cleared; chain and hostname checks stay on. Covered by an HTTPS fake API signed by a synthetic CA with the same defect.
- Local `scan` on this machine exited 0 with no manual Docker commands: backend suite 314 passed (15 min 50 s), frontend 68 passed, scanner 5 min 50 s, quality gate OK with no new-code findings.
