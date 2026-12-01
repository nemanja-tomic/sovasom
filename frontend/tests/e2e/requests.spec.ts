import { expect, test } from '@playwright/test';

for (const actor of ['runner', 'member']) {
  test(`${actor} edits, withdraws and re-submits a request after menu changes`, async ({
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
          body: JSON.stringify({ revision: active.revision }),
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
    await panel.getByLabel('Quantity', { exact: true }).fill('2');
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
    await expect(panel.getByText('Estimated total: 510.00 RSD')).toBeVisible();
    await administratorPage.evaluate(async (id) => {
      const identity = await (await fetch('/api/auth/session')).json();
      const retired = await fetch(`/api/office/menus/coffee/items/${id}`, {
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
      const menus = await (await fetch('/api/office/menus')).json();
      const bakery = menus.find((shop: { id: string }) => shop.id === 'bakery');
      const pastry = bakery.items.find(
        (item: { name: string; retired: boolean }) =>
          item.name === 'Request test pastry' && !item.retired,
      );
      const repriced = await fetch(
        `/api/office/menus/bakery/items/${pastry.id}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': identity.csrf_token,
          },
          body: JSON.stringify({
            name: pastry.name,
            kind: 'other',
            price: '200',
          }),
        },
      );
      if (!retired.ok || !repriced.ok)
        throw new Error('Could not change test menus.');
    }, itemId);
    await page.reload();
    await expect(
      panel.getByText('2 × Request test coffee · specialty · 180.00 RSD'),
    ).toBeVisible();
    await expect(panel.getByText('No sugar', { exact: true })).toBeVisible();
    await expect(panel.getByText('Estimated total: 510.00 RSD')).toBeVisible();
    await expect(panel.getByText('Unavailable', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Edit request' }).click();
    const quantity = panel.getByLabel('Quantity for line 1', { exact: true });
    const save = panel.getByRole('button', { name: 'Save changes' });
    await quantity.fill('3');
    await expect(save).toBeDisabled();
    await quantity.fill('1');
    await panel.getByLabel('Note for line 1', { exact: true }).fill('No milk');
    const items = panel.getByRole('combobox', { name: 'Item', exact: true });
    await expect(
      items.getByRole('option', {
        name: /request test coffee|renamed retired coffee/i,
      }),
    ).toHaveCount(0);
    await items.selectOption({ label: 'Request test pastry' });
    await panel.getByRole('button', { name: 'Add line', exact: true }).click();
    await expect(panel.getByText('Estimated total: 530.00 RSD')).toBeVisible();
    await save.click();
    await expect(
      panel.getByRole('button', { name: 'Edit request' }),
    ).toBeVisible();
    await page.reload();
    await expect(panel.getByText('No milk', { exact: true })).toBeVisible();
    await expect(
      panel.getByText('1 × Request test pastry · 150.00 RSD'),
    ).toBeVisible();
    await expect(
      panel.getByText('1 × Request test pastry · 200.00 RSD'),
    ).toBeVisible();
    await panel.getByRole('button', { name: 'Withdraw request' }).click();
    await panel.getByRole('button', { name: 'Confirm withdrawal' }).click();
    await expect(
      panel.getByText('Your request draft', { exact: true }),
    ).toBeVisible();
    await page.reload();
    await items.selectOption({ label: 'Request test pastry' });
    await expect(
      panel.getByRole('button', { name: 'Submit request' }),
    ).toBeDisabled();
    await panel.getByRole('button', { name: 'Add line', exact: true }).click();
    await panel.getByRole('button', { name: 'Submit request' }).click();
    await expect(
      panel.getByRole('button', { name: 'Edit request' }),
    ).toBeVisible();
    await page.reload();
    await expect(panel.getByText('Estimated total: 200.00 RSD')).toBeVisible();
    await administratorPage
      .getByRole('button', { name: 'Cancel this run', exact: true })
      .click();
    await administratorPage
      .getByRole('button', { name: 'Confirm cancellation', exact: true })
      .click();
    await administratorPage.close();
  });
}
