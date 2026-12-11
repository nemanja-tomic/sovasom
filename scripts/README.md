# Scripts

Run supported commands from the repository root through `uv run --frozen python`. Start with
[development](../docs/development.md), [deployment](../docs/deployment.md) or
[operations](../docs/operations.md) for the sequence and prerequisites.

## Commands people run

| Script                      | Use                                                                                                                                 |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `setup.py`                  | First local Compose initialization; existing/unknown databases require the backup controller, not an internal flag bypass           |
| `verify-stack.py`           | Disposable full-stack verification; `start`, `run`, `stop` support interactive/focused work                                         |
| `local-tls.py`              | Optional trusted local HTTPS: `install` creates and trusts a per-user `localhost` CA on macOS or WSL2 and configures `.env`         |
| `configure-mcp.py`          | Optional MCP tokens in a managed zsh block or Windows user environment with `--windows`; formerly `onboard.py`                      |
| `configure-github.py`       | Operator upload of Terraform-derived settings and private inputs; `--non-interactive --check` validates saved inputs without upload |
| `configure-corporate-ca.sh` | Optional workstation certificate settings; run with Bash as described in the operator workstation guide                             |

## Operator controllers and internal helpers

Prefer the named GitHub workflows in the runbooks. Manual controller use needs private
configuration, temporary credentials and serialization with those jobs.

| Scripts                                                                         | Caller/responsibility                                                                                                                 |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `deploy.py`, `backup.py`, `certificates.py`                                     | Actions-side release/rollback, backup/status, certificate controllers; manual recovery use is documented in their runbooks            |
| `configure-host.py`, `deploy-transport.py`                                      | Workflow transport of source, private inputs and SSH configuration                                                                    |
| `provision-host.py`, `deploy-host.py`, `backup-host.py`, `certificates-host.py` | Remote host helpers; not alternative onboarding/deployment commands; isolated restore and rotation use the documented host procedures |
| `recover-host.py`                                                               | Post-login LaunchAgent recovery, suppressed during maintenance                                                                        |
| `push_configuration.py`                                                         | Shared validation module imported by configuration helpers                                                                            |
| `verify-backup.py`                                                              | Synthetic recovery drill, also used by recovery CI                                                                                    |
| `sonar-check.py`                                                                | SonarQube Cloud check: local `scan` and `cleanup`, build server `main` and `prune-merged`; see the SonarQube Cloud reference          |
| `check-public-config.py`                                                        | Public Terraform example check, also in pre-commit/CI; `--staged` checks the index                                                    |
| `serve-storybook.mjs`                                                           | Internal static Storybook server for component tests                                                                                  |

`backup.py migrate` is the source-checkout migration controller. Production Mac mini updates use the
release workflow. The backend's initializer module is internal; sole-administrator recovery is the
separate [operator procedure](../docs/operations.md#recover-a-locked-out-sole-administrator).
