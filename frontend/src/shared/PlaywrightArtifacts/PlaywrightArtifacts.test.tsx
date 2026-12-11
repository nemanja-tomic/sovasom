import { afterEach, expect, test, vi } from 'vitest';
import { playwrightArtifacts } from '../../../playwright-artifacts';

afterEach(() => vi.unstubAllEnvs());

test('component and E2E invocations cannot clean each other’s artifacts', () => {
  vi.stubEnv('PLAYWRIGHT_RUN_ID', 'synthetic-run-one');
  const components = playwrightArtifacts('components');
  const e2e = playwrightArtifacts('e2e');
  expect(components.outputDir).not.toBe(e2e.outputDir);
  expect(components.reportDir).not.toBe(e2e.reportDir);
  vi.stubEnv('PLAYWRIGHT_RUN_ID', 'synthetic-run-two');
  const another = playwrightArtifacts('e2e');
  expect(another.outputDir).not.toBe(e2e.outputDir);
  expect(another.reportDir).not.toBe(e2e.reportDir);
});

test('worker imports reuse the invocation ID and reject directory traversal', () => {
  vi.stubEnv('PLAYWRIGHT_RUN_ID', '');
  const first = playwrightArtifacts('e2e');
  expect(playwrightArtifacts('e2e')).toEqual(first);
  vi.stubEnv('PLAYWRIGHT_RUN_ID', '../components');
  expect(() => playwrightArtifacts('e2e')).toThrow('PLAYWRIGHT_RUN_ID');
});
