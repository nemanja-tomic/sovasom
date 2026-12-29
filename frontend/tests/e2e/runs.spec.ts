import { expect, type BrowserContext, type Page } from '@playwright/test';
import { announceRun } from './announce-run';
import { test } from './legacy-run';

let secondContext: BrowserContext | undefined;

test.afterEach(async ({ page }) => {
  try {
    if (page.isClosed() || page.url() === 'about:blank') return;
    await page.evaluate(async () => {
      const identityResponse = await fetch('/api/auth/session');
      if (!identityResponse.ok) return;
      const identity = await identityResponse.json();
      const activeResponse = await fetch('/api/office/runs/active');
      if (!activeResponse.ok) return;
      const run = await activeResponse.json();
      if (!run) return;
      await fetch(`/api/office/runs/${run.id}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': identity.csrf_token,
        },
        body: JSON.stringify({
          revision: run.revision,
          reason: 'E2E test cleanup',
        }),
      });
    });
  } finally {
    await secondContext?.close();
    secondContext = undefined;
  }
});

async function signIn(
  page: import('@playwright/test').Page,
  email = 'colleague@example.com',
  password = 'synthetic password only',
) {
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Office runs' }),
  ).toBeVisible();
}

test('a colleague announces, shares, cancels and replaces the office run', async ({
  page,
  browser,
}) => {
  await signIn(page);
  await expect(
    page.getByRole('heading', { name: 'No active run' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Announce a run', exact: true }).click();
  await expect(page).toHaveURL(/\/runs\/announce$/);
  await expect(page.getByRole('button', { name: '15 min' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: '10 min' }).click();
  await page.getByRole('button', { name: 'Announce a 10-minute run' }).click();
  const active = page.locator('.active-run');
  await expect(active).toBeVisible();
  await expect(active.locator('#active-run-title')).toHaveText(
    /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) (morning|afternoon|evening) — .+$/,
  );
  const title = await active.locator('#active-run-title').innerText();
  await expect(active.getByText('Runner: Test colleague')).toBeVisible();
  await expect(active.locator('.run-deadline strong').first()).toHaveText(
    /\d{2}:\d{2}/,
  );
  await expect(
    page.getByText('Your run is on. The request window has started.', {
      exact: true,
    }),
  ).toBeVisible();

  secondContext = await browser.newContext({
    ignoreHTTPSErrors: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  const second = await secondContext.newPage();
  await signIn(second);
  await expect(second.locator('#active-run-title')).toHaveText(title, {
    timeout: 10000,
  });
  expect(
    await second.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

  const runId = new URL(page.url()).searchParams.get('announced');
  const path = '/runs/' + runId + '/request';
  const choose = active.getByRole('link', { name: 'Choose items' });
  const heading = active.getByRole('heading', { name: title });
  await expect(choose).toHaveAttribute('href', path);
  // A real pointer hits the extended link over the non-interactive content.
  for (const target of [
    heading,
    active.getByText('Runner: Test colleague'),
    active.getByText('Time remaining'),
  ]) {
    await expect(choose).toBeVisible();
    await target.click({ force: true });
    await expect(page).toHaveURL(path);
    await page.goBack();
  }
  await expect(choose).toBeVisible();
  await active.click({ force: true, position: { x: 30, y: 12 } });
  await expect(page).toHaveURL(path);
  await page.goBack();
  await expect(choose).toBeVisible();
  for (const options of [
    { button: 'middle' as const },
    { modifiers: ['ControlOrMeta' as const] },
  ]) {
    const popup = page.context().waitForEvent('page');
    await heading.click({ ...options, force: true });
    const tab = await popup;
    await expect(tab).toHaveURL(path);
    await tab.close();
  }
  await active.getByRole('button', { name: 'Close requests now' }).focus();
  await page.keyboard.press('Tab');
  await expect(choose).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(
    active.getByRole('button', { name: 'Cancel this run' }),
  ).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(path);
  await page.goBack();
  await expect(
    second.getByRole('link', { name: 'Choose items' }),
  ).toBeVisible();
  await second.getByText('Runner: Test colleague').tap({ force: true });
  await expect(second).toHaveURL(path);
  await page.getByRole('button', { name: 'Cancel this run' }).click();
  await heading.click({ force: true });
  await expect(page.getByText('Cancel this run?')).toBeVisible();
  await page.getByLabel('Optional reason').fill('Plans changed');
  await page.getByRole('link', { name: 'Menus', exact: true }).click();
  await page.getByRole('link', { name: 'Office runs', exact: true }).click();
  await expect(page.getByLabel('Optional reason')).toHaveValue('Plans changed');
  await page.getByRole('button', { name: 'Confirm cancellation' }).click();
  await expect(page).toHaveURL(/\/runs\/[^/]+$/);
  await expect(
    page
      .getByRole('region', { name: 'Run details' })
      .getByText('Cancelled', { exact: true }),
  ).toBeVisible();
  await page.reload();
  await page
    .getByRole('region', { name: 'Run details' })
    .getByRole('link', { name: 'Office runs' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'No active run' }),
  ).toBeVisible();
  await page.goto('/runs/announce');
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  await expect(page.locator('.active-run')).toBeVisible();
});

test('custom run duration rejects out-of-range and fractional minutes', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/runs/announce');
  const custom = page.getByLabel('Custom minutes (1–180)');
  await custom.fill('2.5');
  await expect(
    page.getByText('Enter a whole number from 1 to 180.'),
  ).toContainText('whole number from 1 to 180');
  await expect(page.getByRole('button', { name: /Announce a/ })).toBeDisabled();
  await custom.fill('180');
  await expect(
    page.getByRole('button', { name: 'Announce a 180-minute run' }),
  ).toBeEnabled();
});

test('an unused run expires and the office can announce the next run', async ({
  page,
}) => {
  test.setTimeout(100_000);
  await signIn(page);
  await page.goto('/runs/announce');
  await page.getByLabel('Custom minutes (1–180)').fill('1');
  await page.getByRole('button', { name: 'Announce a 1-minute run' }).click();
  await expect(page.locator('.active-run')).toBeVisible();
  const officeUrl = page.url();
  const activeResponse = await page
    .context()
    .request.get(new URL('/api/office/runs/active', officeUrl).toString());
  const activeRun = await activeResponse.json();
  await page.goto('about:blank');
  await page.waitForTimeout(65_000);
  const historyResponse = await page
    .context()
    .request.get(new URL('/api/office/runs/history', officeUrl).toString());
  const history = (await historyResponse.json()) as {
    runs: { id: string; status: string }[];
  };
  expect(
    history.runs.some(
      (run) => run.id === activeRun.id && run.status === 'cancelled',
    ),
  ).toBe(true);
  await page.goto(officeUrl);
  await expect(
    page.getByRole('heading', { name: 'No active run' }),
  ).toBeVisible();
  await page.goto('/runs/announce');
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  await expect(page.locator('.active-run')).toBeVisible();
});

test('runner changes the deadline, shops by contribution and releases the slot', async ({
  page,
}) => {
  await signIn(page);
  const suffix = Date.now();
  const coffee = `Lifecycle espresso ${suffix}`;
  const bakery = `Lifecycle pastry ${suffix}`;
  await page.evaluate(
    async ({ coffee, bakery }) => {
      const identity = await (await fetch('/api/auth/session')).json();
      for (const [shop, values] of [
        [
          'coffee',
          {
            name: coffee,
            kind: 'coffee',
            blend_price: '120',
            specialty_price: '180',
          },
        ],
        ['bakery', { name: bakery, kind: 'other', price: '150' }],
      ]) {
        const response = await fetch(`/api/office/menus/${shop}/items`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': identity.csrf_token,
          },
          body: JSON.stringify(values),
        });
        if (!response.ok)
          throw new Error('Unable to create synthetic menu item');
      }
    },
    { coffee, bakery },
  );

  await page.goto('/runs/announce');
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  const active = page.locator('.active-run');
  await expect(active).toBeVisible();
  const runId = await page.evaluate(async () => {
    const response = await fetch('/api/office/runs/active');
    return ((await response.json()) as { id: string }).id;
  });
  for (const minutes of ['40', '5']) {
    await active.getByRole('button', { name: 'Change closing time' }).click();
    await active.getByText('Time remaining').click({ force: true });
    await active.getByLabel('Minutes from now (1–180)').fill(minutes);
    await page.getByRole('link', { name: 'Menus', exact: true }).click();
    await page.getByRole('link', { name: 'Office runs', exact: true }).click();
    await expect(active.getByLabel('Minutes from now (1–180)')).toHaveValue(
      minutes,
    );
    await active.getByRole('button', { name: 'Save closing time' }).click();
    await expect(page.getByText('Closing time updated.')).toBeVisible();
    await expect(active.locator('.run-deadline')).toContainText(
      minutes === '40' ? /39:\d\d|40:00/ : /4:\d\d|5:00/,
    );
  }

  await page.getByRole('link', { name: 'Choose items', exact: true }).click();
  const request = page.getByRole('region', { name: 'Your request' });
  await request
    .getByRole('combobox', { name: 'Item', exact: true })
    .selectOption({ label: coffee });
  await request.getByLabel('Quantity', { exact: true }).fill('2');
  await request.getByLabel('Note', { exact: true }).fill('Extra hot');
  await request.getByRole('button', { name: 'Add line' }).click();
  await request
    .getByRole('combobox', { name: 'Item', exact: true })
    .selectOption({ label: bakery });
  await request.getByRole('button', { name: 'Add line' }).click();
  await request.getByRole('button', { name: 'Submit request' }).click();
  await expect(
    request.getByText('Submitted request', { exact: true }),
  ).toBeVisible();

  await active.getByRole('button', { name: 'Close requests now' }).click();
  const list = page.getByRole('region', { name: 'Shopping list' });
  await expect(
    list.getByRole('heading', { name: 'Coffee shop' }),
  ).toBeVisible();
  await expect(list.getByRole('heading', { name: 'Bakery' })).toBeVisible();
  await list.getByText(`2 × ${coffee} · specialty`).click();
  await expect(list.getByText('2 × Test colleague')).toBeVisible();
  const unavailableInput = list.getByRole('spinbutton', {
    name: `Unavailable quantity for ${coffee} requested by Test colleague`,
  });
  await unavailableInput.fill('1');
  await page.getByRole('link', { name: 'Menus', exact: true }).click();
  await page.getByRole('link', { name: 'Office runs', exact: true }).click();
  await list.getByText(`2 × ${coffee} · specialty`).click();
  await expect(unavailableInput).toHaveValue('1');
  await list
    .getByRole('button', {
      name: `Save unavailable quantity for ${coffee} requested by Test colleague`,
    })
    .click();
  await expect(
    list.getByText('1 unavailable · 1 to collect').first(),
  ).toBeVisible();
  await expect(
    list.locator('summary').filter({ hasText: bakery }),
  ).toBeVisible();
  await expect(
    active.getByRole('button', { name: 'Change closing time' }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

  await page.getByRole('button', { name: 'Everything collected' }).click();
  const completedRun = page.getByRole('region', { name: 'Run details' });
  await expect(
    completedRun.getByText('Collected', { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/runs/${runId}$`));
  await page.goto('/runs/announce');
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  await expect(active).toBeVisible();
  await page.goto(`/runs/${runId}`);
  await expect(
    completedRun.getByText('Collected', { exact: true }),
  ).toBeVisible();
  await expect(
    completedRun.getByText(new RegExp(`2 × ${coffee}.*180.00 RSD each`)),
  ).toBeVisible();
  await expect(
    completedRun.getByText('1 unavailable · 1 collected'),
  ).toBeVisible();
});

test('run history paginates retained cancellations and opens their details', async ({
  page,
}) => {
  await signIn(page);
  const pageOneRunId = await page.evaluate(async () => {
    const identity = await (await fetch('/api/auth/session')).json();
    const headers = {
      'Content-Type': 'application/json',
      'X-CSRF-Token': identity.csrf_token,
    };
    let pageOneRunId = '';
    for (let index = 0; index < 12; index++) {
      const announced = await fetch('/api/office/runs', {
        method: 'POST',
        headers,
        body: JSON.stringify({ duration_minutes: 15 }),
      });
      const run = await announced.json();
      const cancelled = await fetch(`/api/office/runs/${run.id}/cancel`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          revision: run.revision,
          reason: `History page ${index}`,
        }),
      });
      if (!announced.ok || !cancelled.ok)
        throw new Error('Unable to create retained history rows');
      if (index === 1) pageOneRunId = run.id as string;
    }
    return pageOneRunId;
  });
  await page.goto('/history');
  const history = page.getByRole('region', { name: 'Run history' });
  await expect(
    history.getByText('History page 11', { exact: true }),
  ).toBeVisible();
  await expect(
    history.getByText('History page 2', { exact: true }),
  ).toBeVisible();
  await expect(
    history.getByText('History page 1', { exact: true }),
  ).toBeHidden();
  await history.getByRole('button', { name: 'Load more' }).click();
  await expect(
    history.getByText('History page 1', { exact: true }),
  ).toBeVisible();
  await history.locator(`a[href="/runs/${pageOneRunId}"]`).click();
  await expect(page.getByText('No requests were submitted.')).toBeVisible();
});

