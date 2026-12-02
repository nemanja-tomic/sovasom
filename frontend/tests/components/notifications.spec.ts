import { expect, test } from '@playwright/test';

for (const state of [
  'available',
  'denied',
  'unsupported',
  'enabled',
  'expired',
]) {
  test(`notification device state ${state}`, async ({ page }) => {
    await page.goto(
      `/iframe.html?id=office-notifications--${state}&viewMode=story`,
    );
    await expect(
      page.getByRole('heading', { name: 'Notifications' }),
    ).toBeVisible();
    await expect(page.getByLabel('New runs')).toBeChecked();
    if (state === 'denied' || state === 'unsupported') {
      await expect(
        page.getByRole('button', { name: 'Enable notifications' }),
      ).toHaveCount(0);
    }
  });
  test(`@visual notification ${state}`, async ({ page }) => {
    await page.goto(
      `/iframe.html?id=office-notifications--${state}&viewMode=story`,
    );
    await expect(
      page.getByRole('heading', { name: 'Notifications' }),
    ).toBeVisible();
    await expect(page).toHaveScreenshot(`notifications-${state}.png`);
  });
}

test('foreground collection notice links to current run state', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-pushnotice--collected&viewMode=story',
  );
  await expect(
    page.getByRole('link', { name: 'Items collected' }),
  ).toHaveAttribute('href', '/?run=example-run');
});

test('@visual foreground collected notice', async ({ page }) => {
  await page.goto(
    '/iframe.html?id=office-pushnotice--collected&viewMode=story',
  );
  await expect(
    page.getByRole('link', { name: 'Items collected' }),
  ).toBeVisible();
  await expect(page).toHaveScreenshot('foreground-collected.png');
});
