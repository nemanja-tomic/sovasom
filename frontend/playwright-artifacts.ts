import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

// Workers inherit the parent's ID; independent invocations receive separate roots.
export function playwrightArtifacts(suite: 'components' | 'e2e') {
  const run = (process.env.PLAYWRIGHT_RUN_ID ||= randomUUID());
  if (!/^[a-zA-Z0-9_-]+$/.test(run)) {
    throw new Error(
      'PLAYWRIGHT_RUN_ID must contain only letters, digits, _ or -.',
    );
  }
  return {
    outputDir: resolve(import.meta.dirname, 'test-results', suite, run),
    reportDir: resolve(import.meta.dirname, 'playwright-report', suite, run),
  };
}