test('a colleague sees original quantities and unavailable outcomes after reload', async ({
  page,
  browser,
}) => {
  await signIn(page);
  const setup = await page.evaluate(async () => {
    const identity = await (await fetch('/api/auth/session')).json();
    const headers = {
      'Content-Type': 'application/json',
      'X-CSRF-Token': identity.csrf_token,
    };
    const suffix = Date.now();
    const item = await fetch('/api/office/menus/coffee/items', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: `Unavailable coffee ${suffix}`,
        kind: 'coffee',
        blend_price: '120',
        specialty_price: '180',
      }),
    });
    const pastry = await fetch('/api/office/menus/bakery/items', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: `Unavailable pastry ${suffix}`,
        kind: 'other',
        price: '150',
      }),
    });
    const member = await fetch('/api/office/colleagues', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email: `outcome-${suffix}@example.com`,
        display_name: 'Outcome member',
      }),
    });
    if (!item.ok || !pastry.ok || !member.ok)
      throw new Error('Unable to create synthetic outcome data');
    const handoff = await member.json();
    return {
      item: (await item.json()).name as string,
      pastry: (await pastry.json()).name as string,
      email: handoff.colleague.email as string,
      temporary: handoff.temporary_password as string,
    };
  });

  secondContext = await browser.newContext({ ignoreHTTPSErrors: true });
  const member = await secondContext.newPage();
  const memberPassword = 'synthetic outcome password only';
  await member.goto('/');
  await member.getByLabel('Email', { exact: true }).fill(setup.email);
  await member.getByLabel('Password', { exact: true }).fill(setup.temporary);
  await member.getByRole('button', { name: 'Sign in' }).click();
  await member.getByLabel('New password').fill(memberPassword);
  await member.getByLabel('Confirm password').fill(memberPassword);
  await member.getByRole('button', { name: 'Save personal password' }).click();
  await expect(
    member.getByText('Personal password saved. Please sign in.'),
  ).toBeVisible();
  await signIn(member, setup.email, memberPassword);

  await page.goto('/runs/announce');
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  const title = await page.locator('#active-run-title').innerText();
  const runId = await page.evaluate(async () => {
    const response = await fetch('/api/office/runs/active');
    return ((await response.json()) as { id: string }).id;
  });
  await page.evaluate(
    async ({ runId, itemName }) => {
      const identity = await (await fetch('/api/auth/session')).json();
      const menus = await (await fetch('/api/office/menus')).json();
      const item = menus
        .flatMap(
          (shop: { items: { id: string; name: string }[] }) => shop.items,
        )
        .find((row: { name: string }) => row.name === itemName);
      const response = await fetch(`/api/office/runs/${runId}/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': identity.csrf_token,
        },
        body: JSON.stringify({
          lines: [
            {
              item_id: item.id,
              quantity: 1,
              coffee_choice: 'blend',
              note: 'Private runner contribution',
            },
          ],
        }),
      });
      if (!response.ok)
        throw new Error('Unable to submit the runner privacy fixture');
    },
    { runId, itemName: setup.item },
  );
  await member.bringToFront();
  await member.getByRole('link', { name: 'Choose items', exact: true }).click();
  const request = member.getByRole('region', { name: 'Your request' });
  await request
    .getByRole('combobox', { name: 'Item', exact: true })
    .selectOption({ label: setup.item });
  await request.getByLabel('Quantity', { exact: true }).fill('3');
  await request.getByRole('button', { name: 'Add line' }).click();
  await request
    .getByRole('combobox', { name: 'Item', exact: true })
    .selectOption({ label: setup.pastry });
  await request.getByRole('button', { name: 'Add line' }).click();
  await request.getByRole('button', { name: 'Submit request' }).click();
  await expect(
    request.getByText('Submitted request', { exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Close requests now' }).click();
  const list = page.getByRole('region', { name: 'Shopping list' });
  await list.getByText(`3 × ${setup.item} · specialty`).click();
  await expect(
    member.getByRole('heading', { name: 'Shopping list' }),
  ).toHaveCount(0);
  const unavailable = list.getByRole('spinbutton', {
    name: `Unavailable quantity for ${setup.item} requested by Outcome member`,
  });
  await unavailable.fill('2');
  await list
    .getByRole('button', {
      name: `Save unavailable quantity for ${setup.item} requested by Outcome member`,
    })
    .click();
  await expect(
    list.getByText('2 unavailable · 1 to collect').first(),
  ).toBeVisible();
  await expect(request.getByText('2 unavailable of 3 requested')).toBeVisible({
    timeout: 15_000,
  });
  const bakeryList = list.locator('.run-shop').filter({ hasText: 'Bakery' });
  await bakeryList.locator('summary').click();
  await bakeryList
    .getByRole('spinbutton', {
      name: `Unavailable quantity for ${setup.pastry} requested by Outcome member`,
    })
    .fill('1');
  await bakeryList
    .getByRole('button', {
      name: `Save unavailable quantity for ${setup.pastry} requested by Outcome member`,
    })
    .click();
  await expect(
    bakeryList.getByText('1 unavailable · 0 to collect').first(),
  ).toBeVisible();
  await expect(request.getByText('1 unavailable of 1 requested')).toBeVisible({
    timeout: 15_000,
  });

  await page.getByRole('button', { name: 'Everything collected' }).click();
  const completedRun = page.getByRole('region', { name: 'Run details' });
  await expect(
    completedRun.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible();
  await expect(
    completedRun.getByText('Collected', { exact: true }),
  ).toBeVisible();
  await member.goto(`/runs/${runId}`);
  const memberCompletedRun = member.getByRole('region', {
    name: 'Run details',
  });
  await expect(
    memberCompletedRun.getByRole('heading', { name: 'Your request' }),
  ).toBeVisible();
  await expect(
    memberCompletedRun.getByText(new RegExp(`3 × ${setup.item} · specialty`)),
  ).toBeVisible();
  await expect(
    memberCompletedRun.getByText('1 unavailable · 0 collected'),
  ).toBeVisible();
  await expect(
    memberCompletedRun.getByText('2 unavailable · 1 collected'),
  ).toBeVisible();
  await expect(
    memberCompletedRun.getByText('Private runner contribution'),
  ).toHaveCount(0);
  await expect(
    memberCompletedRun.getByRole('heading', {
      name: 'Test colleague’s request',
    }),
  ).toHaveCount(0);
  await expect(
    completedRun.getByText('Private runner contribution'),
  ).toBeVisible();
  await expect(
    member.getByRole('link', { name: 'Run history', exact: true }),
  ).toHaveCount(0);
  await member.goto('/history');
  await expect(
    member.getByText(/Only office administrators can browse Run history/),
  ).toBeVisible();
});

test('an office administrator cancels another runner’s shopping run', async ({
  page,
  browser,
}) => {
  await signIn(page);
  const memberInfo = await page.evaluate(async () => {
    const identity = await (await fetch('/api/auth/session')).json();
    const headers = {
      'Content-Type': 'application/json',
      'X-CSRF-Token': identity.csrf_token,
    };
    const itemResponse = await fetch('/api/office/menus/bakery/items', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: `Cancellation pastry ${Date.now()}`,
        kind: 'other',
        price: '150',
      }),
    });
    const memberResponse = await fetch('/api/office/colleagues', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email: `run-member-${Date.now()}@example.com`,
        display_name: 'Sample runner',
      }),
    });
    if (!itemResponse.ok || !memberResponse.ok)
      throw new Error('Unable to create synthetic test data');
    const handoff = await memberResponse.json();
    return {
      email: handoff.colleague.email as string,
      temporary: handoff.temporary_password as string,
      item: (await itemResponse.json()).name as string,
    };
  });
  secondContext = await browser.newContext({ ignoreHTTPSErrors: true });
  const runner = await secondContext.newPage();
  const password = 'synthetic runner password only';
  await runner.goto('/');
  await runner.getByLabel('Email', { exact: true }).fill(memberInfo.email);
  await runner
    .getByLabel('Password', { exact: true })
    .fill(memberInfo.temporary);
  await runner.getByRole('button', { name: 'Sign in' }).click();
  await runner.getByLabel('New password').fill(password);
  await runner.getByLabel('Confirm password').fill(password);
  await runner.getByRole('button', { name: 'Save personal password' }).click();
  await expect(
    runner.getByText('Personal password saved. Please sign in.'),
  ).toBeVisible();
  await signIn(runner, memberInfo.email, password);
  await runner.goto('/runs/announce');
  await runner
    .getByRole('button', { name: 'Announce a 15-minute run' })
    .click();
  await page.reload();
  const ownRequest = page.getByRole('link', { name: 'Choose items' });
  await expect(ownRequest).toBeVisible();
  const destination = await ownRequest.getAttribute('href');
  await page.getByText('Time remaining').click({ force: true });
  await expect(page).toHaveURL(destination!);
  await page.goBack();
  await page.getByRole('button', { name: 'Cancel this run' }).click();
  await page.getByText('Time remaining').click({ force: true });
  await page.getByRole('button', { name: 'Keep run' }).click();
  await runner.getByRole('link', { name: 'Choose items', exact: true }).click();
  const request = runner.getByRole('region', { name: 'Your request' });
  await request
    .getByRole('combobox', { name: 'Item', exact: true })
    .selectOption({ label: memberInfo.item });
  await request.getByRole('button', { name: 'Add line' }).click();
  await request.getByRole('button', { name: 'Submit request' }).click();
  await expect(
    request.getByText('Submitted request', { exact: true }),
  ).toBeVisible();
  await runner.getByRole('button', { name: 'Close requests now' }).click();
  await expect(
    runner.getByRole('heading', { name: 'Shopping list' }),
  ).toBeVisible();
  const cancelledRunId = (
    await (await runner.request.get('/api/office/runs/active')).json()
  ).id as string;

  await page.reload();
  await expect(page.locator('.active-run .run-status')).toContainText(
    'Shopping',
  );
  await expect(
    page.getByRole('heading', { name: 'Shopping list' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Everything collected' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel this run' }).click();
  await page.getByLabel('Optional reason').fill('Shop closed');
  await page.getByRole('button', { name: 'Confirm cancellation' }).click();
  await expect(page.getByText('Shop closed', { exact: true })).toBeVisible();
  await runner.reload();
  await expect(
    runner.getByRole('heading', { name: 'No active run' }),
  ).toBeVisible({ timeout: 12_000 });
  await expect(
    runner.getByRole('heading', { name: 'Shopping list' }),
  ).toHaveCount(0);
  await runner.goto(`/runs/${cancelledRunId}`);
  const cancelledRun = runner.getByRole('region', { name: 'Run details' });
  await expect(
    cancelledRun.getByText('Cancelled', { exact: true }),
  ).toBeVisible({ timeout: 12_000 });
  await expect(
    cancelledRun.getByRole('heading', { name: 'Your request' }),
  ).toBeVisible();
  await expect(
    cancelledRun.getByText(new RegExp(memberInfo.item)),
  ).toBeVisible();
  await expect(
    runner.getByRole('link', { name: 'Run history', exact: true }),
  ).toHaveCount(0);
  await page.goto('/runs/announce');
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  await expect(page.locator('.active-run')).toBeVisible();
});

test('an edited deadline automatically closes a populated run for shopping', async ({
  page,
}) => {
  test.setTimeout(100_000);
  await signIn(page);
  const item = await page.evaluate(async () => {
    const identity = await (await fetch('/api/auth/session')).json();
    const response = await fetch('/api/office/menus/bakery/items', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': identity.csrf_token,
      },
      body: JSON.stringify({
        name: `Deadline pastry ${Date.now()}`,
        kind: 'other',
        price: '150',
      }),
    });
    if (!response.ok) throw new Error('Unable to create synthetic menu item');
    return (await response.json()).name as string;
  });
  await page.goto('/runs/announce');
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  await page.getByRole('link', { name: 'Choose items', exact: true }).click();
  const request = page.getByRole('region', { name: 'Your request' });
  await request
    .getByRole('combobox', { name: 'Item', exact: true })
    .selectOption({ label: item });
  await request.getByRole('button', { name: 'Add line' }).click();
  await request.getByRole('button', { name: 'Submit request' }).click();
  await expect(
    request.getByText('Submitted request', { exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Change closing time' }).click();
  await page.getByLabel('Minutes from now (1–180)').fill('1');
  await page.getByRole('button', { name: 'Save closing time' }).click();
  await expect(page.getByText('Closing time updated.')).toBeVisible();

  const list = page.getByRole('region', { name: 'Shopping list' });
  await expect(page.locator('.active-run .run-status')).toContainText(
    'Shopping',
    { timeout: 75_000 },
  );
  await expect(list).toBeVisible();
  await expect(
    list.locator('summary').filter({ hasText: `1 × ${item}` }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Close requests now' }),
  ).toHaveCount(0);
  await expect(
    request.getByRole('button', { name: 'Edit request' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Everything collected' }).click();
  await expect(page.getByText('Collected', { exact: true })).toBeVisible();
});

test('direct announcement preserves visit choices and reconciles a competing run', async ({
  page,
  browser,
}) => {
  await signIn(page);
  await page.goto('/runs/announce');
  await page.getByLabel('Custom minutes (1–180)').fill('23');
  await page.getByRole('link', { name: 'Menus', exact: true }).click();
  await page.goBack();
  await expect(page.getByLabel('Custom minutes (1–180)')).toHaveValue('23');
  secondContext = await browser.newContext({ ignoreHTTPSErrors: true });
  const second = await secondContext.newPage();
  await signIn(second);
  await second.goto('/runs/announce');
  await second
    .getByRole('button', { name: 'Announce a 15-minute run' })
    .click();
  await expect(second).toHaveURL(/\/runs\?announced=[^/]+$/);
  await page.getByRole('button', { name: 'Announce a 23-minute run' }).click();
  await expect(
    page.getByRole('link', { name: 'View the active run' }),
  ).toBeVisible();
  await expect(page.getByLabel('Custom minutes (1–180)')).toHaveValue('23');
  await page.getByRole('link', { name: 'View the active run' }).click();
  await expect(page.locator('.active-run')).toBeVisible();
  await page.reload();
  await expect(page.locator('.active-run')).toBeVisible();
});

test('the runner follows a colleague’s submitted request on the postcard while requests are open', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  await signIn(page);
  const setup = await page.evaluate(async () => {
    const identity = await (await fetch('/api/auth/session')).json();
    const headers = {
      'Content-Type': 'application/json',
      'X-CSRF-Token': identity.csrf_token,
    };
    const suffix = Date.now();
    const item = await fetch('/api/office/menus/bakery/items', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: `Live pastry ${suffix}`,
        kind: 'other',
        price: '150',
      }),
    });
    const member = await fetch('/api/office/colleagues', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email: `live-${suffix}@example.com`,
        display_name: 'Live member',
      }),
    });
    if (!item.ok || !member.ok) throw new Error('Unable to create test data');
    const handoff = await member.json();
    return {
      item: (await item.json()) as { id: string; name: string },
      email: handoff.colleague.email as string,
      temporary: handoff.temporary_password as string,
    };
  });
  await page.goto('/runs/announce');
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  const active = page.locator('.active-run');
  const list = active.getByRole('region', { name: 'Shopping list' });
  await expect(list.getByText('No requests submitted yet.')).toBeVisible();
  await expect(
    list.getByText(/Requests still open — list may change until \d{2}:\d{2}/),
  ).toBeVisible();

  secondContext = await browser.newContext({ ignoreHTTPSErrors: true });
  const member = await secondContext.newPage();
  const password = 'synthetic live password only';
  await member.goto('/');
  await member.getByLabel('Email', { exact: true }).fill(setup.email);
  await member.getByLabel('Password', { exact: true }).fill(setup.temporary);
  await member.getByRole('button', { name: 'Sign in' }).click();
  await member.getByLabel('New password').fill(password);
  await member.getByLabel('Confirm password').fill(password);
  await member.getByRole('button', { name: 'Save personal password' }).click();
  await expect(
    member.getByText('Personal password saved. Please sign in.'),
  ).toBeVisible();
  await signIn(member, setup.email, password);
  await expect(member.locator('.active-run')).toBeVisible();

  const act = (
    method: string,
    path: string,
    body?: unknown,
  ): Promise<unknown> =>
    member.evaluate(
      async ({ method, path, body }) => {
        const identity = await (await fetch('/api/auth/session')).json();
        const run = await (await fetch('/api/office/runs/active')).json();
        const response = await fetch(
          `/api/office/runs/${run.id}/request${path}`,
          {
            method,
            headers: {
              'Content-Type': 'application/json',
              'X-CSRF-Token': identity.csrf_token,
            },
            body: body ? JSON.stringify(body) : undefined,
          },
        );
        if (!response.ok) throw new Error(`Request failed: ${response.status}`);
        return response.status === 204 ? null : response.json();
      },
      { method, path, body },
    );

  const saved = (await act('POST', '', {
    lines: [{ item_id: setup.item.id, quantity: 2, note: 'Warm' }],
  })) as { id: string; revision: number; lines: { id: string }[] };
  await expect(list.getByText(`2 × ${setup.item.name}`)).toBeVisible({
    timeout: 15_000,
  });
  await list.getByText(`2 × ${setup.item.name}`).click();
  await expect(list.getByText('2 × Live member')).toBeVisible();
  await expect(list.getByText(/unavailable|to collect/)).toHaveCount(0);
  await expect(
    member.getByRole('region', { name: 'Shopping list' }),
  ).toHaveCount(0);

  const edited = (await act('PUT', `/${saved.id}`, {
    revision: saved.revision,
    lines: [{ line_id: saved.lines[0].id, quantity: 3, note: 'Warm' }],
  })) as { revision: number };
  await expect(list.getByText(`3 × ${setup.item.name}`)).toBeVisible({
    timeout: 15_000,
  });

  await act('DELETE', `/${saved.id}?revision=${edited.revision}`);
  await expect(list.getByText('No requests submitted yet.')).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    member.getByRole('region', { name: 'Shopping list' }),
  ).toHaveCount(0);
});

test('closing an empty run opens its terminal summary and the legacy shopping URL follows the run', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/runs/announce');
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  const active = page.locator('.active-run');
  await expect(active).toBeVisible();
  const runId = (
    await (await page.request.get('/api/office/runs/active')).json()
  ).id as string;

  await page.goto(`/runs/${runId}/shopping`);
  await expect(page).toHaveURL(/\/runs$/);
  await expect(active).toBeVisible();

  await active.getByRole('button', { name: 'Close requests now' }).click();
  await expect(page).toHaveURL(new RegExp(`/runs/${runId}$`));
  await expect(
    page
      .getByRole('region', { name: 'Run details' })
      .getByText('Cancelled', { exact: true }),
  ).toBeVisible();

  await page.goto(`/runs/${runId}/shopping`);
  await expect(page).toHaveURL(new RegExp(`/runs/${runId}$`));
});

// Runs a competing change after the screen has decided to act, just before its request is sent.
async function beforeSending(
  page: Page,
  url: RegExp,
  change: () => Promise<void>,
) {
  await page.route(
    url,
    async (route) => {
      await change();
      await route.continue();
    },
    { times: 1 },
  );
}

async function changeActiveRun(
  page: Page,
  method: 'POST' | 'PUT',
  action: 'close' | 'deadline',
  values = {},
) {
  const status = await page.evaluate(
    async ({ method, action, values }) => {
      const identity = await (await fetch('/api/auth/session')).json();
      const run = await (await fetch('/api/office/runs/active')).json();
      const response = await fetch(`/api/office/runs/${run.id}/${action}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': identity.csrf_token,
        },
        body: JSON.stringify({ revision: run.revision, ...values }),
      });
      return response.status;
    },
    { method, action, values },
  );
  expect(status).toBe(200);
}

