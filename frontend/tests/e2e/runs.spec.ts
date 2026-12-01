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
        body: JSON.stringify({ reason: 'E2E test cleanup' }),
      });
    });
  } finally {
    await secondContext?.close();
    secondContext = undefined;
  }
});

async function signIn(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill('colleague@example.com');
  await page
    .getByLabel('Password', { exact: true })
    .fill('synthetic password only');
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
