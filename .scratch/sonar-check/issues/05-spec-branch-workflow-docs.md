# 05: Spec-branch workflow in agent instructions and developer docs

Status: done
Type: task
Blocked by: 02, 03, 04

Part of the [Sonar check spec](../spec.md).

## What to build

Agents and developers follow one documented workflow:
1. Work each ticket on a local branch named after the spec's feature slug.
2. Pass the Sonar check before setting `Status: done`.
3. Merge into `main` locally.
4. Run `cleanup`.
5. Push `main`.

Urgent fixes follow the same flow, using the slug of the spec they fix.

## Acceptance criteria

- [ ] The root agent instructions' branching strategy describes the spec-branch flow, including one branch per ticket and recreating the branch for the next ticket of the same spec.
- [ ] The agent instructions require a passing `scan` before a ticket is set to `Status: done`.
  - A failing gate means the agent keeps fixing.
  - If the check cannot run (missing token, network failure or outage), the agent stops and asks the developer.
- [ ] The agent instructions forbid changing issue or hotspot statuses, and forbid NOSONAR without explicit per-line approval. Suspected false positives are raised with the developer.
- [ ] The SonarQube Cloud reference gains developer setup:
  - personal token creation
  - organization membership with Execute Analysis only
  - exporting `SONAR_TOKEN` without saving it in shell history
  - the `scan` and `cleanup` commands, and what each refusal means
- [ ] The developer "Checks before finishing" section links to the reference.
- [ ] Local links and anchors resolve, and the public configuration check passes.
