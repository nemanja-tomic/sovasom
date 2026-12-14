# 04: Narrow and speed up the scanner's analysis

Status: done
Type: task
Blocked by: 03

Part of the [Faster Sonar check spec](../spec.md).

## What to build

- The JS/TS sensor found five `tsconfig.json` files, four of them under the ignored `.scratch/private`. Point it at the project's own config (`sonar.typescript.tsconfigPaths` in `sonar-project.properties`).
- `SCANNER_IMAGE` (`sonarsource/sonar-scanner-cli:12.5.0.4351_8.5.0`) is amd64-only, so Docker emulates it on Apple Silicon. Check Docker Hub for the latest stable tag and whether any tag publishes `linux/arm64`. If one does, pin it per the repo's versioning rules. If not, record that finding under `## Comments` and leave the pin.
- Compare sensor times (`Sensor … (done) | time=`) in the scanner output before and after, and record them under `## Comments`.

## Acceptance criteria

- [x] The scanner output lists only the project's tsconfig
- [x] Image decision recorded with evidence
- [x] Branch scan passes

## Comments

- `sonar.typescript.tsconfigPaths=frontend/tsconfig.json` in `sonar-project.properties`. The scanner now logs `Resolving provided TSConfig files using '/usr/src/frontend/tsconfig.json'` and `Found 1 tsconfig.json file(s): [/usr/src/frontend/tsconfig.json]`; before, it found 5, four under `.scratch/private`, each creating an empty TypeScript program. It still analyses the same 90 files from that config.
- Image: no `sonarsource/sonar-scanner-cli` tag publishes `linux/arm64`. Checked on 2026-12-14: all 55 tags on Docker Hub (`hub.docker.com/v2/repositories/sonarsource/sonar-scanner-cli/tags`) list only `linux/amd64`. `docker manifest inspect` of `12.5.0.4351_8.5.0` returns a single-platform manifest, not a manifest list. The latest GitHub release of `SonarSource/sonar-scanner-cli-docker` is `12.5.0.4351_8.5.0` (2026-11-23), which is the current pin, so the pin stays. On Apple Silicon the scanner runs emulated: it provisions an x86_64 JRE and the JS/TS sensor an x64 Node.js runtime.
- Sensor times on this machine (Apple Silicon, `SSL_CERT_FILE` set), same coverage, branch `faster-sonar-check`:

  | Sensor or step            | Before (5 tsconfigs) | After, full scan | After, reuse rerun |
  | ------------------------- | -------------------- | ---------------- | ------------------ |
  | JavaScript/TypeScript/CSS | 102.1 s              | 99.2 s           | 92.5 s             |
  | Python Sensor             | 80.8 s               | 85.7 s           | 87.3 s             |
  | JsSecuritySensorV2        | 27.7 s               | 26.7 s           | 25.8 s             |
  | PythonSecuritySensor      | 15.0 s               | 17.0 s           | 13.9 s             |
  | Analysis total            | 5 min 30 s           | 5 min 31 s       | 5 min 15 s         |
  | Scanner total             | 6 min 0 s            | 6 min 1 s        | 5 min 45 s         |

  The JS/TS sensor is 3–10 s faster; the scanner total is unchanged within run-to-run noise (the Python sensor alone varies by 7 s). Emulation dominates: JVM, JRE provisioning and engine start take about 45 s and the embedded Node.js start about 20 s before analysis begins. Full `scan` with both suites took about 9.5 min before and after (backend suite 186 s and 189 s).

- Also in scope: after a `scan`, `frontend/coverage/` stays on disk for reuse, and the pre-commit `prettier --check .` (68 files) and `eslint .` (2 warnings) failed on its HTML report. Added `coverage` to `frontend/.prettierignore` and `coverage/**` to the ESLint ignores; the ticket's commit passed the pre-commit hook with `frontend/coverage/` present.
