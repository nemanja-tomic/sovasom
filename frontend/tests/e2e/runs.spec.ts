import { expect, test, type BrowserContext } from '@playwright/test';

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
  await expect(active.getByText(/\d{2}:\d{2}/)).toBeVisible();
  await expect(page.getByRole('status')).toContainText(
    'request window has started',
  );

  secondContext = await browser.newContext({ ignoreHTTPSErrors: true });
  const second = await secondContext.newPage();
  await signIn(second);
  await expect(second.getByRole('heading', { name: title })).toBeVisible({
    timeout: 10000,
  });
  expect(
    await second.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

  await page.getByRole('button', { name: 'Cancel this run' }).click();
  await expect(page.getByText('Cancel this run?')).toBeVisible();
  await page.getByLabel('Optional reason').fill('Plans changed');
  await page.getByRole('button', { name: 'Confirm cancellation' }).click();
  await expect(
    page.getByRole('heading', { name: 'No active run' }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'No active run' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  await expect(page.locator('.active-run')).toBeVisible();
});

test('custom run duration rejects out-of-range and fractional minutes', async ({
  page,
}) => {
  await signIn(page);
  const custom = page.getByLabel('Custom minutes (1–180)');
  await custom.fill('2.5');
  await expect(page.getByRole('alert')).toContainText(
    'whole number from 1 to 180',
  );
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
  test.skip(
    test.info().project.name !== 'chromium',
    'Exercise the one-minute worker expiry once in Chromium.',
  );
  await signIn(page);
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
    id: string;
    status: string;
  }[];
  expect(
    history.some(
      (run) => run.id === activeRun.id && run.status === 'cancelled',
    ),
  ).toBe(true);
  await page.goto(officeUrl);
  await expect(
    page.getByRole('heading', { name: 'No active run' }),
  ).toBeVisible();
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

  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  const active = page.locator('.active-run');
  for (const minutes of ['40', '5']) {
    await active.getByRole('button', { name: 'Change closing time' }).click();
    await active.getByLabel('Minutes from now (1–180)').fill(minutes);
    await active.getByRole('button', { name: 'Save closing time' }).click();
    await expect(page.getByText('Closing time updated.')).toBeVisible();
    await expect(active.locator('.run-deadline')).toContainText(
      minutes === '40' ? /39:\d\d|40:00/ : /4:\d\d|5:00/,
    );
  }

  const request = active.getByRole('region', { name: 'Your request' });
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
  const list = active.getByRole('region', { name: 'Shopping list' });
  await expect(
    list.getByRole('heading', { name: 'Coffee shop' }),
  ).toBeVisible();
  await expect(list.getByRole('heading', { name: 'Bakery' })).toBeVisible();
  await list.getByText(`2 × ${coffee} · specialty`).click();
  await expect(list.getByText('2 × Test colleague')).toBeVisible();
  await expect(list.getByText(`1 × ${bakery}`)).toBeVisible();
  await expect(
    active.getByRole('button', { name: 'Change closing time' }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

  await list.getByRole('button', { name: 'Everything collected' }).click();
  await expect(page.getByText('Collected', { exact: true })).toBeVisible();
  const completed = page.getByRole('link', { name: 'Link to this run' });
  const link = await completed.getAttribute('href');
  expect(link).toBeTruthy();
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  await expect(
    active.getByText('Accepting requests', { exact: false }),
  ).toBeVisible();
  await page.goto(link!);
  await expect(page.getByText('Collected', { exact: true })).toBeVisible();
  await page.getByText('Test colleague’s request').click();
  await expect(
    page.getByText(new RegExp(`2 × ${coffee}.*180.00 RSD each`)),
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
  await runner
    .getByRole('button', { name: 'Announce a 15-minute run' })
    .click();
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
  await runner.bringToFront();
  await expect(runner.getByText('Cancelled', { exact: true })).toBeVisible({
    timeout: 12_000,
  });
  await runner.getByText('Sample runner’s request').click();
  await expect(
    runner.locator('details[open]').getByText(new RegExp(memberInfo.item)),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  await expect(page.locator('.active-run')).toBeVisible();
});

test('an edited deadline automatically closes a populated run for shopping', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'chromium',
    'Exercise the one-minute deadline once in Chromium.',
  );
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
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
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
  await expect(list).toBeVisible({ timeout: 75_000 });
  await expect(list.getByText(`1 × ${item}`, { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Close requests now' }),
  ).toHaveCount(0);
  await expect(
    request.getByRole('button', { name: 'Edit request' }),
  ).toHaveCount(0);
  await list.getByRole('button', { name: 'Everything collected' }).click();
  await expect(page.getByText('Collected', { exact: true })).toBeVisible();
});
