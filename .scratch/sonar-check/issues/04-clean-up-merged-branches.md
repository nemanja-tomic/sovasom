# 04: Clean up merged branches locally and on the build server

Status: done
Type: task
Blocked by: 01

Part of the [Sonar check spec](../spec.md).

## What to build

Throwaway branches disappear once their work reaches `main`, and no developer needs
administrative rights in SonarQube Cloud for that to happen.

The build server's Sonar job runs a new `prune-merged` command after the `main` scan. It
lists the project's non-main SonarQube Cloud branches and deletes each one whose analysed
commit is an ancestor of the current `main` commit. Unmerged or rewritten branches are left
for SonarQube Cloud's inactive-branch purge.

Locally, a new `cleanup` command deletes the current spec branch's local git branch, but
only after confirming that it has been merged into `main`. It does not touch SonarQube
Cloud.

## Acceptance criteria

- [ ] `prune-merged` deletes only non-main branches whose analysed commit is in `main`'s history, and reports what it deleted and kept.
- [ ] The Sonar job runs `prune-merged` only after the `main` scan, so issue statuses carry over before deletion.
- [ ] `cleanup` refuses an unmerged branch with guidance, and deletes a merged one, switching to `main` first when needed.
- [ ] `cleanup` never calls SonarQube Cloud.
- [ ] CLI tests with real temporary git repositories and a fake SonarQube Cloud API that records deletions cover merged, unmerged and rewritten branches for `prune-merged`, and merged and unmerged branches for `cleanup`.
- [ ] Ruff and the script's tests pass.
