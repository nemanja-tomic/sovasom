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
  await expect(
    page.getByText('Your run is on. The request window has started.', {
      exact: true,
    }),
  ).toBeVisible();

  secondContext = await browser.newContext({ ignoreHTTPSErrors: true });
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
  const runId = await page.evaluate(async () => {
    const response = await fetch('/api/office/runs/active');
    return ((await response.json()) as { id: string }).id;
  });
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
  const unavailableInput = list.getByRole('spinbutton', {
    name: `Unavailable quantity for ${coffee} requested by Test colleague`,
  });
  await unavailableInput.fill('1');
  await list
    .getByRole('button', {
      name: `Save unavailable quantity for ${coffee} requested by Test colleague`,
    })
    .click();
  await expect(
    list.getByText('1 unavailable · 1 to collect').first(),
  ).toBeVisible();
  await expect(
    active
      .getByRole('region', { name: 'Your request' })
      .getByText('1 unavailable of 2 requested'),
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

  await list.getByRole('button', { name: 'Everything collected' }).click();
  const completedRun = page
    .getByRole('region', { name: 'Run history' })
    .locator(`.terminal-run:has(a[href="?run=${runId}"])`);
  await expect(
    completedRun.getByText('Collected', { exact: true }),
  ).toBeVisible();
  const link = await completedRun
    .getByRole('link', { name: 'Link to this run' })
    .getAttribute('href');
  expect(link).toBeTruthy();
  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  await expect(
    active.getByText('Accepting requests', { exact: false }),
  ).toBeVisible();
  await page.goto(link!);
  const linkedRun = page
    .getByRole('region', { name: 'Run history' })
    .locator(`.terminal-run:has(a[href="?run=${runId}"])`);
  await expect(linkedRun.getByText('Collected', { exact: true })).toBeVisible();
  await linkedRun.getByText('Test colleague’s request').click();
  await expect(
    linkedRun.getByRole('region', { name: 'Run outcome' }),
  ).toContainText('1 collected · 1 unavailable');
  await expect(
    linkedRun.getByText(new RegExp(`2 × ${coffee}.*180.00 RSD each`)),
  ).toBeVisible();
  await expect(
    linkedRun.getByText('1 collected · 1 unavailable').last(),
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
  await page.reload();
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
  const cancelledRun = history.locator(
    `.terminal-run:has(a[href="?run=${pageOneRunId}"])`,
  );
  await cancelledRun.getByRole('button', { name: 'Show details' }).click();
  await expect(
    cancelledRun.getByText('No requests were submitted.'),
  ).toBeVisible();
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

  await page.getByRole('button', { name: 'Announce a 15-minute run' }).click();
  const title = await page.locator('#active-run-title').innerText();
  const runId = await page.evaluate(async () => {
    const response = await fetch('/api/office/runs/active');
    return ((await response.json()) as { id: string }).id;
  });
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

  await list.getByRole('button', { name: 'Everything collected' }).click();
  const completedRun = page
    .getByRole('region', { name: 'Run history' })
    .locator(`.terminal-run:has(a[href="?run=${runId}"])`);
  await expect(
    completedRun.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible({ timeout: 12_000 });
  await expect(
    completedRun.getByText('Collected', { exact: true }),
  ).toBeVisible({
    timeout: 12_000,
  });
  await member.reload();
  const history = member.getByRole('region', { name: 'Run history' });
  const memberCompletedRun = history.locator(
    `.terminal-run:has(a[href="?run=${runId}"])`,
  );
  await expect(
    memberCompletedRun.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible();
  await memberCompletedRun
    .getByRole('button', { name: 'Show details' })
    .click();
  await expect(
    memberCompletedRun.getByRole('region', { name: 'Run outcome' }),
  ).toContainText('1 collected · 2 unavailable');
  await expect(
    memberCompletedRun.getByRole('region', { name: 'Run outcome' }),
  ).toContainText('0 collected · 1 unavailable');
  await memberCompletedRun.getByText('Outcome member’s request').click();
  await expect(
    memberCompletedRun.getByText(new RegExp(`3 × ${setup.item} · specialty`)),
  ).toBeVisible();
  await expect(
    memberCompletedRun.getByText('0 collected · 1 unavailable').last(),
  ).toBeVisible();
  await expect(
    memberCompletedRun.getByText('1 collected · 2 unavailable').last(),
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
  await runner.reload();
  const history = runner.getByRole('region', { name: 'Run history' });
  const cancelledRun = history
    .locator('.terminal-run')
    .filter({ hasText: 'Shop closed' });
  await expect(
    cancelledRun.getByText('Cancelled', { exact: true }),
  ).toBeVisible({
    timeout: 12_000,
  });
  await cancelledRun.getByRole('button', { name: 'Show details' }).click();
  await cancelledRun.getByText('Sample runner’s request').click();
  await expect(
    cancelledRun
      .locator('details[open]')
      .getByText(new RegExp(memberInfo.item)),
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
