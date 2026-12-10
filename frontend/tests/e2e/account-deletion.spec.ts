import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { announceRun } from './announce-run';

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('account deletion ends sessions and anonymizes shared history', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const suffix = randomUUID();
  const email = `deletion-${suffix}@example.com`;
  const password = 'personal synthetic browser password';
  const item = `Deletion test pastry ${suffix}`;
  const note = 'Synthetic private note';
  await page.goto('/colleagues');
  await signIn(page, 'colleague@example.com', 'synthetic password only');
  const colleagues = page.getByRole('region', {
    name: 'Colleagues and permissions',
  });
  await colleagues
    .getByLabel('Display name', { exact: true })
    .fill('Deletion test colleague');
  await colleagues.getByLabel('Login email', { exact: true }).fill(email);
  await colleagues
    .getByRole('button', { name: 'Add colleague', exact: true })
    .click();
  const temporary = await page.locator('.credential').innerText();
  await page.getByRole('button', { name: 'I’ve saved it privately' }).click();

  const member = await browser.newPage({ ignoreHTTPSErrors: true });
  const secondDevice = await browser.newPage({ ignoreHTTPSErrors: true });
  const origin = new URL(page.url()).origin;
  let activeId: string | undefined;
  try {
    await member.goto(origin);
    await signIn(member, email, temporary);
    await member.getByLabel('New password', { exact: true }).fill(password);
    await member.getByLabel('Confirm password', { exact: true }).fill(password);
    await member
      .getByRole('button', { name: 'Save personal password' })
      .click();
    await signIn(member, email, password);
    await secondDevice.goto(origin);
    await signIn(secondDevice, email, password);
    await expect(
      secondDevice.getByRole('heading', { name: 'Office runs', exact: true }),
    ).toBeVisible();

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

    const activePath = `${origin}/api/office/runs/active`;
    const active = page.locator('.active-run');
    await page.getByRole('link', { name: 'Office runs', exact: true }).click();
    await announceRun(page);
    await expect(active).toBeVisible();
    const sharedRun = await (await page.request.get(activePath)).json();
    activeId = sharedRun.id;
    await member.reload();
    const request = member.getByRole('region', { name: 'Your request' });
    await request.getByRole('link', { name: 'Choose items' }).click();
    await request
      .getByRole('combobox', { name: 'Item', exact: true })
      .selectOption({ label: item });
    await request.getByLabel('Note', { exact: true }).fill(note);
    await request.getByRole('button', { name: 'Add line' }).click();
    await request.getByRole('button', { name: 'Submit request' }).click();
    await expect(
      request.getByText('Submitted request', { exact: true }),
    ).toBeVisible();
    await active.getByRole('button', { name: 'Close requests now' }).click();
    await page
      .getByRole('region', { name: 'Shopping list' })
      .getByRole('button', { name: 'Everything collected' })
      .click();
    const details = page.getByRole('region', { name: 'Run details' });
    await expect(details.getByText('Collected', { exact: true })).toBeVisible();
    const sharedPath = `${origin}/api/office/runs/${sharedRun.id}`;
    const before = await (await page.request.get(sharedPath)).json();
    expect(before.requests[0]).toMatchObject({
      name: 'Deletion test colleague',
      lines: [{ name: item, quantity: 1, note }],
    });

    await page.getByRole('link', { name: 'Run history', exact: true }).click();
    const history = page.getByRole('region', { name: 'Run history' });
    const sharedRunLink = history.locator(`a[href="/runs/${sharedRun.id}"]`);
    await sharedRunLink.click();
    await expect(
      details.getByRole('heading', {
        name: 'Deletion test colleague’s request',
      }),
    ).toBeVisible();
    await expect(details.getByText(note, { exact: true })).toBeVisible();

    await member.reload();
    await announceRun(member);
    await expect(member.locator('.active-run')).toBeVisible();
    const runnerRun = await (await page.request.get(activePath)).json();
    activeId = runnerRun.id;
    await page.getByRole('link', { name: 'Colleagues', exact: true }).click();
    const card = colleagues
      .locator('.colleague-details')
      .filter({ hasText: email });
    await card
      .getByRole('button', {
        name: 'Delete account for Deletion test colleague',
      })
      .click();
    await expect(card.getByText(/Proceed only after confirming/)).toBeVisible();
    await card
      .getByRole('button', { name: 'Permanently delete account' })
      .click();
    await expect(page.getByText('Account permanently deleted.')).toBeVisible();
    await expect(card).toHaveCount(0);
    await page.getByRole('link', { name: 'Run history', exact: true }).click();
    await sharedRunLink.click();
    await expect(
      details.getByRole('heading', { name: 'Deleted colleague’s request' }),
    ).toBeVisible();
    await expect(details.getByText(note, { exact: true })).toHaveCount(0);

    for (const device of [member, secondDevice]) {
      expect((await device.request.get(activePath)).status()).toBe(401);
      await device.reload();
      await expect(
        device.getByRole('button', { name: 'Sign in', exact: true }),
      ).toBeVisible();
    }
    await page.getByRole('link', { name: 'Run history', exact: true }).click();
    await history.locator(`a[href="/runs/${runnerRun.id}"]`).click();
    await expect(
      details.getByText('Runner: Deleted colleague', { exact: true }),
    ).toBeVisible();
    expect(
      await (
        await page.request.get(`${origin}/api/office/runs/${runnerRun.id}`)
      ).json(),
    ).toMatchObject({
      run: {
        status: 'cancelled',
        runner_id: null,
        runner_name: 'Deleted colleague',
      },
    });
    const after = await (await page.request.get(sharedPath)).json();
    expect(after.requests).toEqual([
      {
        ...before.requests[0],
        name: 'Deleted colleague',
        lines: [{ ...before.requests[0].lines[0], note: '' }],
      },
    ]);
  } finally {
    if (activeId) {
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
      }, activeId);
    }
    await secondDevice.close();
    await member.close();
  }
});
