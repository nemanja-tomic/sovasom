# Out & About

A private office app for coffee and bakery trips: maintain shop menus, announce a run, submit
requests, coordinate shopping and collection, and receive optional device notifications.

| I want to…                                  | Start here                         |
| ------------------------------------------- | ---------------------------------- |
| Develop or debug locally                    | [Development](docs/development.md) |
| Deploy a fresh installation                 | [Deployment](docs/deployment.md)   |
| Update, maintain or recover an installation | [Operations](docs/operations.md)   |

## Start locally

Install uv and start Docker with Compose (versions in [.tool-versions](.tool-versions)). From a
fresh checkout:

```sh
cp .env.example .env
chmod 600 .env
```

Set `DATABASE_PASSWORD`, `INITIAL_EMAIL`, `INITIAL_DISPLAY_NAME` and `INITIAL_PASSWORD` (12–1024
characters) in `.env`, then run:

```sh
uv run --frozen python scripts/setup.py
```

Optional on macOS: run `uv run --frozen python scripts/local-tls.py install` once, then
`docker compose up -d web`, so browsers trust the local certificate for your user only (no
administrator password). See [trusted local HTTPS](docs/development.md#trusted-local-https).

Open **https://localhost:8443** and sign in. Without the trusted CA, accept the local development
certificate warning. Setup removes
the initial account fields after success. Keep the database password; ordinary restarts use
`docker compose up -d`.

Next: [work on source and run checks](docs/development.md). No AWS access or MCP tokens are needed
for local application development.

## Reference

[Accounts and colleagues](docs/usage.md) · [Domain glossary](GLOSSARY.md) ·
[Scripts](scripts/README.md) · [Configuration](docs/reference/configuration.md) ·
[Optional MCP tools](docs/mcp.md)
