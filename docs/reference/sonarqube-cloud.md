# SonarQube Cloud

Every push to `main` is analysed by the SonarScanner CLI on the build server. The Sonar job in
[ci.yml](../../.github/workflows/ci.yml) runs only when the release workflow calls it for `main`.
It generates backend (pytest-cov XML) and frontend (Vitest V8 LCOV) coverage, then runs:

```sh
uv run --frozen python scripts/sonar-check.py main
```

The script runs the pinned scanner container image (the version lives only in the script), passes
`SONAR_TOKEN` through the environment and waits for the quality gate. A failing gate or an
unreachable SonarQube Cloud fails the job, which blocks publishing and deployment. Rerun the job
after an outage. `SONAR_HOST_URL` overrides the default `https://sonarcloud.io`. Scanner settings
are in [sonar-project.properties](../../sonar-project.properties).

## One-time owner setup

1. In SonarQube Cloud, open the project's Administration > Analysis Method and turn off
   Automatic Analysis. SonarQube Cloud rejects scanner analysis while it is on.
2. Create a dedicated machine GitHub account and add it to the SonarQube Cloud organization with
   Execute Analysis. Grant it Administer on this project only.
3. Generate a user token for that account in SonarQube Cloud and add it as the repository secret
   `SONAR_TOKEN`.
4. Confirm `sonar.organization` and `sonar.projectKey` in `sonar-project.properties` match the
   SonarQube Cloud project.

The first scanner analysis of `main` sets the new-code baseline (`sonar.projectVersion`); new-code
measures appear from the second analysis. Change the version deliberately to reset it.

## Developer setup

Run the local check before you finish a ticket. It scans your branch as a throwaway SonarQube
Cloud branch and reports what the build server will report for the same code.

1. Ask an organization owner to add you to the SonarQube Cloud organization with Execute Analysis
   only. You need no other permission.
