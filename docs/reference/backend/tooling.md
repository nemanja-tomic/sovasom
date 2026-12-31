# Backend tooling reference

Return to [development](../../development.md#checks-before-finishing). This page covers the static
checks for all Python in the repository: `backend/`, `scripts/` and `infra/`.

## How it works

Ruff lints and formats Python, and ty type-checks it. Their configuration lives in `[tool.ruff]`
and `[tool.ty]` in the root `pyproject.toml`, and both versions are pinned in the `dev` dependency
group.

Run all three checks from the repository root before finishing backend work:

```sh
uv run --frozen ruff check
uv run --frozen ruff format --check
uv run --frozen ty check
```

The pre-commit hook (`.husky/pre-commit`) and the CI `verify` job run all three. A failure in any
of them blocks the commit or fails the job. Run `uv run --frozen ruff format` to apply the format.

Ruff's `src = ["backend"]` setting makes import sorting treat `office` as first-party, so its imports
form their own group after third-party imports.

### Rule set

| Rule group | What it catches                                                                         |
| ---------- | --------------------------------------------------------------------------------------- |
| `E`, `F`   | pycodestyle errors and Pyflakes: syntax, undefined names, unused imports                |
| `I`        | Import ordering                                                                         |
| `UP`       | Syntax that the target Python version replaces                                          |
| `B`        | Bugbear: likely bugs such as mutable default arguments                                  |
| `S`        | Bandit security checks                                                                  |
| `SIM`      | Code that has a simpler equivalent                                                      |
| `C90`      | Functions above McCabe complexity 15                                                    |
| `FAST`     | FastAPI problems, such as dependencies declared without `Annotated`                     |
| `RUF`      | Ruff's own rules: unused `noqa` comments, unused unpacked variables, mutable class data |
| `DTZ`      | Naive `datetime` values without a timezone                                              |
| `BLE`      | Blind `except Exception` blocks                                                         |
| `PT`       | pytest style: composite assertions, broad `pytest.raises`, `parametrize` argument types |
| `TID251`   | Banned imports: `HTTPException`, because the backend raises [domain errors](errors.md)  |
| `TRY`      | How errors are raised and caught: a `raise` or a successful `return` inside its `try`   |

Ignored rules:

- `S603` and `S607` everywhere: scripts run fixed tools with argument lists. `S602` still rejects
  `shell=True`.
- `TRY003` everywhere: it rejects messages where an exception is raised, which Pydantic validators
  and scripts need.
- `S101` and `S105`–`S108` in `backend/tests/`, and `S101` in `scripts/verify-*.py`: tests and
  verification scripts assert and use synthetic credentials and temporary paths.

### Suppressing a finding

Fix the finding where you can. When code is deliberately written the flagged way, add a `noqa` for
that one rule on that line and state the reason:

```python
except Exception:  # noqa: BLE001 - fixed message; errors can contain credentials
```

Ruff reports a `noqa` comment that no longer suppresses anything (`RUF100`), so remove it when the
code changes.

A broad `except Exception` must either log the exception or carry a `noqa: BLE001` with its reason.
The request middleware's catch-all and the worker loop's step guard log with `logger.exception`;
see the [logging reference](logging.md#unhandled-exceptions) and the
[worker reference](worker.md#steps-and-guards). The other sites carry a `noqa`. The commands
and scripts print a fixed message, because the exception text can contain credentials or private
host configuration. Push delivery logs only the exception class and retries, because the text can
hold the endpoint URL.

### Type checking

ty checks `backend/office`, `backend/migrations`, `backend/tests`, `scripts` and `infra` with its
default rules. It resolves `office` from the editable install in `.venv`, so it needs no search-path
setting. See the [backend runtime reference](runtime.md).

ty checks the bodies of unannotated functions too, so it catches `None` handling mistakes and broken
call sites without full annotation coverage. There is no baseline file and no rule is disabled.

Fix a diagnostic in the code where you can. Narrow an optional value with a check that raises a
clear error, or rename a variable instead of rebinding it to a wider type. Sometimes a query filter
or a call argument guarantees a type that ty cannot see. Then use `typing.cast` with a comment that
names the guarantee:

```python
# The query selects only runs whose ended_at is not null.
ended_at = cast(datetime, last.ended_at)
```

A `# ty: ignore[rule]` comment is a last resort. It names one rule and carries its reason on the
same line.

## Decisions

### Enforce formatting in the commit hook and CI

**Reason:** Formatting differences in review distract from the change. A check that blocks the
commit keeps `main` formatted without anyone having to remember.

**Rejected:** Formatting on save or by convention only. Two files had drifted from the format before
the check existed.

### Use ty for type checking

**Reason:** ty comes from Astral, like Ruff and uv, so the backend uses one toolchain with one
configuration file. It checks every Python file in the repository in about 0.2 seconds, which keeps
it cheap enough for the pre-commit hook. It is also the type checker the FastAPI skill recommends.

**Rejected:** mypy, which is slower and reports nothing inside unannotated functions by default.
Pyright, which needs Node.js in the Python toolchain.

### Type checking starts without annotation coverage

**Reason:** ty infers types inside unannotated functions, so it finds real defects now without
annotating the whole backend first. Annotations are added module by module as code is touched, along
with [Ruff `ANN`](#ruff-ann-waits-for-module-by-module-tightening), so each module gets correct annotations rather than mechanical ones.

**Rejected:** Requiring full annotations or a stricter rule set before enabling ty, which would
delay the check that the backend refactors need first.

### Use `Annotated` for FastAPI dependencies

**Reason:** `Annotated[Member, Depends(office_member)]` declares the real parameter type for type
checkers and keeps the function call out of the default value. Routes use the [names for access
checks](access.md#what-a-route-declares), such as `OfficeMember`, which are defined this way. All
route modules now use it, so `B008` (function call in a default argument) needs no exception. For
the database session, use the `Db` alias from `office/dependencies.py`. It also sets the scope that
[commits before the response](database.md#saving-a-requests-changes). The same file has `Clock` and
`AppSettings`, which routes use instead of `request.app.state`. `Clock` gives the route the function
that returns the time, so that the route can read it after it holds the office lock. Functions that
receive it from a route use the type `ClockFunction` from `office/clock.py`, which doesn't import
FastAPI.

**Rejected:** Keeping `= Depends(...)` defaults with a per-file `B008` ignore.

### Enable Ruff `TRY` without `TRY003`

**Reason:** `TRY` catches mistakes in error handling, such as a `try` block that also catches its
own `raise`. The backend raises [typed domain errors](errors.md), so it no longer builds error
messages in route and domain code. Pydantic validators and scripts still need a message where they
raise, because that message is what people read. `TRY003` rejects those messages, so it is ignored
everywhere. It accounted for 102 of the 117 findings when `TRY` was enabled, and the other 15 were
fixed.

**Rejected:** Enabling all of `TRY`, which would need an exception class for each message that is
raised once. Ignoring `TRY003` only in `scripts/`, because backend validators need messages too.

### Ruff `ANN` waits for module-by-module tightening

**Reason:** About 40% of backend functions have no annotations and many others are partly
annotated, so `ANN` would report over a thousand findings at once. Annotations are better added
module by module alongside the type checker, so each module is annotated correctly rather than
mechanically.

**Rejected:** Enabling `ANN` now with blanket ignores, which would hide the gaps it should show.
