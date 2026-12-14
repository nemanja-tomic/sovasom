# 05: Troubleshooting and agent workflow for long scans

Status: ready-for-agent
Type: task
Blocked by: 04

Part of the [Faster Sonar check spec](../spec.md).

## What to build

- In `docs/reference/sonarqube-cloud.md`, add a troubleshooting entry: the scanner's SCM blame fails with `org.eclipse.jgit.errors.MissingObjectException: Missing blob`. Fix: `git repack -a -d` and delete `.git/objects/pack/multi-pack-index`. JGit failed to read objects reachable only through the multi-pack index.
- In the root `AGENTS.md` "Sonar check" section, add one line telling agents to run `scan` in the background with output written to a log file with `tee`, and to report progress from that log. Follow the `writing-for-agents` skill.

## Acceptance criteria

- [ ] Troubleshooting entry added
- [ ] `AGENTS.md` line added, no other `AGENTS.md` changes
