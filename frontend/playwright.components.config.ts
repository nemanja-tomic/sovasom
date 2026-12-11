import { defineConfig } from '@playwright/test';
import { playwrightArtifacts } from './playwright-artifacts.ts';

// Checked-in baselines are rendered in the pinned Linux image used by CI.
if (
  process.platform !== 'linux' &&
  process.argv.some(
    (argument) =>
      argument === '-u' || argument.startsWith('--update-snapshots'),
  )
) {
  throw new Error(
    'Update visual baselines in the pinned Linux Playwright container. See README.md.',
  );
}

const artifacts = playwrightArtifacts('components');

export default defineConfig({
  outputDir: artifacts.outputDir,
  updateSnapshots: process.platform === 'linux' ? undefined : 'none',
  testDir: './src',
  testMatch: '**/*.spec.ts',
  workers: 2,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: artifacts.reportDir }],
  ],
  forbidOnly: !!process.env.CI,
  snapshotPathTemplate:
    '{testDir}/{testFileDir}/__screenshots__/{projectName}/{arg}{ext}',
  use: {
    baseURL: 'http://127.0.0.1:6006',
    browserName: 'chromium',
    timezoneId: 'UTC',
    locale: 'en-US',
  },
  webServer: {
    command: process.env.STORYBOOK_STATIC
      ? 'node ../scripts/serve-storybook.mjs'
      : 'npm run storybook',
    url: 'http://127.0.0.1:6006',
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 } } },
  ],
});
