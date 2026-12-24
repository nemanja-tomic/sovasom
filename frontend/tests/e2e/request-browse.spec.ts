import { expect, test } from '@playwright/test';
import { announceRun } from './announce-run';

test('browse favourites first, load the rest, and reduce a saved item that became unavailable', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill('colleague@example.com');
  await page
    .getByLabel('Password', { exact: true })
    .fill('synthetic password only');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Office runs', exact: true }),
  ).toBeVisible();
  const names = await page.evaluate(async () => {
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
        if (!row.retired && row.name.startsWith('Browse test')) {
          const { id, position, favourite_position, ...values } = row;
          void position;
          void favourite_position;
          await fetch(`/api/office/menus/${shop.id}/items/${id}`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ ...values, retired: true }),
          });
        }
      }
    const ids: string[] = [];
    for (let number = 1; number <= 7; number++) {
      const created = await (
        await fetch('/api/office/menus/bakery/items', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: `Browse test ${number}`,
            kind: 'other',
            price: '100',
          }),
        })
      ).json();
      ids.push(created.id);
    }
    // Items 7 and 1 are not curated; 2-6 plus one more fill the six slots.
    await fetch('/api/office/menus/favourites', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ids: [ids[5], ids[4], ids[3], ids[2], ids[1], ids[6]],
      }),
    });
    return ids;
  });
  expect(names).toHaveLength(7);
  await page.reload();
  await announceRun(page);
  await page.getByRole('link', { name: 'Choose items', exact: true }).click();
  const cards = page.getByRole('article');
  await expect(cards).toHaveCount(6);
  await expect(cards.first()).toHaveAttribute('aria-label', 'Browse test 6');
  await expect(
    page.getByRole('article', { name: 'Browse test 1' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Bakery', exact: true }).click();
  await page.getByLabel('Add Browse test 1', { exact: true }).click();
  await page.getByLabel('Add Browse test 1', { exact: true }).click();
  await page.getByRole('button', { name: 'Coffee shop', exact: true }).click();
  await expect(page.getByText('2 × Browse test 1')).toBeVisible();
  await expect(page.getByText('Estimated total: 200.00 RSD')).toBeVisible();
  await expect(page.getByText('Sent', { exact: true })).toBeVisible();
  await page.evaluate(async (id) => {
    const identity = await (await fetch('/api/auth/session')).json();
    const menus = await (await fetch('/api/office/menus')).json();
    const row = menus[1].items.find((item: { id: string }) => item.id === id);
    const { id: _id, position, favourite_position, ...values } = row;
    void _id;
    void position;
    void favourite_position;
    await fetch(`/api/office/menus/bakery/items/${id}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': identity.csrf_token,
      },
      body: JSON.stringify({ ...values, available: false }),
    });
  }, names[0]);
  await page.reload();
  await expect(page.getByText('2 × Browse test 1')).toBeVisible();
  await expect(
    page.getByLabel('Add Browse test 1', { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Remove Browse test 1', exact: true })
    .click();
  await expect(page.getByText('1 × Browse test 1')).toBeVisible();
  await page
    .getByRole('button', { name: 'Remove Browse test 1', exact: true })
    .click();
  await expect(
    page.getByText('Request withdrawn', { exact: true }),
  ).toBeVisible();
});
