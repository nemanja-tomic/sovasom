import { type Page } from '@playwright/test';

export async function announceRun(page: Page) {
  await page.getByRole('link', { name: 'Announce a run', exact: true }).click();
  await page
    .getByRole('button', { name: 'Announce a 15-minute run', exact: true })
    .click();
}
