import { type Page } from '@playwright/test';

// The card grid pages its items, so leftovers from earlier specs can push a test's own
// items off the first page. Specs that use the grid start from an empty menu.
export async function retireMenuItems(page: Page) {
  await page.evaluate(async () => {
    const identity = await (await fetch('/api/auth/session')).json();
    const headers = {
      'Content-Type': 'application/json',
      'X-CSRF-Token': identity.csrf_token,
    };
    const menus = await (await fetch('/api/office/menus')).json();
    await fetch('/api/office/menus/favourites', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ids: [] }),
    });
    for (const shop of menus)
      for (const row of shop.items) {
        if (row.retired) continue;
        const { id, position, favourite_position, ...values } = row;
        void position;
        void favourite_position;
        await fetch(`/api/office/menus/${shop.id}/items/${id}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ ...values, retired: true }),
        });
      }
  });
}
