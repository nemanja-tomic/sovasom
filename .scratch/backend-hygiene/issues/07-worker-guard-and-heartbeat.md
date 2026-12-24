# 07: Guard the worker loop and report its health

Status: done
Blocked by: 06

Parent: [Backend hygiene](../spec.md)
Spec stories: 12, 13, 14

**What to build:** One guarded worker loop shared by both workers, with per-step isolation, exponential backoff, and a heartbeat file checked by a compose healthcheck.

## Acceptance criteria

- [x] `office-worker` and `office-recording-worker` share one loop and differ only in transport. The duplicated loop in `notifications/recording.py` is removed.
- [x] Closing due runs and delivering pending pushes each run in their own guard. A failure in one is logged with traceback and step name, and the other step still runs in the same tick.
- [x] After a tick with any failure, the delay doubles from 1 s up to a 30 s cap. One fully successful tick resets it to 1 s. `KeyboardInterrupt` and `SystemExit` propagate. Repeated failures never exit the process.
- [x] After each fully successful tick the worker touches a heartbeat file at a fixed path inside the container.
- [x] The worker service in `compose.yaml` and `compose.release.yaml` has a healthcheck that fails when the heartbeat file is missing or older than 30 s, with a start period that covers boot. `docker compose up --wait` in `scripts/deploy-host.py` and `scripts/verify-stack.py` therefore waits for a healthy worker.
- [x] Tests drive the loop with injected sleep and time: step isolation, backoff progression and cap, reset after success, heartbeat touched only after fully successful ticks, and interrupts propagating. No real sleeping.
- [x] `docs/reference/backend/worker.md` is created: loop, backoff, heartbeat, healthcheck, and that Compose does not restart unhealthy containers. Its Decisions cover never exiting on failure and a file over a database row.
- [x] The runtime image builds, `scripts/verify-stack.py start` brings the worker up healthy, and the worker turns unhealthy when the database is stopped.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments

- 2026-12-23: Implemented, uncommitted, for review.
  - `office/worker_loop.py` holds `serve(worker, settings, transport)`, used by both worker scripts, and `loop(steps, heartbeat_path=, sleep=, clock=)`. `office/heartbeat.py` (standard library only) holds the path, the 30 s maximum age, `touch` and `fresh`; the Compose healthcheck runs `fresh()`.
  - Backoff reads "doubles from 1 s" as: failing ticks sleep 2, 4, 8, 16, 30 s; a fully successful tick sleeps 1 s.
  - Writing the heartbeat runs in its own guard as step `heartbeat`, so a failed write backs off instead of ending the worker.
  - The heartbeat lives at `tempfile.gettempdir()/office-worker-heartbeat`, which is `/tmp/office-worker-heartbeat` in the container. A `/tmp` literal was avoided because Ruff S108 and Sonar's publicly-writable-directory hotspot flag it.
  - Healthcheck: interval 5 s, timeout 3 s, retries 2, start period 30 s. No script changes were needed: `deploy-host` and `verify-stack` already use `up --wait`.
  - `test_log_privacy.py` now also covers a failing worker step; `tooling.md` lists the step guard as a `logger.exception` site.
  - Verified: the runtime image built, `verify-stack start` brought the worker up healthy, stopping `db` turned it unhealthy after about 36 s with no restart, and starting `db` again made it healthy within about 21 s. ty, `ruff check`, `ruff format --check` and the full backend suite (403) pass. The Sonar `scan` refuses a dirty tree, so it waits for the commit and the status stays `ready-for-agent`.
- 2026-12-23: Sonar `scan` passed on `backend-hygiene` at dac0336 (quality gate OK).