2. In SonarQube Cloud, open My Account > Security and generate a personal token.
3. Put the token in the ignored `.env` as `SONAR_TOKEN` and run
   `uv run --frozen python scripts/configure-mcp.py` for zsh, or add `--windows` for the Windows
   user environment. Open a new terminal afterwards so agents inherit it. See
   [Optional MCP tools](../mcp.md#credentials). Never put it in tracked files.
   To use it in one zsh session only, run
   `read -rs SONAR_TOKEN && export SONAR_TOKEN`, which reads it without echoing it or saving it in
   shell history.

4. Install Docker. The scan runs the pinned scanner image and a disposable PostgreSQL container, so
   you need no local scanner, Java runtime or database.

### Behind a TLS-inspecting proxy

If your network uses Zscaler or another TLS-inspecting proxy, export your organization's PEM CA
bundle as `SSL_CERT_FILE`. `scripts/configure-corporate-ca.sh` does this for every new terminal;
see [Save corporate certificates](../../infra/local-setup/README.md#2-save-corporate-certificates-in-zsh-when-required).

When `SSL_CERT_FILE` is set, the script mounts the bundle read-only into the scanner container and
builds a throwaway truststore from the image's JVM defaults plus every certificate in the bundle.
The scanner prints `Trusting <n> certificates from SSL_CERT_FILE.`, then uses that truststore with
longer connect (60 s) and response (300 s) timeouts. You need no manual Docker commands. When
`SSL_CERT_FILE` is unset, as on the build server, the scanner command is unchanged.

A relative `SSL_CERT_FILE` is resolved against the directory you run the script from. `scan`
refuses before any test suite runs when the path is not a file or contains a comma, which
Docker's `--mount` option cannot take.

If the scan still times out or reports a certificate error, check that `SSL_CERT_FILE` points to a
readable PEM bundle that includes the proxy's root CA. Setting `javax.net.ssl.trustStore` through
`SONAR_SCANNER_OPTS` does not work; the scanner uses its own truststore settings.

The script reads the gate result and findings with the same bundle. Python 3.13 and later reject
many proxy CAs under strict X.509 checks, for example when Basic Constraints is not marked
critical, so the script relaxes only those strict checks while keeping chain and hostname
verification.

## Local workflow

Work on a branch named after the spec's feature slug, with the spec at
`.scratch/<feature-slug>/spec.md`. Commit your changes, then run:

```sh
uv run --frozen python scripts/sonar-check.py scan
```

`scan` is the default command. After the [refusals](#refusals) it checks, in seconds, that the
installed frontend packages satisfy `package.json` (`npm ls --all` finds no missing, extraneous or
invalid packages), that any `SSL_CERT_FILE` can be mounted, and that SonarQube Cloud is reachable
and accepts the token. It then runs the frontend coverage suite, then the backend coverage suite
in parallel through pytest-xdist, scans the branch, waits for the quality gate, and prints the gate
status, one line per new-code issue and unreviewed security hotspot, and a link to the branch in
SonarQube Cloud. It exits 0 only when the gate passes. A failing test suite stops it before the
scan, and a failing frontend suite also skips the backend suite. Rerunning replaces the branch's
previous analysis.

When both suites pass, `scan` records the commit and a checksum of each coverage report in the
ignored `coverage/sonar-check.json`. A rerun on the same commit, for example after a scanner or
network failure, skips both suites, reuses the reports and prints
`Reusing coverage reports from the passing run on commit <sha>.` A new commit, a changed report
or a failed suite run makes the next `scan` run both suites again. `main` always runs both suites.

The reuse check sees only the commit and the reports, not ignored files such as `node_modules` or
`.env`. After changing those, delete the record to force both suites to run:

```sh
rm -f coverage/sonar-check.json
```

After the gate passes, set the ticket to `Status: done`, merge the branch into `main`, and delete
the local branch:

```sh
git switch main
git merge <feature-slug>
uv run --frozen python scripts/sonar-check.py cleanup
git push
```

`cleanup` deletes the current branch only after confirming it is merged into `main`. It does not
touch SonarQube Cloud; the build server deletes merged branches after it scans `main`, and
unmerged ones expire through the inactive-branch purge. Recreate the branch for the next ticket of
the same spec.

### Refusals

`scan` refuses to run, with a message that names the next step, in these cases:

| Refusal                                               | What to do                                                                                                  |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `SONAR_TOKEN` is not set                              | Export the token as described in [Developer setup](#developer-setup).                                       |
| You are on `main`                                     | Switch to the spec branch. Unpushed code must not replace the analysis of `main`.                           |
| The working tree has uncommitted or untracked changes | Commit or remove them so the scanned code is the code you push.                                             |
| Could not fetch `origin/main`                         | Check the network and the `origin` remote.                                                                  |
| The branch lacks the latest `origin/main`             | Merge `origin/main` into the branch.                                                                        |
| The branch name starts with `branch-` or `release-`   | Rename it to the spec's feature slug. SonarQube Cloud treats these as long-lived.                           |
| No spec at `.scratch/<branch>/spec.md`                | Name the branch exactly after the spec's feature slug.                                                      |
| Frontend dependencies do not match `package.json`     | Run `npm ci` in `frontend/`.                                                                                |
| `SSL_CERT_FILE` is not a file or contains a comma     | Export the path of a readable PEM bundle without commas.                                                    |
| Could not reach SonarQube Cloud                       | Check the network, `SONAR_HOST_URL` and, behind a proxy, [`SSL_CERT_FILE`](#behind-a-tls-inspecting-proxy). |
| `SONAR_TOKEN` is not valid                            | Generate a new token as described in [Developer setup](#developer-setup) and export it.                     |

`cleanup` refuses on `main` or a detached HEAD, and when the branch is not merged into `main`.
Merge it first, then rerun.

A failed test run (`Test suites failed; not scanning.`), a PostgreSQL container that does not
start, or SonarQube Cloud becoming unreachable during the scan also stops the check. Fix the cause
or, when it is an environment problem, ask the developer. Coding agents must stop and ask rather
than skip the check.

### Scan fails with a missing blob

If the scanner's SCM blame fails with
`org.eclipse.jgit.errors.MissingObjectException: Missing blob`, JGit, the Git library the scanner
uses, could not read objects that are reachable only through Git's multi-pack index. Repack the
objects, delete the index and rerun `scan`:

```sh
git repack -a -d
rm -f .git/objects/pack/multi-pack-index
```

### Findings and suppressions

Fix findings in the code. Do not change issue or hotspot statuses, and do not add `NOSONAR`
without explicit approval for that specific line. Raise a suspected false positive with the
developer, who reviews it in SonarQube Cloud. Statuses set on a branch carry over to `main` for
issues; a hotspot marked safe on a branch may need a second review on `main`.
