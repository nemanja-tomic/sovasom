# Run lifecycle

Status: done
Blocked by: None

Effort map: [Backend architecture review follow-up](../backend-architecture/map.md), spec 3 (review candidate 1)

## Problem Statement

A Run goes from accepting requests to shopping to collected, and can be cancelled from either of the first two. Each of these changes needs extra work: increase the Run's `revision` so that actions from outdated screens are rejected, keep the closing job in step, and save the right push messages.

Three files make these changes by hand: `runs/routes.py`, `runs/lifecycle.py` and `accounts/colleagues.py`. Nothing warns a developer who forgets one of the extra steps. The rules for who may do what are checked in the routes, so a new caller can skip them. Every caller that reads a Run must also remember to close overdue Runs first, in six places.

The closing time is stored twice, on the Run and in a separate job table, and both must be updated together. An overdue Run without requests also gets the wrong end time in the history: the moment the server noticed, not the closing deadline.

## Solution

One module, `office/runs/lifecycle.py`, makes every change to a Run. Each action is one function that closes overdue Runs, checks the rules, makes the change, increases `revision` and saves the push messages. Routes, account code and the worker call it. The separate job table is removed, because the Run already holds its closing deadline.

Colleagues see one difference: an overdue Run without requests ends at its closing deadline in the history.

## User Stories

1. As a runner, I want every action on my run to follow the same rules, so that an outdated screen or a late tap can't change it wrongly.
2. As a runner, I want a changed closing deadline to apply everywhere at once, so that requests close exactly when the app says.
3. As a runner, I want a shortened deadline to bring waiting closing reminders forward, so that colleagues hear about it in time.
4. As a colleague, I want a run whose deadline has passed never to be shown as open, so that I don't start a request that can't be sent.
5. As a colleague with a request, I want the same updates as today when the deadline changes, requests close early, or the run is collected or cancelled, so that I know what happens to my request.
6. As a colleague, I want the active run to be cancelled when its runner leaves the office, so that nobody waits for it.
7. As a colleague who leaves while requests are open, I want my request withdrawn, so that nobody buys items for me.
8. As a colleague whose account is deleted, I want my name and notes gone from the runner's list, so that my data is erased.
9. As an office administrator, I want the history to show the closing deadline as the end of a run that nobody used, so that a server outage doesn't distort it.
10. As a backend developer, I want one function per action on a run, so that I can't forget a check, the revision or a push message.
11. As a backend developer, I want reading a run to close overdue runs by itself, so that I don't have to remember it.
12. As a backend developer, I want account code to only report that someone left or was deleted, so that the rules for runs stay in one place.
13. As a backend developer, I want run statuses defined once, so that a typing mistake can't silently match nothing.
14. As a backend developer, I want to test every action against every status without HTTP, so that a missing rule is found quickly.

## Implementation Decisions

### One function per action

- `office/runs/lifecycle.py` holds plain functions, like the rest of the backend. Names and parameters below are the intended shape:

  ```python
  # Actions by the runner, and cancel also by an office administrator
  announce(db, runner, duration_minutes, now) -> Run
  change_deadline(db, run_id, actor, revision, duration_minutes, now) -> Run
  close_early(db, run_id, actor, revision, now) -> Run
  collect(db, run_id, actor, revision, now) -> Run
  cancel(db, run_id, actor, revision, reason, now) -> Run
  record_unavailable(db, run_id, request_id, line_id, actor, revision, quantity, now) -> Run

  # Reading
  active_run(db, now) -> Run | None
  get_run(db, run_id, now) -> Run            # raises RunNotFound
  require_open_run(db, run_id, now) -> Run   # raises RequestsClosed

  # Reported by account code
  member_left(db, account_id, actor_id, now)
  member_erased(db, account_id)

  # The worker
  close_due_runs(db, now)
  ```

