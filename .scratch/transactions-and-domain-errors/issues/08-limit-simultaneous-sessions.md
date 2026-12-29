# 08: Keep answering when many requests arrive at once

Status: done
Blocked by: 04

Parent: [Transactions and domain errors](../spec.md)
Spec stories: 3

**What to build:** The app keeps answering when many colleagues' browsers send requests at the same moment, for example when everyone reconnects after a restart. Found on 2026-12-29 while checking ticket 01; `main` has the same problem.

A request holds its database connection across several steps, and each step needs one of the 40 worker threads. With about 55 requests at once, 15 of them hold every connection and wait for a thread, while the other 40 hold every thread and wait for a connection. Nothing moves until the connection wait times out after 30 seconds. FastAPI's `max_concurrency` on the shared `Db` dependency makes the extra requests wait before they take a thread or a connection.

## Acceptance criteria

- [x] `Db` allows at most 10 requests at once to hold a session, through `max_concurrency`. The limit is a named constant with its reason beside it.
- [x] The limit stays below the pool's 15 connections, because menu streams open their own short sessions outside it and must always be able to get one.
- [x] A test sends 60 requests at once and gets 60 answers. It fails without the limit.
- [x] A test does the same while 60 menu streams are opening, and every stream gets its first menu.
- [x] `docs/reference/backend/database.md` explains the limit and records the decision with its rejected alternatives.
- [x] ty, `ruff check`, `ruff format --check` and the full backend suite pass, and the Sonar `scan` passes.

## Comments

Implemented 2026-12-29.

- The test sends 60 requests at once, alone and with 60 menu streams that open while the requests hold every session they can. It fails without the limit. With a limit of 15 the streams case fails too, so the limit has to stay below the pool's size.
- Response times in a burst: 60 menu requests went from none answered in 10 seconds to all in about half a second.
