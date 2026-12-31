# One office lock for every change

## Context

Some changes must not overlap. Two colleagues must not both announce a run, a request must not slip in
while its run closes, and two administrators must not remove each other at the same moment. The
`installation` table has one row. A transaction that locks it with `SELECT … FOR UPDATE` holds the
office lock, and every other transaction that wants it waits until the first one ends.

Until this decision the lock was not written down, and it was used more widely than needed. Reading
the active run, run details, run history and the colleague list took it too, so open screens that
refresh every 5 seconds waited for each other. Push delivery held it while it waited for the push
service, for up to 10 seconds per message, and all changes waited with it.

## Considered options

- **One office lock for changes, and reads without it.** Changes run one at a time.
- **One office lock for changes and reads**, as before. A read never overlaps a change, but every open
  screen waits for every change and for the other screens.
- **Several smaller locks**, such as one for the run and one for memberships. Fewer changes wait for
  each other, but many actions touch several of these: removing a runner ends a membership and cancels
  a run. Every action would have to take the right locks in the right order, and one mistake can leave
  two requests waiting for each other.

## Decision

Every change that depends on office access, a run, a request, a menu or a permission takes the office
lock first. After it gets the lock, it checks access again and reads the clock.

The worker is the exception. When it closes due runs and plans closing reminders, it uses the time
from the start of its tick, which it read before it waited for the lock. That time is never ahead of
the clock, so the worker can only act later, never too early.

A read doesn't take the lock. The one exception is a read that finds a run past its closing deadline:
it takes the lock to close that run.

Nothing holds the office lock while it waits for a service outside the office, such as a push service.

## Consequences

- Changes wait for each other. An office is small and a change takes milliseconds, so this is
  acceptable. It would not be for many offices in one installation.
- A read that is already running when someone loses access may still answer. The next one is refused.
- What a screen shows can be out of date. The checks made under the lock decide whether a change is
  accepted.
- A push that was checked just before someone signed out may still reach them.
- Signing in and choosing a personal password lock only the account, not the office.