- A route reads the clock, calls one function and turns the result into a response. `serialize_run` and the shopping list stay outside the module; spec 5 on the map replaces them.
- Rejected: leaving the checks in the routes and moving only the changes. Every new caller would have to remember the checks.
- The module raises the existing domain errors. No error, message, status or code changes.
- Checks run in today's order: the run exists (`run_not_found`), the actor may do this (`runner_required`, or `runner_or_administrator_required` for cancelling), the run has not ended (`run_ended`), the revision is current (`run_changed`), the status is right (`requests_closed` or `requests_still_open`).
- With the right actor and the current revision, the result is:

  | Action                      | Accepting             | Shopping          | Collected or cancelled |
  | --------------------------- | --------------------- | ----------------- | ---------------------- |
  | Change deadline             | works                 | `requests_closed` | `run_ended`            |
  | Close early                 | works                 | `requests_closed` | `run_ended`            |
  | Record unavailable quantity | `requests_still_open` | works             | `run_ended`            |
  | Collect                     | `requests_still_open` | works             | `run_ended`            |
  | Cancel                      | works                 | works             | `run_ended`            |

- Extra work for each change, the same as today:

  | Change                                              | `revision`  | Push messages                                                   |
  | --------------------------------------------------- | ----------- | --------------------------------------------------------------- |
  | Announce                                            | starts at 1 | New run, to everyone eligible except the runner                 |
  | Change deadline                                     | +1          | `deadline`, and waiting closing reminders are rescheduled       |
  | Close early, with requests                          | +1          | `closed`                                                        |
  | Close early, without requests                       | +1          | None                                                            |
  | Deadline passes                                     | +1          | None                                                            |
  | Record unavailable quantity                         | +1          | None                                                            |
  | Collect                                             | +1          | `collected`                                                     |
  | Cancel, or the runner leaves                        | +1          | `cancelled`, also to the runner; never to the person who did it |
  | Someone else leaves while requests are open         | unchanged   | None                                                            |
  | A deleted colleague had a request in a shopping run | +1          | None                                                            |

- `revision` increases **before** a joined update is saved, because the message stores the new number and an outdated deadline message is dropped by comparing it.
- Announcing keeps the `constraint_errors({"uq_runs_single_active": RunAlreadyActive})` block around the flush that inserts the Run. The mapping stays written inside the call, because a test reads it from the source.
- The code that invents Run titles moves to its own file in `office/runs/`.

### Office lock and time

- The office lock, a lock on one shared database row that makes changes wait their turn, is not changed. Web requests take it in their access check, and `close_due_runs` takes it again, which is harmless. Changing it belongs to spec 4 on the map.
- Callers pass `now`. A web request reads the clock **after** it holds the office lock, so that a deadline that passes while the request waits is respected. Account removal also reads it after locking the account, as today.
- Everything stays in the request's own transaction. The module never commits.

### Closing deadline

- The `run_close_jobs` table and the `RunCloseJob` model are removed. A Run is due when it is accepting requests and `closes_at <= now`. A restart loses nothing, because `closes_at` is saved.
- Rejected: keeping the table. It repeats the Run's deadline and status, must be kept in step by hand, and helps only with many kinds of jobs or with retries.
- A new migration drops the table. Its downgrade recreates the table, its unique `run_id` and its index, and fills it from the Runs: `due_at` is `closes_at`, and `completed_at` is empty only for Runs that are accepting requests.
- Accepted costs: the automatic rollback refuses to go back past a release that changes the database. The old worker keeps running during the release, so its closing step fails and logs "worker step failed" until the worker is replaced. Its push step continues.
- A Run without requests that reaches its deadline gets `ended_at = closes_at`. Closing early sets `closes_at` to now first, so the same rule covers both. Every other ending keeps the time of the action.
- Existing history entries are not corrected. Old rows don't record why a Run was cancelled, so a correction could overwrite a right time.

### Reading a Run

- `active_run`, `get_run` and `require_open_run` close overdue Runs before they answer. After this spec only the worker calls `close_due_runs` from outside the module.
- Run history doesn't close overdue Runs, as today, because it lists only ended Runs. Reading one's own request doesn't either, because it returns no Run status.

### Leaving and deletion

