import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('profile and reset revoke other devices and preserve identity', async ({
  page,
  browser,
}) => {
  const email = `recovery-${randomUUID()}@example.com`;
  const corrected = `corrected-${randomUUID()}@example.com`;
  async function login(
    target: typeof page,
    address: string,
    password: string,
    destination = '/',
  ) {
    await target.goto(destination);
    await target.getByLabel('Email', { exact: true }).fill(address);
    await target.getByLabel('Password', { exact: true }).fill(password);
    await target.getByRole('button', { name: 'Sign in', exact: true }).click();
  }
  await login(page, 'colleague@example.com', 'synthetic password only');
  await page.getByRole('link', { name: 'Colleagues', exact: true }).click();
  await page
    .getByLabel('Display name', { exact: true })
    .fill('Recovery colleague');
  await page.getByLabel('Login email', { exact: true }).fill(email);
  await page
    .getByRole('button', { name: 'Add colleague', exact: true })
    .click();
  const temporary = await page.locator('.credential').innerText();
  await page.getByRole('button', { name: 'I’ve saved it privately' }).click();
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    baseURL: new URL(page.url()).origin,
  });
  const member = await context.newPage();
  await login(member, email, temporary);
  await member
    .getByLabel('New password', { exact: true })
    .fill('personal synthetic password');
  await member
    .getByLabel('Confirm password', { exact: true })
    .fill('personal synthetic password');
  await member.getByRole('button', { name: 'Save personal password' }).click();
  await expect(
    member.getByText('Personal password saved. Please sign in.'),
  ).toBeVisible();
  await login(member, email, 'personal synthetic password', '/account');
  await expect(
    member.getByRole('heading', { name: 'Account', exact: true }),
  ).toBeVisible();
  await expect(member).toHaveURL(/\/account$/);
  await member.getByLabel('Your display name').fill('Unfinished name');
  await member
    .getByLabel('Current password')
    .fill('synthetic private credential');
  await member.getByRole('link', { name: 'Menus', exact: true }).click();
  await member.goBack();
  await expect(member).toHaveURL(/\/account$/);
  await member.goForward();
  await expect(member).toHaveURL(/\/menus$/);
  await member.getByRole('link', { name: 'Account', exact: true }).click();
  await expect(member.getByLabel('Your display name')).toHaveValue(
    'Unfinished name',
  );
  await expect(member.getByLabel('Current password')).toHaveValue('');
  await member
    .getByRole('button', { name: 'Discard display name changes' })
    .click();
  await expect(member.getByLabel('Your display name')).toHaveValue(
    'Recovery colleague',
  );
  await member.getByLabel('Your display name').fill('Name before sign-out');
  await member.getByRole('button', { name: 'Sign out', exact: true }).click();
  await login(member, email, 'personal synthetic password', '/account');
  await expect(member.getByLabel('Your display name')).toHaveValue(
    'Recovery colleague',
  );
  await member.getByLabel('Your display name').fill('Updated colleague');
  await member.getByRole('button', { name: 'Save display name' }).click();
  await expect(member.getByRole('status')).toHaveText('Display name saved.');
  await expect(member).toHaveURL(/\/account$/);
  await member.reload();
  await expect(member.getByLabel('Your display name')).toHaveValue(
    'Updated colleague',
  );
  const before = await (await member.request.get('/api/auth/session')).json();
  const second = await browser.newContext({
    ignoreHTTPSErrors: true,
    baseURL: new URL(page.url()).origin,
  });
  const other = await second.newPage();
  await login(other, email, 'personal synthetic password');
  await other.getByRole('link', { name: 'Account', exact: true }).click();
  await expect(
    other.getByRole('heading', { name: 'Your profile' }),
  ).toBeVisible();
  await member
    .getByLabel('Current password')
    .fill('personal synthetic password');
  await member
    .getByLabel('New password', { exact: true })
    .fill('changed synthetic password');
  await member
    .getByLabel('Confirm new password')
    .fill('changed synthetic password');
  await member.getByRole('button', { name: 'Change password' }).click();
  await expect(
    member.getByText('Password changed. Please sign in.'),
  ).toBeVisible();
  expect((await other.request.get('/api/auth/session')).status()).toBe(401);
  await other.reload();
  await expect(
    other.getByRole('button', { name: 'Sign in', exact: true }),
  ).toBeVisible();
  await login(member, email, 'changed synthetic password');
  await page.getByRole('link', { name: 'Colleagues', exact: true }).click();
  await page.reload();
  const card = page
    .locator('.colleague-details')
    .filter({ has: page.getByText(email, { exact: true }) });
  await card.getByLabel('Login email for Updated colleague').fill(corrected);
  await card
    .getByRole('button', { name: 'Reset credentials for Updated colleague' })
    .click();
  const reset = await page.locator('.credential').innerText();
  expect((await member.request.get('/api/office/home')).status()).toBe(401);
  await member.reload();
  await login(member, corrected, reset);
  await expect(
    member.getByRole('heading', { name: 'Choose your password' }),
  ).toBeVisible();
  const after = await (await member.request.get('/api/auth/session')).json();
  expect(after.account.id).toBe(before.account.id);
  await context.close();
  await second.close();
});
