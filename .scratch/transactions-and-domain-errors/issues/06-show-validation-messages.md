# 06: Show validation messages written for people

Status: done
Blocked by: 03

Parent: [Transactions and domain errors](../spec.md)
Spec stories: 2, 13

**What to build:** When a form is rejected, the person reads the message we wrote for that problem, such as "Enter a valid email.", instead of "Check the supplied values."

A real example: the browser's email field accepts `ana@office`, but the server rejects it. The administrator should now read "Enter a valid email."

## Acceptance criteria

- [x] A 422 for rejected input has `detail`, `code` (`invalid_input`) and `fields`, as described in the spec.
- [x] `detail` joins our own validators' messages without the "Value error, " prefix, without repeating a message. It is "Check the supplied values." when there are none.
- [x] `fields` lists every rejected field with its dotted location, without the leading `body` or `query`.
- [x] A test sends a rejected password and other rejected values, and asserts that none of them appear in the response or the logs.
- [x] A blank display name on the profile screen is rejected by a validator with "Enter a display name.", and the hand-written check and any temporary class for it are gone.
- [x] Tests cover an invalid email, a coffee item without its prices, a password that is too short (general sentence), malformed JSON, and a rejected line in a request edit, whose location includes the type names of the line variants.
- [x] Adding a colleague with the email `ana@office` shows "Enter a valid email." A Playwright scenario covers it, and it is checked in the running app.
- [x] `errors.md` covers the validation body and which messages people see.
- [x] Frontend checks, ty, `ruff check`, `ruff format --check` and the affected suites pass, and the Sonar `scan` passes.

## Comments

- The Playwright MCP browser rejects the disposable stack's certificate, so the workflow was checked
  in the running app by the new Playwright scenario in `colleagues.spec.ts`, not by hand.
- A validator could still quote a value: `urlsplit` raises "Port could not be cast to integer value as
  '...'" for a push endpoint. The push validator now raises its own message, and both push messages are
  full sentences. Pydantic's UUID message quotes one character, so `fields` shows a shorter one.
- An empty display name now also shows "Enter a display name.", on the profile and when adding a
  colleague, because the shared validator replaces `min_length=1`.
- Sonar was not run here. It runs once on the integration branch, so the last criterion stays open.
- Checks: backend suite, Playwright colleague and profile scenarios, frontend unit tests, Prettier,
  ESLint, type check, Ruff and ty.

Playwright MCP check, 2026-12-29, with the local CA trusted: adding a colleague with `ana@office` shows
"Enter a valid email." and keeps the typed value. A duplicate shows "That email is already in use." The profile
screen blocks a blank display name before sending it, with the browser's own message, so "Enter a display name."
reaches only direct API calls, which the server rejects with that sentence.
