# 07: Guard the worker loop and report its health

Status: ready-for-agent
Blocked by: 06

Parent: [Backend hygiene](../spec.md)
Spec stories: 12, 13, 14

**What to build:** One guarded worker loop shared by both workers, with per-step isolation, exponential backoff, and a heartbeat file checked by a compose healthcheck.

## Acceptance criteria

- [ ] `office-worker` and `office-recording-worker` share one loop and differ only in transport. The duplicated loop in `notifications/recording.py` is removed.
- [ ] Closing due runs and delivering pending pushes each run in their own guard. A failure in one is logged with traceback and step name, and the other step still runs in the same tick.
- [ ] After a tick with any failure, the delay doubles from 1 s up to a 30 s cap. One fully successful tick resets it to 1 s. `KeyboardInterrupt` and `SystemExit` propagate. Repeated failures never exit the process.
- [ ] After each fully successful tick the worker touches a heartbeat file at a fixed path inside the container.
- [ ] The worker service in `compose.yaml` and `compose.release.yaml` has a healthcheck that fails when the heartbeat file is missing or older than 30 s, with a start period that covers boot. `docker compose up --wait` in `scripts/deploy-host.py` and `scripts/verify-stack.py` therefore waits for a healthy worker.
- [ ] Tests drive the loop with injected sleep and time: step isolation, backoff progression and cap, reset after success, heartbeat touched only after fully successful ticks, and interrupts propagating. No real sleeping.
- [ ] `docs/reference/backend/worker.md` is created: loop, backoff, heartbeat, healthcheck, and that Compose does not restart unhealthy containers. Its Decisions cover never exiting on failure and a file over a database row.
- [ ] The runtime image builds, `scripts/verify-stack.py start` brings the worker up healthy, and the worker turns unhealthy when the database is stopped.
- [ ] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments
