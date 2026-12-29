# 07: Turn on the Ruff `TRY` rules

Status: done
Blocked by: 05, 06

Parent: [Transactions and domain errors](../spec.md)
Spec stories: 9

**What to build:** Ruff checks how errors are raised and caught in all Python in the repository, so mistakes in error handling are caught before a commit.

## Acceptance criteria

- [x] Ruff selects `TRY` and ignores `TRY003` everywhere, with the reason beside the setting: validators and scripts need a message where they raise.
- [x] The remaining findings are fixed (15 at grilling time: 9 `TRY301`, 5 `TRY300`, 1 `TRY004`, mostly in `scripts/`). A `noqa` is used only where the fix would make the code worse, for that one rule and with its reason.
- [x] Script behaviour and exit codes stay the same, and the affected script tests pass.
- [x] `docs/reference/backend/tooling.md` lists `TRY` in the rule set and `TRY003` in the ignored rules. The decision "Ruff `TRY` waits for typed domain errors" is replaced by the decision to enable it without `TRY003`.
- [x] ty, `ruff check`, `ruff format --check` and the full backend suite pass, and the Sonar `scan` passes.

## Comments

- Recounted before the change: 117 findings, of which 102 were `TRY003`. The other 15 matched the ticket and are all fixed without a `noqa`.
- `ruff check`, `ruff format --check` and ty pass. The full backend suite passes with the `repo_tooling` tests: 496 tests. The last criterion stays open until the Sonar scan on the integration branch.
- New tests cover changed paths that had none: refusing `--windows` on other systems, a configuration file that Git does not ignore, a VAPID private key of another algorithm or curve, a successful host backup, and a browser push key of the wrong length. They were written first and also pass on the old code.
- `scripts/configure-github.py` no longer has the message "The configuration path must be ignored by git." It could never appear: `git check-ignore` exits with an error for such a path, so the script already stopped with "git command failed; check local access/tooling." That output and the exit code are unchanged. A clearer message would be a behaviour change and is left out.
- `scripts/deploy-host.py`: the `stop` operation is now its own function, because the `else` block took `perform` over the complexity limit.