test('a stale run action shows why it was rejected and keeps the run usable', async ({
  page,
}) => {
  await signIn(page);
  await announceRun(page);
  const close = page.getByRole('button', { name: 'Close requests now' });
  await expect(close).toBeVisible();
  await beforeSending(page, /\/runs\/[^/]+\/close$/, () =>
    changeActiveRun(page, 'PUT', 'deadline', { duration_minutes: 30 }),
  );
  const rejection = page.waitForResponse(/\/runs\/[^/]+\/close$/);
  await close.click();
  expect(await (await rejection).json()).toEqual({
    detail: 'This run changed. Review the latest state and try again.',
    code: 'run_changed',
  });
  await expect(page.getByRole('alert')).toHaveText(
    'This run changed. Review the latest state and try again.',
  );
  await expect(page.locator('.run-deadline')).toContainText(/29:\d\d|30:00/);
  await expect(close).toBeEnabled();
});

test('an announcement that loses the race leads to the active run', async ({
  page,
  browser,
}) => {
  await signIn(page);
  await page.goto('/runs/announce');
  secondContext = await browser.newContext({ ignoreHTTPSErrors: true });
  const second = await secondContext.newPage();
  await signIn(second);
  await second.goto('/runs/announce');
  await beforeSending(page, /\/api\/office\/runs$/, async () => {
    await second
      .getByRole('button', { name: 'Announce a 15-minute run' })
      .click();
    await expect(second).toHaveURL(/\/runs\?announced=[^/]+$/);
  });
  const rejection = page.waitForResponse(/\/api\/office\/runs$/);
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  expect((await (await rejection).json()).code).toBe('run_already_active');
  await expect(page.getByRole('alert')).toHaveText(
    'A colleague already announced the active run. The latest run is shown below.',
  );
  await page.getByRole('link', { name: 'View the active run' }).click();
  await expect(page.locator('.active-run')).toBeVisible();
});

