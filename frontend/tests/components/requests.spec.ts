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
test('a preserved unavailable line can be reduced with a note', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-request-panel--editing-saved-lines&viewMode=story',
  );
  await expect(
    page.getByText(/Original flat white.*275.00 RSD.*Saved price/),
  ).toBeVisible();
  const quantity = page.getByLabel('Quantity for line 1', { exact: true });
  const save = page.getByRole('button', { name: 'Save changes' });
  await quantity.fill('3');
  await expect(save).toBeDisabled();
  await quantity.fill('1');
  await page.getByLabel('Note for line 1', { exact: true }).fill('Extra hot');
  await expect(page.getByText('Estimated total: 465.00 RSD')).toBeVisible();
  await expect(save).toBeEnabled();
});

test('a closing conflict leaves the submitted request visible and locked', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-request-panel--edit-conflict&viewMode=story',
  );
  await expect(page.getByRole('alert')).toHaveText(
    'Requests are closed for this run.',
  );
  await expect(
    page.getByText('1 × Flat white · specialty · 250.00 RSD'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit request' })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('button', { name: 'Withdraw request' }),
  ).toHaveCount(0);
});

for (const story of [
  'overview-empty',
  'overview-submitted',
  'contextual-editing',
  'blocked-draft',
  'draft',
  'notes-and-choices',
  'submitted',
  'locked',
  'editing-saved-lines',
  'locked-saved-request',
  'withdrawal-confirmation',
]) {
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
    if (story === 'editing-saved-lines')
      await expect(
        page.getByRole('button', { name: 'Save changes' }),
      ).toBeVisible();
    if (story === 'withdrawal-confirmation')
      await expect(
        page.getByRole('button', { name: 'Confirm withdrawal' }),
      ).toBeVisible();
    await expect(page).toHaveScreenshot(`request-${story}.png`, {
      fullPage: true,
      animations: 'disabled',
    });
  });
}
