import { expect, test, type Page } from '@playwright/test';

async function openRunStory(page: Page, story: string) {
  await page.clock.setFixedTime(new Date('2026-12-01T08:35:00Z'));
  await page.goto(`/iframe.html?id=office-runs-panel--${story}&viewMode=story`);
}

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

test('the runner records a partial unavailable quantity', async ({ page }) => {
  await page.goto(
    '/iframe.html?id=office-runs-panel--shopping-unavailable-outcome&viewMode=story',
  );
  const list = page.getByRole('region', { name: 'Shopping list' });
  await list.getByText('3 × Espresso · blend').click();
  const quantity = list.getByRole('spinbutton', {
    name: 'Unavailable quantity for Espresso requested by Sample colleague',
  });
  await quantity.fill('1');
  await list
    .getByRole('button', {
      name: 'Save unavailable quantity for Espresso requested by Sample colleague',
    })
    .click();
  await expect(list.getByText('1 unavailable · 2 to collect')).toBeVisible();
});

test('during shopping the list sits above Everything collected and the request summary', async ({
  page,
}) => {
  await page.goto('/iframe.html?id=office-runs-panel--shopping&viewMode=story');
  const list = await page
    .getByRole('region', { name: 'Shopping list' })
    .boundingBox();
  const collect = await page
    .getByRole('button', { name: 'Everything collected' })
    .boundingBox();
  const cancel = await page
    .getByRole('button', { name: 'Cancel this run' })
    .boundingBox();
  expect(list!.y + list!.height).toBeLessThanOrEqual(collect!.y);
  expect(collect!.y).toBeLessThan(cancel!.y);
});

test('run history loads another page and retains request outcomes', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-runs-panel--history-pagination&viewMode=story',
  );
  const history = page.getByRole('region', { name: 'Run history' });
  await history.getByRole('button', { name: 'Load more' }).click();
  await expect(
    history.getByRole('heading', { name: 'Older espresso run' }),
  ).toBeVisible();
  await expect(
    history.getByRole('link', { name: 'Older espresso run' }),
  ).toHaveAttribute('href', '/runs/older-run');
  await page.goto(
    '/iframe.html?id=office-run-details--collected&viewMode=story',
  );
  await expect(
    page.getByRole('heading', { name: 'Your request' }),
  ).toBeVisible();
  await expect(page.getByText('1 unavailable · 1 collected')).toBeVisible();
});

test('run history presents loading and retryable error states', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-runs-panel--history-loading&viewMode=story',
  );
  await expect(page.getByRole('status')).toContainText('Loading run history');
  await page.goto(
    '/iframe.html?id=office-runs-panel--history-error&viewMode=story',
  );
  await expect(page.getByRole('alert')).toContainText(
    'Could not load run history',
  );
});

