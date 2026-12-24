import { expect, test, type Page } from '@playwright/test';
import { announceRun } from './announce-run';
import { retireMenuItems } from './retire-menu-items';

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill('colleague@example.com');
  await page
    .getByLabel('Password', { exact: true })
    .fill('synthetic password only');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Office runs', exact: true }),
  ).toBeVisible();
}

test('a menu editor reorders the menu and an open grid follows without losing the selection', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const editorContext = await browser.newContext();
  const requesterContext = await browser.newContext();
  const editor = await editorContext.newPage();
  const requester = await requesterContext.newPage();
  await signIn(editor);
  await signIn(requester);
  await retireMenuItems(editor);
  const ids = await editor.evaluate(async () => {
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
    const created: string[] = [];
    for (const name of ['Live test A', 'Live test B']) {
      const row = await (
        await fetch('/api/office/menus/bakery/items', {
          method: 'POST',
          headers,
          body: JSON.stringify({ name, kind: 'other', price: '100' }),
        })
      ).json();
      created.push(row.id);
    }
    return created;
  });
  await announceRun(requester);
  await requester
    .getByRole('link', { name: 'Choose items', exact: true })
    .click();
  await requester.getByRole('button', { name: 'Bakery', exact: true }).click();
  const add = requester.getByRole('button', {
    name: 'Add Live test A',
    exact: true,
  });
  await add.click();
  await expect(requester.getByText('Sent', { exact: true })).toBeVisible();
  await expect(requester.getByRole('article').first()).toHaveAttribute(
    'aria-label',
    'Live test A',
  );

  await editor.evaluate(
    async (order) => {
      const identity = await (await fetch('/api/auth/session')).json();
      await fetch('/api/office/menus/favourites', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': identity.csrf_token,
        },
        body: JSON.stringify({ ids: order }),
      });
    },
    [ids[1]],
  );
  // No reload: the open grid moves the favourite to the front.
  await expect(requester.getByRole('article').first()).toHaveAttribute(
    'aria-label',
    'Live test B',
  );
  await add.click();
  await expect(
    requester.getByLabel('Live test A quantity', { exact: true }),
  ).toHaveText('2');
  await expect(
    requester.getByLabel('Live test B quantity', { exact: true }),
  ).toHaveText('0');
  await expect(
    requester.getByText('Estimated total: 200.00 RSD'),
  ).toBeVisible();
  await expect(requester.getByText('Sent', { exact: true })).toBeVisible();
  const quantities = await requester.evaluate(async () => {
    const active = await (await fetch('/api/office/runs/active')).json();
    const saved = await (
      await fetch(`/api/office/runs/${active.id}/request`)
    ).json();
    return saved.lines.map(
      (line: { name: string; quantity: number }) =>
        `${line.name}:${line.quantity}`,
    );
  });
  expect(quantities).toEqual(['Live test A:2']);
  await editorContext.close();
  await requesterContext.close();
});
