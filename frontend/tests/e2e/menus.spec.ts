import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('maintained menus persist for members with independent coffee prices and denied writes', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  const suffix = randomUUID().slice(0, 8);
  const name = `Coffee ${suffix}`;
  const bread = `Bread ${suffix}`;
  await page.goto('/menus');
  await page.getByLabel('Email', { exact: true }).fill('colleague@example.com');
  await page
    .getByLabel('Password', { exact: true })
    .fill('synthetic password only');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/menus$/);
  await expect(
    page.getByRole('link', { name: 'Menus', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Add item to Coffee shop' }).click();
  await page.getByLabel('Item name').fill(name);
  await page.getByLabel('Item kind').selectOption('coffee');
  await page.getByLabel('Blend price (RSD)').fill('190');
  await page.getByLabel('Specialty price (RSD)').fill('240');
  await page.getByRole('link', { name: 'Office runs', exact: true }).click();
  await expect(page).toHaveURL(/\/runs$/);
  await expect(page.getByLabel('Item name')).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/menus$/);
  await expect(page.getByLabel('Item name')).toHaveValue(name);
  await expect(page.getByLabel('Specialty price (RSD)')).toHaveValue('240');
  await page.goForward();
  await expect(
    page.getByRole('heading', { name: 'Office runs', exact: true }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Menus', exact: true }).click();
  await page.getByRole('button', { name: 'Save item', exact: true }).click();
  let card = page.getByRole('region', { name, exact: true });
  await expect(card.getByText('240.00 RSD')).toBeVisible();
  await card.getByRole('radio', { name: 'Blend', exact: true }).click();
  await expect(card.getByText('190.00 RSD')).toBeVisible();
  await page.getByRole('button', { name: 'Add item to Coffee shop' }).click();
  await page.getByLabel('Item name').fill(`Juice ${suffix}`);
  await page.getByLabel('Price (RSD)', { exact: true }).fill('180');
  await page.getByRole('button', { name: 'Save item', exact: true }).click();
  await expect(
    page
      .getByRole('region', { name: `Juice ${suffix}`, exact: true })
      .getByRole('radio'),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Add item to Bakery' }).click();
  await page.getByLabel('Item name').fill(bread);
  await page.getByLabel('Price (RSD)', { exact: true }).fill('120');
  await page.getByRole('button', { name: 'Save item', exact: true }).click();
  await expect(
    page.getByRole('region', { name: bread, exact: true }).getByRole('radio'),
  ).toHaveCount(0);
  await card.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
  await page.getByLabel('Specialty price (RSD)').fill('260');
  await page.getByRole('button', { name: 'Save item', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Menu item saved');
  await card
    .getByRole('button', { name: `Move ${name} down`, exact: true })
    .click();
  await expect(page.getByRole('status')).toHaveText('Menu order saved.');
  await page.reload();
  await expect(card).toBeVisible();
  await expect(
    card.locator('xpath=preceding-sibling::*[1]'),
  ).toHaveAccessibleName(`Juice ${suffix}`);
  await page
    .getByRole('button', { name: `Add ${bread} to favourites` })
    .click();
  await expect(page.getByRole('status')).toHaveText('Office favourites saved.');
  await page.getByRole('link', { name: 'Colleagues', exact: true }).click();
  await page
    .getByLabel('Display name', { exact: true })
    .fill(`Menu browser ${suffix}`);
  const email = `menu-${suffix}@example.com`;
  await page.getByLabel('Login email', { exact: true }).fill(email);
  await page
    .getByRole('button', { name: 'Add colleague', exact: true })
    .click();
  const temporary = await page.locator('.credential').innerText();
  await page.getByRole('button', { name: 'I’ve saved it privately' }).click();
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const member = await context.newPage();
  await member.goto(new URL('/menus', page.url()).href);
  await member.getByLabel('Email', { exact: true }).fill(email);
  await member.getByLabel('Password', { exact: true }).fill(temporary);
  await member.getByRole('button', { name: 'Sign in', exact: true }).click();
  await member
    .getByLabel('New password', { exact: true })
    .fill('synthetic menu member password');
  await member
    .getByLabel('Confirm password', { exact: true })
    .fill('synthetic menu member password');
  await member.getByRole('button', { name: 'Save personal password' }).click();
  await member.getByLabel('Email', { exact: true }).fill(email);
  await member
    .getByLabel('Password', { exact: true })
    .fill('synthetic menu member password');
  await member.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    member.getByRole('region', { name, exact: true }).getByText('260.00 RSD'),
  ).toBeVisible();
  await expect(member.getByRole('button', { name: /^Edit / })).toHaveCount(0);
  const favourites = member.getByRole('region', { name: 'Office favourites' });
  await expect(favourites.getByText(bread)).toBeVisible();
  await expect(favourites.getByRole('button')).toHaveCount(0);
  await expect(
    member.getByRole('button', { name: /to favourites$/ }),
  ).toHaveCount(0);
  expect(
    await member.evaluate(async () => {
      const identity = await (await fetch('/api/auth/session')).json();
      return (
        await fetch('/api/office/menus/coffee/items', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': identity.csrf_token,
          },
          body: JSON.stringify({ name: 'Denied', kind: 'other', price: '100' }),
        })
      ).status;
    }),
  ).toBe(403);
  await page.getByRole('link', { name: 'Menus', exact: true }).click();
  card = page.getByRole('region', { name, exact: true });
  await card.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
  await page.getByLabel('Available', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Save item', exact: true }).click();
  await expect(card.getByText('Currently unavailable')).toBeVisible();
  await expect(
    member
      .getByRole('region', { name, exact: true })
      .getByRole('radio', { name: 'Specialty' }),
  ).toBeDisabled({ timeout: 12000 });
  await card.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
  await page.getByLabel('Retired', { exact: true }).check();
  await page.getByRole('button', { name: 'Save item', exact: true }).click();
  await expect(card.getByText('Retired', { exact: true })).toBeVisible();
  await expect(member.getByRole('region', { name, exact: true })).toHaveCount(
    0,
    { timeout: 12000 },
  );
  await expect(
    member
      .getByRole('region', { name: bread, exact: true })
      .getByText('120.00 RSD'),
  ).toBeVisible();
  expect(
    await member.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole('link', { name: 'Colleagues', exact: true }).click();
  const maintainer = page.getByLabel(
    `Menu maintainer for Menu browser ${suffix}`,
    {
      exact: true,
    },
  );
  await maintainer.click();
  await expect(maintainer).toBeChecked();
  await member
    .getByRole('button', { name: `Add Juice ${suffix} to favourites` })
    .click({ timeout: 12000 });
  await expect(favourites.getByText(`Juice ${suffix}`)).toBeVisible();
  await member
    .getByRole('button', { name: `Move Juice ${suffix} up in favourites` })
    .click();
  await expect(favourites.getByRole('listitem').first()).toContainText(
    `Juice ${suffix}`,
  );
  await page.getByRole('link', { name: 'Menus', exact: true }).click();
  const saved = page.getByRole('region', { name: 'Office favourites' });
  await expect(saved.getByRole('listitem').first()).toContainText(
    `Juice ${suffix}`,
  );
  await page.getByRole('link', { name: 'Colleagues', exact: true }).click();
  await member
    .getByRole('button', { name: `Edit ${bread}`, exact: true })
    .click({ timeout: 12000 });
  await member.getByLabel('Item name').fill(`Unfinished ${bread}`);
  await maintainer.click();
  await expect(maintainer).not.toBeChecked();
  await expect(
    member.getByText(/Your menu-maintainer permission changed/),
  ).toBeVisible({ timeout: 12000 });
  await expect(member.getByLabel('Item name')).toHaveValue(
    `Unfinished ${bread}`,
  );
  await expect(member.getByLabel('Item name')).toBeDisabled();
  await expect(favourites.getByRole('button')).toHaveCount(0);
  expect(
    await member.evaluate(async () => {
      const identity = await (await fetch('/api/auth/session')).json();
      return (
        await fetch('/api/office/menus/favourites', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': identity.csrf_token,
          },
          body: JSON.stringify({ ids: [] }),
        })
      ).status;
    }),
  ).toBe(403);
  await expect(
    member.getByRole('button', { name: 'Save item', exact: true }),
  ).toHaveCount(0);
  await member.getByRole('button', { name: 'Cancel', exact: true }).click();
  await maintainer.click();
  await expect(maintainer).toBeChecked();
  await member
    .getByRole('button', { name: `Edit ${bread}`, exact: true })
    .click({ timeout: 12000 });
  await expect(member.getByLabel('Item name')).toHaveValue(bread);
  await member.getByLabel('Item name').fill('Draft cleared by sign-out');
  await member.getByRole('button', { name: 'Sign out', exact: true }).click();
  await member.getByLabel('Email', { exact: true }).fill(email);
  await member
    .getByLabel('Password', { exact: true })
    .fill('synthetic menu member password');
  await member.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(member).toHaveURL(/\/menus$/);
  await expect(member.getByLabel('Item name')).toHaveCount(0);
  await member
    .getByRole('button', { name: `Edit ${bread}`, exact: true })
    .click();
  await expect(member.getByLabel('Item name')).toHaveValue(bread);
  await member.getByRole('button', { name: 'Cancel', exact: true }).click();
  await context.close();
  await page.getByRole('link', { name: 'Menus', exact: true }).click();
  for (const item of [bread, `Juice ${suffix}`]) {
    await saved
      .getByRole('button', { name: `Remove ${item} from favourites` })
      .click();
    await expect(saved.getByText(item)).toHaveCount(0);
  }
});