test('pending run actions cannot be submitted again', async ({ page }) => {
  for (const [story, label] of [
    ['closing-pending', 'Closing requests…'],
    ['deadline-pending', 'Saving closing time…'],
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
    page.getByRole('button', { name: 'Everything collected' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Close requests now' }),
  ).toHaveCount(0);
});

test('the open-requests list sits under the run actions and above the request', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-runs-panel--accepting-with-shopping-list&viewMode=story',
  );
  const list = page.getByRole('region', { name: 'Shopping list' });
  await expect(list.getByText('3 × Espresso · blend')).toBeVisible();
  await expect(list.getByText('1 × Another colleague')).toBeHidden();
  await list.getByText('3 × Espresso · blend').click();
  await expect(list.getByText('1 × Another colleague')).toBeVisible();
  const closeButton = await page
    .getByRole('button', { name: 'Close requests now' })
    .boundingBox();
  const listBox = await list.boundingBox();
  const request = await page
    .getByRole('region', { name: 'Your request' })
    .boundingBox();
  expect(closeButton!.y).toBeLessThan(listBox!.y);
  expect(listBox!.y + listBox!.height).toBeLessThanOrEqual(request!.y);
});

for (const [story, text] of [
  ['deadline-edit', 'Enter a whole number from 1 to 180.'],
  ['collected', 'Collected'],
  ['cancelled', 'The bakery closed early.'],
  ['history-with-outcomes', '1 unavailable · 1 collected'],
  [
    'accepting-with-shopping-list',
    'Requests still open — list may change until 09:45',
  ],
  ['accepting-with-empty-shopping-list', 'No requests submitted yet.'],
]) {
  test(`@visual runs panel ${story}`, async ({ page }) => {
    await openRunStory(page, story);
    const outcome = page;
    await expect(outcome.getByText(text, { exact: true })).toBeVisible();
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

test('pending collection cannot be submitted again', async ({ page }) => {
  await page.goto(
    '/iframe.html?id=office-runs-panel--shopping-collection-pending&viewMode=story',
  );
  await expect(
    page.getByRole('button', { name: 'Marking collected…' }),
  ).toBeDisabled();
});
test('@visual shopping postcard unavailable quantities', async ({ page }) => {
  await page.goto(
    '/iframe.html?id=office-runs-panel--shopping-unavailable-recorded&viewMode=story',
  );
  await expect(
    page.getByText('1 unavailable · 2 to collect', { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveScreenshot(
    'office-runs-panel--shopping-unavailable-recorded.png',
    { fullPage: true, animations: 'disabled' },
  );
});

test('an unavailable quantity draft can be explicitly discarded', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-runs-panel--shopping-unavailable-draft&viewMode=story',
  );
  const discard = page.getByRole('button', {
    name: 'Discard unavailable quantity changes',
  });
  await expect(discard).toBeVisible();
  const quantity = page.getByRole('spinbutton', {
    name: 'Unavailable quantity for Espresso requested by Sample colleague',
  });
  await expect(quantity).toHaveValue('1');
  await discard.click();
  await expect(quantity).toHaveValue('0');
  await expect(discard).toHaveCount(0);
});

test('a rejected unavailable quantity shows the reason and keeps the draft', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-runs-panel--shopping-unavailable-rejected&viewMode=story',
  );
  await expect(page.getByRole('alert')).toHaveText(
    'Unavailable quantity cannot exceed the requested quantity.',
  );
  await expect(
    page.getByRole('spinbutton', {
      name: 'Unavailable quantity for Espresso requested by Sample colleague',
    }),
  ).toHaveValue('1');
});

test('the runner can open their own request from the run title beside the shopping list', async ({
  page,
}) => {
  await openRunStory(page, 'accepting-with-shopping-list');
  await expect(page.getByRole('link', { name: 'Choose items' })).toBeVisible();
  // Hit-test the rendered point, even when the link covers the heading.
  await page
    .getByRole('heading', { name: /Tuesday morning/ })
    .click({ force: true });
  await expect(page).toHaveURL(/\/runs\/synthetic-run\/request$/);
});

test('closing requests suspends the card but leaves its explicit link visible', async ({
  page,
}) => {
  await openRunStory(page, 'closing-pending');
  await expect(
    page.getByRole('button', { name: 'Closing requests…' }),
  ).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Choose items' })).toBeVisible();
  const before = page.url();
  await page
    .getByRole('heading', { name: /Tuesday morning/ })
    .click({ force: true });
  await expect(page).toHaveURL(before);
});

test('a member can dismiss withdrawal and open their submitted request from the summary', async ({
  page,
}) => {
  await openRunStory(page, 'member-submitted-request');
  const line = page.getByText(/1 × Espresso/);
  await page.getByRole('button', { name: 'Withdraw request' }).click();
  await line.click({ force: true });
  await page.getByRole('button', { name: 'Keep request' }).click();
  await line.click({ force: true });
  await expect(page).toHaveURL(/\/runs\/synthetic-run\/request\/edit$/);
});

for (const [story, state] of [
  ['accepting-with-shopping-list', 'hover'],
  ['member-submitted-request', 'focus'],
  ['administrator-active-run', 'confirmation'],
]) {
  test(`@visual runs panel request link ${state}`, async ({ page }) => {
    await openRunStory(page, story);
    const card = page.getByRole('region', { name: /Tuesday morning/ });
    const link = card.getByRole('link', { name: /Choose items|Edit request/ });
    await expect(link).toBeVisible();
    if (state === 'focus') {
      await page.keyboard.press('Tab');
      await expect(link).toBeFocused();
    } else {
      if (state === 'confirmation')
        await card.getByRole('button', { name: 'Cancel this run' }).click();
      await card
        .getByRole('heading', { name: /Tuesday morning/ })
        .hover({ force: true });
    }
    await expect(card).toHaveScreenshot(`open-run-${state}.png`);
  });
}
