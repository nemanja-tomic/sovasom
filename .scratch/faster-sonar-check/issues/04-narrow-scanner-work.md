# 04: Narrow and speed up the scanner's analysis

Status: ready-for-agent
Type: task
Blocked by: 03

Part of the [Faster Sonar check spec](../spec.md).

## What to build

- The JS/TS sensor found five `tsconfig.json` files, four of them under the ignored `.scratch/private`. Point it at the project's own config (`sonar.typescript.tsconfigPaths` in `sonar-project.properties`).
- `SCANNER_IMAGE` (`sonarsource/sonar-scanner-cli:12.5.0.4351_8.5.0`) is amd64-only, so Docker emulates it on Apple Silicon. Check Docker Hub for the latest stable tag and whether any tag publishes `linux/arm64`. If one does, pin it per the repo's versioning rules. If not, record that finding under `## Comments` and leave the pin.
- Compare sensor times (`Sensor … (done) | time=`) in the scanner output before and after, and record them under `## Comments`.

## Acceptance criteria

- [ ] The scanner output lists only the project's tsconfig
- [ ] Image decision recorded with evidence
- [ ] Branch scan passes
