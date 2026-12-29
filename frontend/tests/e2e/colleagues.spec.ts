import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from './legacy-run';
import { announceRun } from './announce-run';

test('administrator hands off a credential and manages office membership across devices', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const email = `colleague-${randomUUID()}@example.com`;
  await page.goto('/colleagues');
  await page.getByLabel('Email', { exact: true }).fill('colleague@example.com');
  await page
    .getByLabel('Password', { exact: true })
    .fill('synthetic password only');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page
    .getByLabel('Display name', { exact: true })
    .fill('Browser colleague');
  await page.getByRole('link', { name: 'Menus', exact: true }).click();
  await page.getByRole('link', { name: 'Colleagues', exact: true }).click();
  await expect(page.getByLabel('Display name', { exact: true })).toHaveValue(
    'Browser colleague',
  );
  await page.getByLabel('Login email', { exact: true }).fill(email);
  await page
    .getByRole('button', { name: 'Add colleague', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Private credential handoff' }),
  ).toBeVisible();
  const temporary = await page.locator('.credential').innerText();
  await page.getByRole('button', { name: 'I’ve saved it privately' }).click();
  await expect(page.locator('.credential')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.credential')).toHaveCount(0);
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const colleague = await context.newPage();
  await colleague.goto(new URL('/runs', page.url()).href);
  await colleague.getByLabel('Email', { exact: true }).fill(email);
  await colleague.getByLabel('Password', { exact: true }).fill(temporary);
  await colleague.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    colleague.getByRole('heading', { name: 'Choose your password' }),
  ).toBeVisible();
  expect(
    (
      await colleague.request.get(new URL('/api/office/home', page.url()).href)
    ).status(),
  ).toBe(403);
  await colleague.reload();
  await colleague
    .getByLabel('New password', { exact: true })
    .fill('personal synthetic browser password');
  await colleague
    .getByLabel('Confirm password', { exact: true })
    .fill('personal synthetic browser password');
  await colleague
    .getByRole('button', { name: 'Save personal password' })
    .click();
  await expect(
    colleague.getByText('Personal password saved. Please sign in.'),
  ).toBeVisible();
  await colleague.getByLabel('Email', { exact: true }).fill(email);
  await colleague
    .getByLabel('Password', { exact: true })
    .fill('personal synthetic browser password');
  await colleague.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    colleague.getByRole('heading', { name: 'Office runs', exact: true }),
  ).toBeVisible();
  await expect(
    colleague.getByRole('heading', { name: 'Colleagues and permissions' }),
  ).toHaveCount(0);
  expect(
    (
      await colleague.request.get(
        new URL('/api/office/colleagues', page.url()).href,
      )
    ).status(),
  ).toBe(403);
  await colleague.reload();
  await expect(
    colleague.getByRole('heading', { name: 'Office runs', exact: true }),
  ).toBeVisible();
  await expect(
    colleague.getByText('colleague@example.com', { exact: true }),
  ).toHaveCount(0);
  await colleague.goto(new URL('/colleagues', page.url()).href);
  await expect(
    colleague.getByText(/administrator access is required/),
  ).toBeVisible();
  await colleague.getByRole('link', { name: 'Back to Office runs' }).click();
  const permissions = page
    .locator('.colleague-details')
    .filter({ has: page.getByText(email, { exact: true }) });
  await permissions
    .getByLabel('Menu maintainer for Browser colleague', { exact: true })
    .click();
  await expect(
    permissions.getByLabel('Menu maintainer for Browser colleague', {
      exact: true,
    }),
  ).toBeChecked();
  await colleague.reload();
  expect(
    await colleague.evaluate(
      async () =>
        (await (await fetch('/api/auth/session')).json()).account
          .is_menu_maintainer,
    ),
  ).toBe(true);
  await permissions
    .getByLabel('Office administrator for Browser colleague', { exact: true })
    .click();
  await expect(
    permissions.getByLabel('Office administrator for Browser colleague', {
      exact: true,
    }),
  ).toBeChecked();
  await colleague.goto(new URL('/colleagues', page.url()).href);
  await expect(
    colleague.getByRole('heading', { name: 'Colleagues and permissions' }),
  ).toBeVisible();
  await permissions
    .getByLabel('Office administrator for Browser colleague', { exact: true })
    .click();
  await expect(
    permissions.getByLabel('Office administrator for Browser colleague', {
      exact: true,
    }),
  ).not.toBeChecked();
  await expect(
    colleague.getByText(/administrator access is required/),
  ).toBeVisible({ timeout: 12000 });
  await expect(
    colleague.getByRole('heading', { name: 'Colleagues and permissions' }),
  ).toHaveCount(0);
  await colleague.getByRole('link', { name: 'Back to Office runs' }).click();
  expect(
    await colleague.evaluate(
      async () =>
        (await (await fetch('/api/auth/session')).json()).account
          .is_menu_maintainer,
    ),
  ).toBe(true);
  const otherContext = await browser.newContext({ ignoreHTTPSErrors: true });
  let ownedRunId: string | undefined;
  const activePath = new URL('/api/office/runs/active', page.url()).href;
  async function trackActiveRun() {
    const active = await page.request.get(activePath);
    const run = (await active.json()) as { id: string };
    ownedRunId = run.id;
    return run.id;
  }
  try {
    const otherDevice = await otherContext.newPage();
    async function signInMember(device: typeof colleague) {
      await device.getByLabel('Email', { exact: true }).fill(email);
      await device
        .getByLabel('Password', { exact: true })
        .fill('personal synthetic browser password');
      await device
        .getByRole('button', { name: 'Sign in', exact: true })
        .click();
      await expect(
        device.getByRole('heading', { name: 'Office runs', exact: true }),
      ).toBeVisible();
    }
    await otherDevice.goto(new URL('/runs', page.url()).href);
    await signInMember(otherDevice);
    await permissions
      .getByRole('button', {
        name: 'Remove office access for Browser colleague',
      })
      .click();
    await permissions.getByRole('button', { name: 'Confirm removal' }).click();
    await expect(permissions.getByText('Office access ended')).toBeVisible();
    await colleague.bringToFront();
    await expect(
      colleague.getByText('Your session ended. Please sign in again.'),
    ).toBeVisible({ timeout: 12_000 });
    await otherDevice.reload();
    await expect(
      otherDevice.getByRole('button', { name: 'Sign in', exact: true }),
    ).toBeVisible();
    await permissions
      .getByRole('button', {
        name: 'Restore office access for Browser colleague',
      })
      .click();
    await permissions
      .getByRole('button', { name: 'Confirm restoration' })
      .click();
    await expect(
      permissions.getByLabel('Menu maintainer for Browser colleague'),
    ).not.toBeChecked();
    await signInMember(colleague);
    await otherDevice.reload();
    await expect(
      otherDevice.getByRole('button', { name: 'Sign in', exact: true }),
    ).toBeVisible();

    const item = `Membership pastry ${randomUUID()}`;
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
    }, item);
    await page.getByRole('link', { name: 'Office runs', exact: true }).click();
    await announceRun(page);
    const active = page.locator('.active-run');
    await expect(active).toBeVisible();
    await trackActiveRun();
    const request = colleague.getByRole('region', { name: 'Your request' });
    async function submitRequest() {
      await request.getByRole('link', { name: 'Choose items' }).click();
      await request
        .getByRole('combobox', { name: 'Item', exact: true })
        .selectOption({ label: item });
      await request.getByRole('button', { name: 'Add line' }).click();
      await request.getByRole('button', { name: 'Submit request' }).click();
      await expect(
        request.getByText('Submitted request', { exact: true }),
      ).toBeVisible();
    }
    async function removeAndRestore() {
      await page.getByRole('link', { name: 'Colleagues', exact: true }).click();
      await permissions
        .getByRole('button', {
          name: 'Remove office access for Browser colleague',
        })
        .click();
      await permissions
        .getByRole('button', { name: 'Confirm removal' })
        .click();
      await expect(permissions.getByText('Office access ended')).toBeVisible();
      await colleague.reload();
      await expect(
        colleague.getByRole('button', { name: 'Sign in', exact: true }),
      ).toBeVisible();
      await permissions
        .getByRole('button', {
          name: 'Restore office access for Browser colleague',
        })
        .click();
      await permissions
        .getByRole('button', { name: 'Confirm restoration' })
        .click();
      await expect(
        permissions.getByRole('button', {
          name: 'Remove office access for Browser colleague',
        }),
      ).toBeVisible();
      await signInMember(colleague);
      await page
        .getByRole('link', { name: 'Office runs', exact: true })
        .click();
    }
    await colleague.reload();
    await submitRequest();
    await removeAndRestore();
    await expect(
      request.getByRole('link', { name: 'Choose items' }),
    ).toBeVisible();
    await expect(
      request.getByText('Submitted request', { exact: true }),
    ).toHaveCount(0);
    await submitRequest();
    await active.getByRole('button', { name: 'Close requests now' }).click();
    const shopping = page.getByRole('region', { name: 'Shopping list' });
    await expect(
      shopping.locator('summary').filter({ hasText: `1 × ${item}` }),
    ).toBeVisible();
    await removeAndRestore();
    await page.reload();
    await expect(
      shopping.locator('summary').filter({ hasText: `1 × ${item}` }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Everything collected' }).click();
    await expect(
      page
        .getByRole('region', { name: 'Run details' })
        .getByText('Collected', { exact: true }),
    ).toBeVisible();

    await colleague.reload();
    await announceRun(colleague);
    await expect(colleague.locator('.active-run')).toBeVisible();
    const runnerRunId = await trackActiveRun();
    await colleague.getByRole('link', { name: 'Account', exact: true }).click();
    await colleague.getByRole('button', { name: 'Leave office' }).click();
    await expect(
      colleague.getByText(/active run you are running will be cancelled/),
    ).toBeVisible();
    await colleague.getByRole('button', { name: 'Back' }).click();
    await expect(
      colleague.getByRole('heading', { name: 'Account', exact: true }),
    ).toBeVisible();
    await colleague.getByRole('button', { name: 'Leave office' }).click();
    await colleague.getByRole('button', { name: 'Confirm leaving' }).click();
    await expect(colleague.getByText('You left the office.')).toBeVisible();
    await page.getByRole('link', { name: 'Colleagues', exact: true }).click();
    await page.reload();
    await expect(permissions.getByText('Office access ended')).toBeVisible();
    await page.getByRole('link', { name: 'Run history', exact: true }).click();
    await page
      .getByRole('region', { name: 'Run history' })
      .locator(`a[href="/runs/${runnerRunId}"]`)
      .click();
    await expect(
      page
        .getByRole('region', { name: 'Run details' })
        .getByText("The runner's office membership ended.", { exact: false }),
    ).toBeVisible();
  } finally {
    if (ownedRunId) {
      await page.evaluate(async (id) => {
        const run = await (await fetch('/api/office/runs/active')).json();
        if (run?.id !== id) return;
        const identity = await (await fetch('/api/auth/session')).json();
        await fetch(`/api/office/runs/${id}/cancel`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': identity.csrf_token,
          },
          body: JSON.stringify({ revision: run.revision }),
        });
      }, ownedRunId);
    }
    await otherContext.close();
    await context.close();
  }
});

test('administrator reads why a colleague’s email was rejected and corrects it', async ({
  page,
}) => {
  await page.goto('/colleagues');
  await page.getByLabel('Email', { exact: true }).fill('colleague@example.com');
  await page
    .getByLabel('Password', { exact: true })
    .fill('synthetic password only');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const email = page.getByLabel('Login email', { exact: true });
  const add = page.getByRole('button', { name: 'Add colleague', exact: true });
  await page.getByLabel('Display name', { exact: true }).fill('Ana');
  // The browser's email field accepts an address without a top-level domain.
  await email.fill('ana@office');
  await add.click();
  await expect(page.getByRole('alert')).toHaveText('Enter a valid email.');
  await expect(email).toHaveValue('ana@office');
  await email.fill(`ana-${randomUUID()}@example.com`);
  await add.click();
  await expect(
    page.getByRole('heading', { name: 'Private credential handoff' }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
