import { expect, test } from '@playwright/test';

test('coffee choice is keyboard accessible and unavailable choices stay disabled', async ({
  page,
}) => {
  await page.goto('/iframe.html?id=office-menus--browse&viewMode=story');
  const coffee = page.getByRole('region', { name: 'Flat white' });
  await expect(coffee.getByRole('radio', { name: 'Specialty' })).toBeChecked();
  await coffee.getByRole('radio', { name: 'Specialty' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(coffee.getByText('190.00 RSD')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Juice' }).getByRole('radio'),
  ).toHaveCount(0);
});

test('maintenance validation, pending and save failure', async ({ page }) => {
  for (const story of ['maintenance', 'saving', 'save-failure']) {
    await page.goto(`/iframe.html?id=office-menus--${story}&viewMode=story`);
    await page
      .getByRole('button', { name: 'Edit Flat white', exact: true })
      .click();
    await page.getByLabel('Specialty price (RSD)').fill('-1');
    await page.getByRole('button', { name: 'Save item', exact: true }).click();
    expect(
      await page
        .getByLabel('Specialty price (RSD)')
        .evaluate((input: HTMLInputElement) => input.validity.rangeUnderflow),
    ).toBe(true);
    await page.getByLabel('Specialty price (RSD)').fill('260');
    await page.getByRole('button', { name: 'Save item', exact: true }).click();
    if (story === 'maintenance')
      await expect(page.getByRole('status')).toHaveText('Menu item saved.');
    if (story === 'saving')
      await expect(
        page.getByRole('button', { name: 'Saving…' }),
      ).toBeDisabled();
    if (story === 'save-failure')
      await expect(page.getByRole('alert')).toContainText(
        'Only menu maintainers',
      );
  }
});
for (const story of [
  'browse',
  'maintenance',
  'administrator',
  'maintainer',
  'full',
  'read-only',
]) {
  test(`@visual menus ${story}`, async ({ page }) => {
    await page.goto(`/iframe.html?id=office-menus--${story}&viewMode=story`);
    await expect(
      page.getByRole('region', { name: 'Flat white' }),
    ).toBeVisible();
    if (story === 'maintenance')
      await page
        .getByRole('button', { name: 'Edit Flat white', exact: true })
        .click();
    if (story === 'read-only' || story === 'maintainer') {
      const favourites = page.getByRole('region', {
        name: 'Office favourites',
      });
      await expect(
        favourites
          .getByRole('listitem')
          .filter({ hasText: 'Hot chocolate' })
          .getByText(/Currently unavailable/),
      ).toBeVisible();
      if (story === 'read-only')
        await expect(favourites.getByRole('button')).toHaveCount(0);
    }
    await expect(page).toHaveScreenshot(`menus-${story}.png`, {
      fullPage: true,
      animations: 'disabled',
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test('navigation retains a menu draft until it is explicitly discarded', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-visit-drafts--menu-draft&viewMode=story',
  );
  await page
    .getByRole('button', { name: 'Edit Flat white', exact: true })
    .click();
  await page.getByLabel('Item name').fill('Unfinished menu edit');
  await page.getByRole('link', { name: 'Office runs', exact: true }).click();
  await expect(page).toHaveURL(/\/runs$/);
  await page.getByRole('link', { name: 'Menus', exact: true }).click();
  await expect(page.getByLabel('Item name')).toHaveValue(
    'Unfinished menu edit',
  );
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page
    .getByRole('button', { name: 'Edit Flat white', exact: true })
    .click();
  await expect(page.getByLabel('Item name')).toHaveValue('Flat white');
});
