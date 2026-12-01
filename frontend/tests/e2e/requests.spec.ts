import { expect, test } from '@playwright/test';

for (const actor of ['runner', 'member']) {
  test(`${actor} submits both shops and preserved summary survives reload and menu edits`, async ({
    page,
  }) => {
    await page.goto('/');
    await page
      .getByLabel('Email', { exact: true })
      .fill('colleague@example.com');
    await page
      .getByLabel('Password', { exact: true })
      .fill('synthetic password only');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Office runs', exact: true }),
    ).toBeVisible();
    const itemId = await page.evaluate(async () => {
      const identity = await (await fetch('/api/auth/session')).json();
      const headers = {
        'Content-Type': 'application/json',
        'X-CSRF-Token': identity.csrf_token,
      };
      const active = await (await fetch('/api/office/runs/active')).json();
      if (active)
        await fetch(`/api/office/runs/${active.id}/cancel`, {
          method: 'POST',
          headers,
          body: '{}',
        });
      const menus = await (await fetch('/api/office/menus')).json();
      for (const shop of menus)
        for (const row of shop.items) {
          if (!row.retired && row.name.startsWith('Request test')) {
            const { id, position, ...values } = row;
            void position;
            await fetch(`/api/office/menus/${shop.id}/items/${id}`, {
              method: 'POST',
              headers,
              body: JSON.stringify({ ...values, retired: true }),
            });
          }
        }
      const item = await (
        await fetch('/api/office/menus/coffee/items', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: 'Request test coffee',
            kind: 'coffee',
            blend_price: '120',
            specialty_price: '180',
          }),
        })
      ).json();
      await fetch('/api/office/menus/bakery/items', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Request test pastry',
          kind: 'other',
          price: '150',
        }),
      });
      return item.id as string;
    });
    await page.reload();
    await page
      .getByRole('button', { name: 'Announce a 15-minute run' })
      .click();
    const administratorPage = await page
      .context()
      .browser()!
      .newPage({ ignoreHTTPSErrors: true });
    await administratorPage.goto(new URL('/', page.url()).href);
    await administratorPage
      .getByLabel('Email', { exact: true })
      .fill('colleague@example.com');
    await administratorPage
      .getByLabel('Password', { exact: true })
      .fill('synthetic password only');
    await administratorPage
      .getByRole('button', { name: 'Sign in', exact: true })
      .click();
    await expect(
      administratorPage.getByRole('heading', {
        name: 'Office runs',
        exact: true,
      }),
    ).toBeVisible();
    if (actor === 'member') {
      const handoff = await page.evaluate(async () => {
        const identity = await (await fetch('/api/auth/session')).json();
        return (
          await fetch('/api/office/colleagues', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-CSRF-Token': identity.csrf_token,
            },
            body: JSON.stringify({
              email: `request-${Date.now()}@example.com`,
              display_name: 'Request member',
            }),
          })
        ).json();
      });
      await page.getByRole('button', { name: 'Sign out', exact: true }).click();
      await page
        .getByLabel('Email', { exact: true })
        .fill(handoff.colleague.email);
      await page
        .getByLabel('Password', { exact: true })
        .fill(handoff.temporary_password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page
        .getByLabel('New password', { exact: true })
        .fill('synthetic member password');
      await page
        .getByLabel('Confirm password', { exact: true })
        .fill('synthetic member password');
      await page
        .getByRole('button', { name: 'Save personal password', exact: true })
        .click();
      await page
        .getByLabel('Email', { exact: true })
        .fill(handoff.colleague.email);
      await page
        .getByLabel('Password', { exact: true })
        .fill('synthetic member password');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    }
    const panel = page.getByRole('region', {
      name: 'Your request',
      exact: true,
    });
    await panel
      .getByRole('combobox', { name: 'Item', exact: true })
      .selectOption({ label: 'Request test coffee' });
    await panel.getByLabel('Note', { exact: true }).fill('No sugar');
    await panel.getByRole('button', { name: 'Add line', exact: true }).click();
    await panel
      .getByRole('combobox', { name: 'Item', exact: true })
      .selectOption({ label: 'Request test pastry' });
    await panel.getByRole('button', { name: 'Add line', exact: true }).click();
    await panel
      .getByRole('button', { name: 'Submit request', exact: true })
      .click();
    await expect(
      panel.getByText('Submitted request', { exact: true }),
    ).toBeVisible();
    await expect(panel.getByText('Estimated total: 330.00 RSD')).toBeVisible();
    await administratorPage.evaluate(async (id) => {
      const identity = await (await fetch('/api/auth/session')).json();
      await fetch(`/api/office/menus/coffee/items/${id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': identity.csrf_token,
        },
        body: JSON.stringify({
          name: 'Renamed retired coffee',
          kind: 'other',
          price: '999',
          retired: true,
        }),
      });
    }, itemId);
    await page.reload();
    await expect(
      panel.getByText('1 × Request test coffee · specialty · 180.00 RSD'),
    ).toBeVisible();
    await expect(panel.getByText('No sugar', { exact: true })).toBeVisible();
    await expect(panel.getByText('Estimated total: 330.00 RSD')).toBeVisible();
    await administratorPage
      .getByRole('button', { name: 'Cancel this run', exact: true })
      .click();
    await administratorPage
      .getByRole('button', { name: 'Confirm cancellation', exact: true })
      .click();
    await administratorPage.close();
  });
}
