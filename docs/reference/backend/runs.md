# Backend runs reference

Return to [development](../../development.md#checks-before-finishing). This page covers the
actions on a run, what each change to a run saves, how to add an action, how a run closes at its
closing deadline and which end time its history shows.

## How it works

### Actions on a run

`office/runs/lifecycle.py` makes the changes to a run. Each action is one function: `announce`,
`change_deadline`, `close_early`, `record_unavailable`, `collect` and `cancel`. A route reads the
clock, calls the function and builds the response from the run it returns.

Every action [reads the run](#reading-a-run) first, which closes overdue runs. `announce` then raises
`run_already_active` if a run is still active. Every other action checks these rules, in this order:

1. The run exists, or `run_not_found`.
2. The person is the runner, or `runner_required`. An office administrator can also cancel, so
   cancelling raises `runner_or_administrator_required`.
3. The run has not ended, or `run_ended`.
4. The revision is the current one, or `run_changed`.
5. The run has the status that the action needs, or the error in the table below.

With the right person and the current revision, the result is:

| Action                      | Accepting requests    | Shopping          | Collected or cancelled |
| --------------------------- | --------------------- | ----------------- | ---------------------- |
| Change deadline             | works                 | `requests_closed` | `run_ended`            |
| Close early                 | works                 | `requests_closed` | `run_ended`            |
| Record unavailable quantity | `requests_still_open` | works             | `run_ended`            |
| Collect                     | `requests_still_open` | works             | `run_ended`            |
| Cancel                      | works                 | works             | `run_ended`            |

Recording an unavailable quantity then checks the request line and the quantity.

The functions work in the caller's transaction and never commit. The caller passes `now`:

- Requests that change something, and account code, read it after they hold the office lock. A
  deadline that passes while a request waits for the lock is then respected.
- Requests that only read don't hold the lock. [Reading a run](#reading-a-run) says what else they
  pass.
- The worker reads it at the start of its tick. A run that falls due while `close_due_runs` waits for
  the lock closes on the next tick.

### Reading a run

Reading a run closes overdue runs first, so its status is always up to date. Use one of these
functions in `office/runs/lifecycle.py` instead of querying the run:

| Function           | Returns                                         | Otherwise                |
| ------------------ | ----------------------------------------------- | ------------------------ |
| `active_run`       | The run that accepts requests or is in shopping | `None`                   |
| `get_run`          | The run with this ID, in any status             | Raises `run_not_found`   |
| `require_open_run` | The run with this ID, if it accepts requests    | Raises `requests_closed` |

`require_open_run` also raises `requests_closed` for an unknown run. Submitting, editing and
withdrawing a request use it.

A route that only reads doesn't hold the office lock. It passes its `Clock` as well:

```python
run = lifecycle.active_run(db, clock(), clock=clock)
```

If the run is overdue, the read [waits for the lock](#closing-at-the-deadline) and then reads the
clock again. A deadline that passes during the wait is then respected here too.

Load the run before its shopping list. The read doesn't hold the lock, so another request can save a
change after the run is loaded and before the list is loaded. The runner then has an old revision
with a newer list, and an action with that revision is refused with `run_changed`. In the other
order, an outdated list would have the current revision.
`backend/tests/test_reads_without_the_office_lock.py` saves a change after each query of a read and
fails when the runner gets an outdated list with the current revision.

Two reads don't close overdue runs. Run history lists only ended runs, and reading one's own request
returns no run status.

### Revision and push messages

`revision` counts the changes to a run. An action from an outdated screen sends an old revision and
is rejected. Each change also saves its push messages, in the same transaction:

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

`deadline`, `closed`, `collected` and `cancelled` are joined updates. They go to the colleagues with
a request on the run, and `cancelled` also goes to the runner. The person who did the action never
gets one. The [notifications reference](../notifications.md) covers who is eligible and how messages
are sent.

Increase `revision` before you save a joined update. The message stores the new number, and a
`deadline` message whose number is no longer the run's revision is dropped.

### Leaving and deletion

Account code reports two events, and `office/runs/lifecycle.py` decides what happens to the run and to
the person's request:

- `member_left` runs when a colleague leaves, is removed or is deleted while still a member. It closes
  due runs first. If the person is the runner of the active run, it cancels the run with the reason
  "The runner's office membership ended." Otherwise it withdraws the person's request, but only while
  the run is accepting requests. A colleague who leaves during shopping keeps their request.
- `member_erased` runs when an account is deleted, also for someone who left earlier. It clears the
  notes on all the person's requests, and increases `revision` if one of them is in a shopping run.
  The runner's old list, which still shows the notes, is then recognised as outdated.

Account code calls them in this order:

1. Lock the account and check that it is not the last administrator.
2. Read the clock and call `member_left`.
3. End the membership, the permissions and the sign-ins.
4. For a deletion, call `member_erased` and then delete the account. Deleting it removes the link
   between the person and their requests, so `member_erased` could not find them afterwards.

For someone who left earlier, a deletion skips the last-administrator check and steps 2 and 3.

### Add an action

1. Add a function to `office/runs/lifecycle.py` that takes the session, the run's ID, the `Member`
   who acts, the revision and `now`. The route passes the `Member` it receives from its
   [access check](access.md).
2. Call `require_run` first. It closes overdue runs and makes the five checks. Pass `required_status`
   when the action works in one status only.
3. Change the run, increase `revision` by one, and then save any push message with
   `enqueue_joined_update`. A new message also needs its title and its matching status in
   `deliver_pending`.
4. Return the run, and call the function from the route.
5. Add the action to both tables above and to `backend/tests/test_lifecycle_module.py`, which calls
   the functions without HTTP and covers every box of the first table.

### Closing at the deadline

A run's own `closes_at` decides when requests close. A run is due when it is accepting requests and
`closes_at` is not later than the current time. `close_due_runs` in `office/runs/lifecycle.py` finds
due runs and closes them:

- A run with at least one request moves to shopping.
- A run without requests is cancelled.

It first looks for a due run without the office lock, and returns when there is none. Otherwise it
takes the lock and looks again, because someone may have extended, closed or cancelled the run during
the wait. It closes only a run that is still due. [ADR 0002](../../adr/0002-one-office-lock.md) records
why reads take the lock in this case only.

The worker calls `close_due_runs` about once a second, and [reading a run](#reading-a-run) calls it
first. See [closing due runs](database.md#closing-due-runs) for the transaction, and the
[worker reference](worker.md) for the loop.

A restart loses nothing, because `closes_at` is saved with the run. After an outage, the first tick
of the worker or the first read closes every run that fell due in the meantime.

### End time in the history

| How the run ends                               | `ended_at`                 |
| ---------------------------------------------- | -------------------------- |
| The deadline passes and nobody requested items | The closing deadline       |
| The runner closes early, without requests      | The time of the action     |
| The run is collected or cancelled              | The time of the action     |
| The runner leaves the office                   | The time the runner leaves |

For example, a run has the deadline 10:15 and no requests, and the server is off until 13:00. The
history shows that the run ended at 10:15.

Closing early sets `closes_at` to the time of the action before it closes the run, so one rule covers
the first two rows: a run that closes without requests ends at its `closes_at`.

## Decisions

### One function for each action

**Reason:** The function holds the checks, the change, the revision and the push messages together.
A caller can't forget one of them, and a test can try every action in every status without HTTP.

**Rejected:** Leaving the checks in the routes and moving only the changes. Every new caller would
have to remember the checks.

### Change a run only through its module

**Reason:** The checks, the revision and the push messages only protect a run if every change goes
through `office/runs/lifecycle.py`. `backend/AGENTS.md` states this as a rule for developers and
reviewers.

**Rejected:** A test that searches the source for changes made elsewhere. It would miss some forms of
a change and flag harmless code.

### Account code only reports

**Reason:** Account code knows that someone left or was deleted. What that means for a run depends on
its status, its deadline, its revision and its push messages, and those rules belong with the other
changes to a run.

**Rejected:** Changing runs and requests from the account code, as before. A developer who changes a
rule for runs would then also have to find and change the account code.

### Calling the push code directly

**Reason:** Push is the only code that reacts to a change to a run. A direct call to
`office/notifications/delivery.py` shows the order of the steps in the action itself.

**Rejected:** Announcing events that the push code listens for. With one listener, that only makes
the steps harder to follow.

### The run's deadline over a table of closing jobs

**Reason:** Until migration `0016`, the table `run_close_jobs` held one row for each run, with its
own copy of the deadline and a completion time. Both repeated what the run already says in
`closes_at` and `status`, and every change to a run had to keep the copy in step by hand. The run
alone is enough to find closing work after a restart.

**Rejected:** Keeping the table. A table of jobs helps when there are many kinds of jobs, or when jobs
need retries. Closing is one kind of work, and it is found again until it succeeds.

**Accepted costs:**

- The automatic rollback refuses to go back past a release that changes the database, and removing
  the table is such a change. See
  [failure, rollback and rotation](../../mac-mini-deployment.md#failure-rollback-and-rotation).
- The old worker keeps running during the release and still looks for the table. Its `close due runs`
  step fails and logs `worker step failed` until the worker is replaced. Its push step continues.

The migration's downgrade creates the table again and fills it from the runs.

### Leave old end times as they are

**Reason:** Before this change, an overdue run without requests ended at the moment the server
noticed it. Those history entries keep that time. Old rows don't record why a run was cancelled, so a
correction could overwrite a time that is right.

**Rejected:** Setting `ended_at` to `closes_at` for cancelled runs in the migration, for the reason
above.
