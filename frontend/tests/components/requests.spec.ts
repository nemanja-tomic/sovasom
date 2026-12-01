import { expect, test } from '@playwright/test';

test('draft choices and notes remain separate and summary is readable', async ({
  page,
}) => {
  await page.goto('/iframe.html?id=office-request-panel--draft&viewMode=story');
  await page.getByLabel('Note', { exact: true }).fill('No sugar');
  await page.getByRole('button', { name: 'Add line', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Coffee choice', exact: true })
    .selectOption('blend');
  await page.getByRole('button', { name: 'Add line', exact: true }).click();
  await expect(page.getByText('Estimated total: 440.00 RSD')).toBeVisible();
  await page
    .getByRole('button', { name: 'Submit request', exact: true })
    .click();
  await expect(
    page.getByText('Submitted request', { exact: true }),
  ).toBeVisible();
});
for (const story of ['draft', 'notes-and-choices', 'submitted', 'locked']) {
  test(`@visual request ${story}`, async ({ page }) => {
    await page.goto(
      `/iframe.html?id=office-request-panel--${story}&viewMode=story`,
    );
    await expect(
      page.getByRole('region', { name: 'Your request' }),
    ).toBeVisible();
    await expect(page.getByText('Loading your request…')).toHaveCount(0);
    if (story === 'notes-and-choices')
      await expect(page.getByText('Estimated total: 440.00 RSD')).toBeVisible();
    await expect(page).toHaveScreenshot(`request-${story}.png`, {
      fullPage: true,
      animations: 'disabled',
    });
  });
}
