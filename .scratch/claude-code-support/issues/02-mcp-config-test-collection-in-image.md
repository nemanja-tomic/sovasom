# 02: MCP config tests break backend test collection in the test image

Status: ready-for-agent
Type: task
Blocked by: None (can start immediately)

Part of the [Claude Code support spec](../spec.md). Fixes a regression from ticket 01 (f5a6e61).

## Problem

Every backend test run inside the `test` stage of `Dockerfile.backend` stops during collection:

```
ERROR collecting backend/tests/test_mcp_config.py
FileNotFoundError: [Errno 2] No such file or directory: '/app/.codex/config.toml'
1 error during collection
```

`test_mcp_config.py` builds two `@pytest.mark.parametrize` lists from `codex_server_names("command")` and `codex_server_names("url")`. Both read `.codex/config.toml` while pytest imports the module. The test image does not copy `.codex/`, `.mcp.json` or `.claude/`, so the import fails. Excluding the module with `-m "not repo_tooling"` does not help, because marker deselection happens after collection.

The suite passes in a checkout, where the files exist. It only fails where they don't, for example:

- `scripts/verify-stack.py run --suite backend`, with or without `--exclude-tooling-tests`
- the nightly e2e workflow (`.github/workflows/e2e.yml`), which runs `verify-stack.py --exclude-tooling-tests`. Confirmed: run 23 (2026-12-21, `main` at 2e17116) failed with this collection error. Run 22 (2026-12-20, before f5a6e61 reached `main`) passed.

The PR and release checks (`ci.yml`) did not catch it. They run the backend suite on the runner, through `sonar-check.py test-backend`, in a full checkout where `.codex/config.toml` exists. Only the nightly e2e workflow runs the suite inside the test image, and it runs on a schedule or by hand, not on pushes.

Found during backend-hygiene ticket 03. Reproduced on `main` and on 8603116 by building `--target test` and running `uv run --frozen pytest -q --collect-only -m "not repo_tooling"`.

## What to build

Stop reading the MCP configuration files while pytest collects the module, so collecting or deselecting the tooling tests never touches them. Read them inside the tests or in fixtures instead. One example: replace the two module-level parametrizations with tests that loop over the servers of each transport and name the server in each assertion message.

Don't make a missing file pass silently. In a checkout, a missing or drifted configuration must still fail.

## Acceptance criteria

- [x] In the `test` image, `uv run --frozen pytest -q --collect-only -m "not repo_tooling"` collects with no errors.
- [x] `scripts/verify-stack.py run --suite backend --exclude-tooling-tests` passes without ignoring any file.
- [x] In a checkout, `test_mcp_config.py` still passes, and still fails when `.mcp.json` and `.codex/config.toml` disagree. Show this by temporarily changing a server in one of them.
- [ ] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments

### 2026-12-21: implementation (uncommitted, on `main` at the developer's request)

- Reproduced on `main` (2e17116): building `--target test` and running `pytest -q --collect-only -m "not repo_tooling"` failed with `FileNotFoundError: '/app/.codex/config.toml'`.
- Fix: `test_claude_stdio_servers_match_codex` and `test_claude_http_servers_match_codex` replace the two module-level parametrizations. They read the configuration when they run and loop over the servers with pytest's built-in `subtests` fixture, so a failure is still reported per server, for example `SUBFAILED(server='github')`.
- New guard tests in `backend/tests/test_mcp_config_collection.py` run a copy of the module in an empty temporary root. Collecting it must succeed, and running it must fail with `FileNotFoundError`, never pass or skip. They are not marked `repo_tooling`, so they also run in the PR checks and in the test image. A deliberate change that skips when the file is missing made the second guard fail.
- Image: collection reports 222/338 tests collected (116 deselected) with no errors. `verify-stack.py verify --suite backend --exclude-tooling-tests` reports 222 passed, 116 deselected. The ticket says `run`, but `run` needs `--state` from an existing stack. `verify` creates a disposable stack, as the nightly workflow does.
- Checkout: the module passes. Changing the `github` URL in `.mcp.json` failed `SUBFAILED(server='github')`, and changing the `postman` command in `.codex/config.toml` failed `SUBFAILED(server='postman')`. Both files were restored.
- Without `--exclude-tooling-tests`, the image still fails, by design. The MCP tests now fail at run time instead of collection, because a missing configuration must not pass.
- Checks: `ruff check` passes. `ruff format --check` flags `0009_unavailable_quantities.py` and `test_runs.py`, which this change does not touch and which already fail on `main` (backend-hygiene ticket 01). `ty check` reports 26 diagnostics on `main`, none in the new file; the one in `test_mcp_config.py` (line 129, `re.search(...).group`) predates this change (backend-hygiene ticket 02).
- Not done: the Sonar `scan` refuses on `main` and with uncommitted changes, so it has not run. The ticket stays open until it passes.
