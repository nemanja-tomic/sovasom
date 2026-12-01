import { expect, test } from '@playwright/test';

test('the shopping list expands colleague contributions by shop', async ({
  page,
}) => {
  await page.goto('/iframe.html?id=office-runs-panel--shopping&viewMode=story');
  const list = page.getByRole('region', { name: 'Shopping list' });
  await expect(
    list.getByRole('heading', { name: 'Coffee shop' }),
  ).toBeVisible();
  await expect(list.getByRole('heading', { name: 'Bakery' })).toBeVisible();
  await expect(list.getByText('1 × Another colleague')).toBeHidden();
  await list.getByText('3 × Espresso · blend').click();
  await expect(list.getByText('1 × Another colleague')).toBeVisible();
  await expect(list.getByText('Submitted as 1 × House espresso')).toBeVisible();
  await expect(
    list.locator('details[open]').getByText('2 × Sample colleague'),
  ).toBeVisible();
});

test('pending run actions cannot be submitted again', async ({ page }) => {
  for (const [story, label] of [
    ['closing-pending', 'Closing requests…'],
    ['deadline-pending', 'Saving closing time…'],
    ['collection-pending', 'Marking collected…'],
    ['cancellation-pending', 'Cancelling…'],
  ]) {
    await page.goto(
      `/iframe.html?id=office-runs-panel--${story}&viewMode=story`,
    );
    await expect(page.getByRole('button', { name: label })).toBeDisabled();
  }
});

test('a stale close action refreshes the run and keeps the rejection visible', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-runs-panel--stale-action&viewMode=story',
  );
  await expect(page.getByRole('alert')).toContainText('This run changed.');
  await expect(
    page.getByRole('heading', { name: 'Shopping list' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Close requests now' }),
  ).toHaveCount(0);
});

for (const [story, text] of [
  ['deadline-edit', 'Enter a whole number from 1 to 180.'],
  ['collected', 'Link to this run'],
  ['cancelled', 'The bakery closed early.'],
]) {
  test(`@visual runs panel ${story}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-01T08:35:00Z'));
    await page.goto(
      `/iframe.html?id=office-runs-panel--${story}&viewMode=story`,
    );
    await expect(page.getByText(text, { exact: true })).toBeVisible();
    if (story === 'deadline-edit') {
      await expect(page.getByText('10:00', { exact: true })).toBeVisible();
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(page).toHaveScreenshot(`office-runs-panel--${story}.png`, {
      fullPage: true,
      animations: 'disabled',
    });
  });
}
