# Backend worker reference

Return to [development](../../development.md#checks-before-finishing). This page covers the loop
that both worker commands run, how it backs off after failures, the heartbeat file and the Compose
healthcheck that reads it.

## How it works

### One loop, two transports

`office-worker` and `office-recording-worker` both call `serve(worker, settings, transport)` in
`office/worker_loop.py`. They differ only in the push transport:

| Script                    | Module                              | Transport                                     |
| ------------------------- | ----------------------------------- | --------------------------------------------- |
| `office-worker`           | `office/runs/worker.py`             | `WebPushTransport`, which calls push services |
| `office-recording-worker` | `office/notifications/recording.py` | Appends each push to the `--output` file      |

`serve` opens the database with `open_sessions`, logs `worker started` and `worker stopped` through
`running` in `office/process.py`, and runs `loop` until the process stops. See the
[runtime reference](runtime.md) for engine disposal and SIGTERM.

### Steps and guards

Each tick reads the clock and passes that time to two steps, run in order:

| Step                     | Does                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `close due runs`         | `close_due_runs`: closes runs that still accept requests [after their closing deadline](runs.md#closing-at-the-deadline) |
| `deliver pending pushes` | `deliver_pending`: reconciles reminders and sends due pushes                                                             |

`close_due_runs` takes the office lock only when a run is due, so most ticks close nothing and don't
wait for changes in this step. [ADR 0002](../../adr/0002-one-office-lock.md) explains the lock.

`close_due_runs` never commits, so its step runs it in `sessions.begin()`. Delivery commits its own
work; see [saving changes outside a request](database.md#outside-a-request).

Each step runs in its own guard. When a step raises an `Exception`, the guard logs one
`worker step failed` line at `ERROR`, with the `step` name and the traceback, and the next step
still runs in the same tick. The traceback has no exception messages; see the
[logging reference](logging.md#exceptions). A broken push therefore cannot stop runs from closing,
and a failing close cannot stop deliveries.

`KeyboardInterrupt` and `SystemExit` are not `Exception`s, so they pass through the guard and end
the loop. `serve` then logs `worker stopped` and disposes the engine. Docker's SIGTERM arrives as
`SystemExit(0)`.

### Backoff

The loop sleeps between ticks. The delay depends on the tick that just ended:

| Tick                 | Next delay                            |
| -------------------- | ------------------------------------- |
| Every step succeeded | 1 s                                   |
| Any step failed      | Double the previous delay, up to 30 s |

From a fully successful state, failing ticks sleep 2, 4, 8, 16, 30, 30, … seconds. One fully
successful tick resets the delay to 1 s. Repeated failures never end the process.

While the database restarts, both steps fail and the delay grows. The engine's `pool_pre_ping`
replaces the dropped connections, so the first tick after the database is back succeeds, resets the
delay and resumes closing and delivery without a restart. Recovery takes at most 30 s after the
database accepts connections again.

### Heartbeat

After a tick in which every step succeeded, the loop touches `office-worker-heartbeat` in the
temporary directory, `/tmp/office-worker-heartbeat` in the container. The file's modification time
is the time of the last fully successful tick. A tick with any failure leaves it unchanged.

Writing the heartbeat runs in a guard too, as the step `heartbeat`. A write that fails is logged as
`worker step failed` and counts as a failing tick, so the worker backs off instead of ending.

`office/heartbeat.py` holds the path, the 30 s maximum age, `touch` and `fresh`. It imports only the
standard library, so the healthcheck starts quickly and never connects to the database.
`office-recording-worker` run from a checkout writes the file in the developer's temporary
directory, where nothing reads it.

### Healthcheck

The `worker` service in `compose.yaml` and `compose.release.yaml` has a healthcheck that runs
`office.heartbeat.fresh()` in the image's Python. It passes when the heartbeat exists and is at most
30 s old, and fails when the file is missing or older.

| Setting        | Value | Effect                                                            |
| -------------- | ----- | ----------------------------------------------------------------- |
| `interval`     | 5 s   | How often the check runs                                          |
| `timeout`      | 3 s   | A check that takes longer fails                                   |
| `retries`      | 2     | Consecutive failed checks before the container is unhealthy       |
| `start_period` | 30 s  | Failed checks during boot do not count; the first pass is healthy |

A booting worker loads settings, connects and finishes its first tick in about a second, well inside
the start period. Once healthy, a worker that stops succeeding turns unhealthy at most about 40 s
after its last fully successful tick: 30 s of heartbeat age, then two failed checks 5 s apart.

`docker compose up --wait` waits until every service with a healthcheck is healthy and fails when one
turns unhealthy. `scripts/deploy-host.py` and `scripts/verify-stack.py` use it, so a deployment or a
verification run fails when the worker cannot work, for example when it cannot reach the database.

A single tick that runs longer than about 40 s also turns the worker unhealthy until it ends. Only
many slow push services cause that: each send times out after 10 s, and one tick sends at most 50
pushes.

### Unhealthy is a signal, not a restart

Compose does not restart unhealthy containers. `restart: unless-stopped` restarts a container only
when its process exits, and the worker does not exit on failures. An unhealthy worker shows as
`unhealthy` in `docker compose ps` and fails `docker compose up --wait`; it keeps retrying and turns
healthy again after its next fully successful tick.

To find the cause, read the failing step from the logs:

```sh
docker compose logs worker | grep '"worker step failed"'
docker inspect --format '{{json .State.Health}}' "$(docker compose ps -q worker)"
```

## Decisions

### Never exit because of failures

**Reason:** The usual failures pass on their own: a database restart, a network interruption or a
push service outage. A worker that keeps running and backs off resumes closing and delivery as soon
as the cause is gone, without a restart. Each step has its own guard, so one failing step cannot
stop the other.

**Rejected:** Letting an exception end the worker and relying on `restart: unless-stopped`, which
turns every database restart into a restart loop and stops both steps when only one fails. Exiting
after a number of consecutive failures, which has the same effect a few ticks later. One guard
around the whole tick, where a failing delivery stops runs from closing.

### A heartbeat file over a database row

**Reason:** The healthcheck must report whether the worker can work, including when the database is
the problem. A file inside the container needs no connection, driver or credentials, and the check
imports only the standard library, so it cannot fail or hang for database reasons of its own.

**Rejected:** A heartbeat row that the healthcheck queries, which makes the check depend on the
database it is meant to diagnose, needs database credentials in the healthcheck and writes to the
database every second. Checking only that the process is alive, which passes for a worker stuck
failing every tick.

### Back off exponentially up to 30 s

**Reason:** During an outage, a growing delay sends fewer connection attempts to a struggling
database and writes fewer repeated tracebacks. The 30 s cap keeps recovery within 30 s after the
cause is gone, which matches the heartbeat's maximum age.

**Rejected:** Retrying every second, which logs two tracebacks a second for as long as the database
is down. A longer cap, which delays recovery after a short outage for no benefit.
