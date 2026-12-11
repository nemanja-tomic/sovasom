# 04: WSL2 support

Status: ready-for-agent
Type: task
Blocked by: 01, 02

Part of the [trusted local HTTPS spec](../spec.md).

## What to build

A Windows developer running the stack inside WSL2 can use the install, status and
uninstall commands. Trust goes into their Windows user's root certificate store, which
Chrome and Edge on Windows use, without an administrator password. Stacks running in WSL2
then open without a certificate warning in those browsers.

## Acceptance criteria

- [ ] WSL2 is detected from the WSL environment. Native Linux stays unsupported and keeps the manual-steps message.
- [ ] Install adds the CA to the Windows current-user root store through `certutil.exe`, using a Windows path converted from the Linux path. The machine store is never used.
- [ ] Status reports whether the CA is trusted in the Windows current-user root store.
- [ ] Uninstall removes only this CA from the Windows current-user root store.
- [ ] When WSL interop is unavailable, each command prints the exact manual Windows command and exits non-zero, and no files are left half-configured.
- [ ] The CA and its key stay in the Linux home with owner-only permissions.
- [ ] CLI tests with fake `certutil.exe` and `wslpath` on `PATH` cover:
  - install, status and uninstall arguments, including the current-user flag
  - interop being unavailable
  - native Linux staying unsupported
- [ ] The development guide documents WSL2 setup, the Windows confirmation dialog and the manual fallback.
- [ ] Ruff and the relevant tests pass.
- [ ] Browser check on a Windows machine with WSL2: a local stack opens without a warning in Chrome or Edge. If no Windows machine is available, report this check as blocked.
