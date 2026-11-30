import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('administrator hands off a credential and colleague sets a personal password', async ({
  page,
  browser,
}) => {
  const email = `colleague-${randomUUID()}@example.com`;
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill('colleague@example.com');
  await page
    .getByLabel('Password', { exact: true })
    .fill('synthetic password only');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page
    .getByLabel('Display name', { exact: true })
    .fill('Browser colleague');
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
  await colleague.goto(page.url());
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
  await colleague.reload();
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
  await colleague.reload();
  await expect(
    colleague.getByRole('heading', { name: 'Colleagues and permissions' }),
  ).toHaveCount(0);
  expect(
    await colleague.evaluate(
      async () =>
        (await (await fetch('/api/auth/session')).json()).account
          .is_menu_maintainer,
    ),
  ).toBe(true);
  await context.close();
});
