import { expect, test } from '@playwright/test';
for (const story of [
  'full',
  'saving',
  'expanded',
  'filtered',
  'unavailable-saved',
]) {
  test(`@visual request cards ${story}`, async ({ page }, info) => {
    await page.goto(
      `/iframe.html?id=office-request-grid--${story}&viewMode=story`,
    );
    if (story === 'expanded') {
      await expect(page.getByRole('article')).toHaveCount(12);
    } else if (story === 'filtered') {
      await expect(page.getByRole('article')).toHaveCount(6);
    } else if (story === 'unavailable-saved') {
      if (info.project.name === 'phone')
        await page
          .getByRole('button', { name: /Your request · 2 items/ })
          .click();
      await expect(page.getByText(/1 × Espresso Specialty/)).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Remove Espresso Specialty' }),
      ).toBeEnabled();
    } else {
      const espresso = page.getByRole('article', { name: 'Espresso' });
      await expect(espresso).toBeVisible();
      if (story === 'saving')
        await expect(page.getByText('Saving')).toBeVisible();
      else {
        await espresso.getByRole('button', { name: 'Espresso Blend' }).click();
        await expect(espresso.getByLabel('Espresso Blend quantity')).toHaveText(
          '1',
        );
      }
    }
    await expect(page).toHaveScreenshot(`cards-${story}.png`, {
      fullPage: true,
      animations: 'disabled',
    });
    if (info.project.name === 'phone' && story === 'full') {
      const scroll = await page.evaluate(() => window.scrollY);
      await page
        .getByRole('button', { name: /Your request · 2 items/ })
        .click();
      await expect(page.getByText('Estimated total: 300.00 RSD')).toBeVisible();
      await expect(page).toHaveScreenshot('cards-summary.png', {
        animations: 'disabled',
      });
      await page.getByRole('button', { name: /Close summary/ }).click();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);
    }
  });
}
const recovery = {
  checking: 'Could not confirm your request yet',
  mismatch: 'you wanted 2, confirmed 1',
  'missed-closing': 'missed closing',
};
for (const [story, text] of Object.entries(recovery)) {
  test(`@visual request recovery ${story}`, async ({ page }) => {
    await page.goto(
      `/iframe.html?id=office-request-grid--${story}&viewMode=story`,
    );
    await expect(page.getByText(text)).toBeVisible();
    await expect(page.getByText('Checking')).toHaveCount(
      story === 'checking' ? 1 : 0,
    );
    await expect(page).toHaveScreenshot(`recovery-${story}.png`, {
      fullPage: true,
      animations: 'disabled',
    });
  });
}
test('keyboard coffee choice changes the price without adding an item', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-request-grid--partial&viewMode=story',
  );
  const blend = page.getByRole('button', {
    name: 'Flat white Blend',
    exact: true,
  });
  await blend.press('Space');
  await expect(blend).toBeFocused();
  await expect(
    page.getByRole('button', {
      name: 'Request Flat white Blend for 120.00 RSD',
    }),
  ).toBeEnabled();
  await expect(
    page.getByRole('button', { name: 'Remove Flat white Blend' }),
  ).toBeDisabled();
});
test('undo is announced and reverses the last tap', async ({ page }) => {
  await page.goto('/iframe.html?id=office-request-grid--saving&viewMode=story');
  const undo = page.getByRole('button', {
    name: 'Undo adding Espresso Specialty',
  });
  await expect(undo).toBeVisible();
  await expect(
    page.getByRole('status').filter({ hasText: 'Saving' }),
  ).toBeVisible();
  await undo.click();
  await expect(page.getByLabel('Espresso Specialty quantity')).toHaveText('0');
  await expect(undo).toHaveCount(0);
});
