# Backend runtime reference

Return to [development](../../development.md#checks-before-finishing). This page covers how the
backend is installed, how its commands run, how the API boots and how every process connects to
the database.

## How it works

### Installed package

The root `pyproject.toml` builds the `office` package with the `uv_build` backend. The distribution
is named `office-ordering`, and `[tool.uv.build-backend]` sets its single module to `office` under
`backend/`. In a checkout, `uv sync --frozen` installs it in editable mode: a `.pth` file in `.venv`
adds `backend/` to the import path, so changes to the source apply without reinstalling. A fresh
checkout needs nothing else, and any `uv run` syncs first. The `.pth` file holds an absolute path,
so sync again after moving the checkout.

Every process that uses the project's Python imports `office` the same way: pytest, Alembic, the
command scripts, test subprocesses and ty. None of them sets a path of its own. The runtime image
installs a copy instead; see [Runtime image](#runtime-image).

### Command scripts

`[project.scripts]` gives each command a name. uv installs them in `.venv/bin`.

| Script                    | Runs                                  | Purpose                                            |
| ------------------------- | ------------------------------------- | -------------------------------------------------- |
| `office-worker`           | `office.runs.worker:main`             | Closes due runs and delivers push notifications    |
| `office-setup`            | `office.setup:main`                   | Migrates and initializes an installation           |
| `office-recover-admin`    | `office.recover_administrator:main`   | Recovers the sole active administrator             |
| `office-recording-worker` | `office.notifications.recording:main` | Isolated-test worker that records pushes to a file |

From a source checkout, run them through uv, for example `uv run --frozen office-setup --help`.
The modules have no `__main__` block, so the script is the only way to run each command. Tests
start the script that sits next to the test interpreter: `Path(sys.executable).with_name(...)`.

### Boot path

The API boots one way: `uvicorn office.main:app`. `office/main.py` calls `create_app()` with
settings from the environment. Tests call `create_app(settings, clock)` directly with their own
settings and clock. That is the same factory, not a second boot path.

### Runtime builder

`office/runtime.py` is the only module in `office` and `migrations` that calls `create_engine`.
It has two functions:

- `build_engine(database_url, poolclass=None)` creates an engine with `pool_pre_ping`, which
  replaces connections that dropped while idle, and `hide_parameters`, which keeps bound values out
  of error messages.
- `open_sessions(settings)` is a context manager. It yields a session factory for
  `settings.database_url` and disposes the engine when the block exits, whether it returns or
  raises.

| Process                                    | Uses                                                       |
| ------------------------------------------ | ---------------------------------------------------------- |
| API                                        | `open_sessions` in the lifespan; see [Lifespan](#lifespan) |
| `office-worker`, `office-recording-worker` | `open_sessions` around the whole loop                      |
| `office-setup`, `office-recover-admin`     | `open_sessions` around their transaction                   |
| Alembic (`backend/migrations/env.py`)      | `build_engine` with `NullPool`                             |

Alembic takes its URL from the `database_url` attribute when `office-setup` or a test sets it, and
from `Settings` otherwise. It uses `NullPool` because migrations run once and need no pool. It
disposes its engine in a `finally` block.

### Lifespan

`create_app` passes a lifespan to `FastAPI`. On startup it opens the engine with `open_sessions` and
stores the session factory as `app.state.sessions`. Request handlers and `/api/health` use it from
there. On shutdown it disposes the engine and removes `app.state.sessions`. It logs `app started`
and `app stopped`; see the [logging reference](logging.md).

The lifespan runs when uvicorn starts and stops the app, and when a test enters
`TestClient(app)` as a context manager. A test client that is not entered does not run the lifespan,
so it can reach the database only while another client on the same app is open. A nested client on
the same app finds `app.state.sessions` already set and shares the running engine. Only the
lifespan that opened the engine disposes it.

### Runtime image

`Dockerfile.backend` has three stages on a shared `python` base:

- **builder** installs the locked dependencies first, so a source-only change reuses that layer.
  It then installs `office` non-editable, which copies the package into `/app/.venv`. uv exists
  only in this stage.
- **test** installs `office` editable with the dev dependencies, so coverage reports
  `backend/office` paths. It keeps uv, because `verify-stack` runs `uv run pytest` in it.
- **runtime** copies `/app/.venv` from the builder and adds `alembic.ini` and `backend/migrations`
  for `office-setup` and `alembic upgrade`. It has no source tree and no uv. Its files belong to
  root, and it runs as the unprivileged `office` user, so the app cannot change its own code. It
  is the last stage because releases build the default target.

`/app/.venv/bin` is on `PATH`, so the image and Compose run `uvicorn`, `office-worker`,
`office-setup` and `alembic` directly. `PYTHONUNBUFFERED=1` sends output to `docker logs` as it is
written, including the last lines before a crash.

## Decisions

### Install `office` as an editable package

**Reason:** Python has no project-wide source root. Each tool needed its own setting to find
`backend/`: pytest `pythonpath`, Alembic `prepend_sys_path`, Docker `PYTHONPATH`, `PYTHONPATH` in
test subprocesses and ty `extra-paths`. An editable install sets the path once, for every process
that uses the virtual environment.

**Rejected:** Keeping the per-tool path settings, which every new tool or process has to repeat.
Moving `pyproject.toml` into `backend/`, which only works when every command runs from `backend/`,
splits the root tooling that `scripts/` and `infra/` share, and still needs path settings for
processes started from the repository root.

### Name each command with a script

**Reason:** Callers depend on the script name, not on the module path. Moving a module changes one
line in `pyproject.toml` instead of Compose files, operator scripts, tests and docs. Operators do not
need to know module paths.

**Rejected:** `python -m office.<module>`, which ties every caller to where the module lives.

### Boot the API through `office.main:app`

**Reason:** One boot path means the server that tests import is the one production runs, and
`main.py` is where FastAPI conventions put the entry point.

**Rejected:** `uvicorn office.app:create_app --factory` alongside a `[tool.fastapi]` entry point
for `main.py`, which were two targets for the same app. `[tool.fastapi]` was also unused: it is read
only by the `fastapi` command-line tool, which the project does not install. `fastapi run`, which
would add `fastapi-cli` and its dependencies to the runtime image only to wrap uvicorn.

### Build connections in one runtime module

**Reason:** One place decides how the backend connects, so pre-ping, hidden parameters and disposal
cannot differ between the API, the workers, the commands and Alembic. Previously the API, the workers
and the commands each built their own engine, and none closed it.

**Rejected:** A `session_factory(database_url)` helper that returned only the session factory, which
left callers no way to dispose the engine. A builder that takes `Settings` for Alembic as well, which
would load full settings even when `office-setup` or a test passes the URL in.

### Own the API engine in a lifespan

**Reason:** The engine exists exactly while the app runs, and shutdown closes its connections, so
restarts leave no connections behind on the PostgreSQL server. Tests that use the database enter
`TestClient` as a context manager, so they exercise the same startup and shutdown as production.

**Rejected:** Creating the engine in `create_app`, where nothing disposes it. Disposing it in an
`atexit` hook, which does not run when tests create and drop many apps in one process.

### Dispose engines in `finally` in workers and commands

**Reason:** Tests run the workers and commands in-process, where nothing else closes their
connections. `open_sessions` disposes the engine on every exit, including
exceptions, `KeyboardInterrupt` and the workers' SIGTERM exit; see
[Exit workers cleanly on SIGTERM](#exit-workers-cleanly-on-sigterm).

**Rejected:** Relying on process exit to close connections, which leaves them open in every
in-process caller.

### Exit workers cleanly on SIGTERM

**Reason:** Docker stops a container with SIGTERM, and Python's default action ends the process
without running `finally`. The workers' `running` block in `office/process.py` turns SIGTERM
into `SystemExit(0)`, so the worker logs `worker stopped` and disposes its engine before it exits.
uvicorn handles SIGTERM itself and runs the lifespan shutdown. The commands finish in seconds and
keep Python's default.

**Rejected:** Leaving SIGTERM to Python's default, which never logs the shutdown and leaves the
operating system to close the sockets.

### Run virtual environment executables directly in the image

**Reason:** The image is installed at build time, so `uv run` only added an environment check on
every start and an extra process between Docker and the app. Run directly, uvicorn and the worker
receive Docker's stop signal themselves.

**Rejected:** `uv run --frozen --no-dev` in the image, Compose and operator scripts.

### Build the runtime image from a builder stage

**Reason:** The builder holds uv and the build steps, and the runtime stage holds only what runs:
the virtual environment with `office` installed non-editable, plus Alembic's files. The runtime
image ships no uv and no source tree. The test stage stays editable, because coverage reports
`backend/office` paths.

**Rejected:** Keeping uv in the runtime image, where no command uses it. Mounting uv into one shared
stage during `uv sync`, which keeps uv out but leaves the editable source tree, `pyproject.toml` and
`uv.lock` in the runtime image. Making the runtime user own the code with `chown`, which lets the
app rewrite itself and duplicates every file into a new layer.

### Send Python output unbuffered

**Reason:** Python buffers stdout when it is not a terminal, so `docker logs` can lag behind and lose
the last lines before a crash.

**Rejected:** Relying on buffered output, or flushing in each call site.