test('a request being edited locks when requests close first', async ({
  page,
}) => {
  await signIn(page);
  const pastry = `Closing pastry ${Date.now()}`;
  await page.evaluate(async (name) => {
    const identity = await (await fetch('/api/auth/session')).json();
    const response = await fetch('/api/office/menus/bakery/items', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': identity.csrf_token,
      },
      body: JSON.stringify({ name, kind: 'other', price: '150' }),
    });
    if (!response.ok) throw new Error('Unable to create synthetic menu item');
  }, pastry);
  await announceRun(page);
  await page.getByRole('link', { name: 'Choose items', exact: true }).click();
  const request = page.getByRole('region', { name: 'Your request' });
  await request
    .getByRole('combobox', { name: 'Item', exact: true })
    .selectOption({ label: pastry });
  await request.getByRole('button', { name: 'Add line' }).click();
  await request.getByRole('button', { name: 'Submit request' }).click();
  await request.getByRole('link', { name: 'Edit request' }).click();
  await request.getByLabel('Note for line 1').fill('Too late');
  await beforeSending(page, /\/request\/[^/]+$/, () =>
    changeActiveRun(page, 'POST', 'close'),
  );
  const rejection = page.waitForResponse(/\/request\/[^/]+$/);
  await request.getByRole('button', { name: 'Save changes' }).click();
  expect(await (await rejection).json()).toEqual({
    detail: 'Requests are closed for this run.',
    code: 'requests_closed',
  });
  await expect(request.getByRole('alert')).toHaveText(
    'Requests are closed for this run.',
  );
  await expect(
    request.getByRole('button', { name: 'Save changes' }),
  ).toHaveCount(0);
  await expect(
    request.getByRole('region', { name: 'Latest saved request' }),
  ).toContainText(`1 × ${pastry}`);
  await expect(request.getByText('Too late')).toBeVisible();
});