- `member_left` closes overdue Runs first. Then, if the person is the runner of the active Run, it cancels the Run with the reason "The runner's office membership ended." Otherwise, if the Run is accepting requests, it withdraws the person's request.
- `member_erased` increases `revision` on a shopping Run that contains the person's request, and clears the notes on all their requests. The notes and the revision change together, so the runner's old list is recognised as outdated.
- Account code keeps everything about memberships, permissions, sign-ins and deleting the account row. The order stays the same: last-administrator check, Run rules, end of membership, and for deletion `member_erased` before the account is deleted.

### Push messages

- The module calls the functions in `office/notifications/delivery.py` directly, with a normal import at the top of the file. The import hidden inside a function is no longer needed; this was checked on 2026-12-29.
- Rejected: announcing events that the push code listens for. Only push reacts, and the steps would be harder to follow.
- The code that moves waiting closing reminders when a deadline changes becomes `reschedule_closing_reminders(db, run, now)` in the notifications code. It is still needed: the worker's own recalculation skips reminders that were already tried, so a failed and postponed reminder would not move earlier.

### Run statuses

- `RunStatus` is a `StrEnum` with `accepting`, `shopping`, `collected` and `cancelled`, next to the `Run` model, together with one definition of "active" (accepting, shopping) and one of "ended" (collected, cancelled).
- All of `backend/office` uses it, including push delivery. The column stays `String(16)`, and the database rules, migrations and API responses keep the same text. No migration is needed.
- Other values of this kind, such as roles and push categories, stay parked on the map.

### Documentation

- A new `docs/reference/backend/runs.md` holds the two tables above, how to add an action, and the decisions with their rejected alternatives. `docs/development.md` links to it.
- `backend/AGENTS.md` gains the rule: change a Run only through `office/runs/lifecycle.py`. Rejected: a test that searches the source for such changes, because it misses some forms and flags harmless code.
- `database.md` and `worker.md` are corrected where they describe closing due runs and the closing job.
- `GLOSSARY.md` already has "Accepting requests" and the corrected "Cancelled run". No ADR, because these choices are cheap to change later.

## Testing Decisions

- Good tests check what a caller can see: the result or error, the saved Run and the saved push messages. They don't check which function ran.
- The existing tests through HTTP with real PostgreSQL are the proof that behaviour didn't change. They change only where they read the removed table. The tests for simultaneous actions, exact deadlines, leaving, deletion and reminders must pass unchanged otherwise.
- One new test file calls the module directly, with real PostgreSQL and no HTTP. It covers every box in the action table. Where the action works, it checks that `revision` rose by exactly one and that exactly the listed push messages were saved.
- The changed end time and the migration's downgrade each get a test.
- Ticket 02 changes what people see, so its history entry is checked in the running app with Playwright MCP. After the last ticket, exercise the whole workflow there once: announce, request, change the deadline, close, record an unavailable item, collect, and cancel.
- Every ticket passes `ruff check`, `ruff format --check`, ty and the backend suite. The Sonar `scan` runs once on the finished branch, and no ticket becomes `Status: done` before it passes.

## Out of Scope

- The office lock and access checks: spec 4.
- Response models and the code that builds responses: spec 5.
- Restructuring push delivery, including its own rules about which status fits which message: spec 6.
- Shared definitions for values other than the Run status.
- Any new push message, such as one when the deadline passes.
- Frontend changes.

## Further Notes

- Tickets 04 and 05 can be done at the same time. Both add functions to the same module, so expect a small merge conflict.
- Each ticket is self-contained for an agent that has not seen the grilling conversation. The code was read on 2026-12-29 at `45c817b`.

## Comments

Playwright MCP walkthrough, 2026-12-30, at `a377370` on a disposable stack with a runner and a colleague: announce,
request, extend and shorten the deadline, close early, record an unavailable quantity, collect, cancel, and a deadline
that passes with a request all work. Push messages, cancelling a Run that has a request, leaving and deletion were not
exercised in the browser; the backend tests cover them.

Display problems seen there, left alone because frontend changes are out of scope:

- The runner's message "Your run is on. The request window has started." stays after requests close.
- During shopping, a colleague's "View run details and your outcome" opens a page without their request.
- At the deadline, a colleague's page kept the "Accepting requests" label for about 3 seconds.
- Right after extending the deadline to 40 minutes, the countdown briefly showed 40:01.
