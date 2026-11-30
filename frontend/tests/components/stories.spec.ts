import { expect, test } from '@playwright/test';

test('every component story renders without a runtime failure', async ({
  page,
  request,
}) => {
  const response = await request.get('/index.json');
  const index: { entries: Record<string, { type: string; id: string }> } =
    await response.json();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  for (const entry of Object.values(index.entries).filter(
    (entry) => entry.type === 'story',
  )) {
    await page.goto(`/iframe.html?id=${entry.id}&viewMode=story`);
    await expect(page.locator('#storybook-root')).not.toBeEmpty();
    await expect(page.locator('.sb-errordisplay')).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('sign-in stories show rejection and pending feedback', async ({
  page,
}) => {
  for (const state of ['rejected', 'pending']) {
    await page.goto(`/iframe.html?id=office-signin--${state}&viewMode=story`);
    await page
      .getByLabel('Email', { exact: true })
      .fill('colleague@example.com');
    await page
      .getByLabel('Password', { exact: true })
      .fill('synthetic password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    if (state === 'rejected')
      await expect(page.getByRole('alert')).toHaveText(
        'Email or password is incorrect.',
      );
    else
      await expect(
        page.getByRole('button', { name: 'Signing in…' }),
      ).toBeDisabled();
  }
});

test('sign-out stories show pending and error feedback', async ({ page }) => {
  for (const state of ['sign-out-pending', 'sign-out-error']) {
    await page.goto(`/iframe.html?id=office-home--${state}&viewMode=story`);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    if (state === 'sign-out-error')
      await expect(page.getByRole('alert')).toContainText('Could not sign out');
    else
      await expect(
        page.getByRole('button', { name: 'Signing out…' }),
      ).toBeDisabled();
  }
});

test('the app renders its authentication, access and connection states', async ({
  page,
}) => {
  for (const [story, heading] of [
    ['signed-out', 'A little office happiness.'],
    ['loading', 'Opening the office…'],
    ['home', 'Office runs'],
    ['access-lost', 'Office access unavailable'],
    ['connection-error', 'Couldn’t reach the office'],
  ]) {
    await page.goto(`/iframe.html?id=office-app--${story}&viewMode=story`);
    await expect(
      page.getByRole('heading', { name: heading, exact: true }),
    ).toBeVisible();
  }
});

for (const story of [
  'office-signin--default',
  'office-home--empty',
  'office-home--long-identity',
  'office-screenmessage--access-lost',
]) {
  test(`@visual ${story}`, async ({ page }) => {
    await page.goto(`/iframe.html?id=${story}&viewMode=story`);
    await expect(page.locator('#storybook-root')).not.toBeEmpty();
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot(`${story}.png`, {
      fullPage: true,
      animations: 'disabled',
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

for (const story of ['default', 'duplicate-email', 'pending']) {
  test(`colleague handoff ${story}`, async ({ page }) => {
    await page.goto(
      `/iframe.html?id=office-colleagues--${story}&viewMode=story`,
    );
    await page
      .getByLabel('Display name', { exact: true })
      .fill('New colleague');
    await page.getByLabel('Login email').fill('new@example.com');
    await page.getByRole('button', { name: 'Add colleague' }).click();
    if (story === 'default') {
      await expect(page.getByText('synthetic-handoff-password')).toBeVisible();
      await page
        .getByRole('button', { name: 'I’ve saved it privately' })
        .click();
      await expect(page.getByText('synthetic-handoff-password')).toHaveCount(0);
    } else if (story === 'duplicate-email')
      await expect(page.getByRole('alert')).toContainText('already in use');
    else
      await expect(
        page.getByRole('button', { name: 'Saving…' }),
      ).toBeDisabled();
  });
}
for (const story of ['pending', 'expired']) {
  test(`password setup ${story}`, async ({ page }) => {
    await page.goto(
      `/iframe.html?id=office-password-setup--${story}&viewMode=story`,
    );
    await page
      .getByLabel('New password', { exact: true })
      .fill('personal synthetic password');
    await page
      .getByLabel('Confirm password', { exact: true })
      .fill('personal synthetic password');
    await page.getByRole('button', { name: 'Save personal password' }).click();
    if (story === 'expired')
      await expect(page.getByRole('alert')).toContainText('administrator');
    else
      await expect(
        page.getByRole('button', { name: 'Saving…' }),
      ).toBeDisabled();
  });
}
for (const story of [
  'office-colleagues--default',
  'office-password-setup--default',
]) {
  test(`@visual ${story}`, async ({ page }) => {
    await page.goto(`/iframe.html?id=${story}&viewMode=story`);
    await expect(page.locator('#storybook-root')).not.toBeEmpty();
    if (story.includes('colleagues'))
      await expect(
        page.getByText('existing@example.com', { exact: true }),
      ).toBeVisible();
    await expect(page).toHaveScreenshot(`${story}.png`, {
      fullPage: true,
      animations: 'disabled',
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test('@visual private credential handoff', async ({ page }) => {
  await page.goto('/iframe.html?id=office-colleagues--default&viewMode=story');
  await page.getByLabel('Display name', { exact: true }).fill('New colleague');
  await page.getByLabel('Login email').fill('new@example.com');
  await page.getByRole('button', { name: 'Add colleague' }).click();
  await expect(page.getByText('synthetic-handoff-password')).toBeVisible();
  // Fixed timezone keeps the expiry display stable across developers and CI.
  await expect(page).toHaveScreenshot('office-colleagues-handoff.png', {
    fullPage: true,
    animations: 'disabled',
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test('profile saves a name and reports rejected credentials', async ({
  page,
}) => {
  await page.goto('/iframe.html?id=office-profile--rejected&viewMode=story');
  await page.getByLabel('Your display name').fill('Changed colleague');
  await page.getByRole('button', { name: 'Save display name' }).click();
  await expect(page.getByRole('status')).toHaveText('Display name saved.');
  await page
    .getByLabel('Current password')
    .fill('incorrect synthetic password');
  await page
    .getByLabel('New password', { exact: true })
    .fill('new synthetic password');
  await page.getByLabel('Confirm new password').fill('new synthetic password');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Current password is incorrect.',
  );
});
test('administrator credential correction shows a private handoff', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-colleagues--credential-reset&viewMode=story',
  );
  await page
    .getByLabel('Login email for Existing colleague')
    .fill('corrected@example.com');
  await page
    .getByRole('button', { name: 'Reset credentials for Existing colleague' })
    .click();
  await expect(page.getByText('synthetic-reset-password')).toBeVisible();
  await page.getByRole('button', { name: 'I’ve saved it privately' }).click();
  await expect(page.getByText('synthetic-reset-password')).toHaveCount(0);
});
for (const story of [
  'office-profile--default',
  'office-colleagues--credential-reset',
]) {
  test(`@visual ${story}`, async ({ page }) => {
    await page.goto(`/iframe.html?id=${story}&viewMode=story`);
    await expect(
      page.getByRole('heading', {
        name: story.includes('profile')
          ? 'Your profile'
          : 'Colleagues and permissions',
      }),
    ).toBeVisible();
    if (story.includes('colleagues'))
      await expect(
        page.getByText('existing@example.com', { exact: true }),
      ).toBeVisible();
    await expect(page).toHaveScreenshot(`${story}.png`, {
      fullPage: true,
      animations: 'disabled',
    });
  });
}
