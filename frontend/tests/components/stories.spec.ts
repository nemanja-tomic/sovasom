import { expect, test } from '@playwright/test';

test('every component story renders without a runtime failure', async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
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

test('run panel stories demonstrate validation, active conflicts and pending feedback', async ({
  page,
}) => {
  const states = [
    ['duration-validation', 'Enter a whole number from 1 to 180.'],
    ['announcement-error', 'Could not announce the run.'],
    ['announcement-conflict', 'Another run is active.'],
  ];
  for (const [story, message] of states) {
    await page.goto(
      `/iframe.html?id=office-runs-panel--${story}&viewMode=story`,
    );
    if (story === 'announcement-conflict') {
      await page
        .getByRole('button', { name: 'Announce a 15-minute run' })
        .click();
    }
    await expect(page.getByText(message, { exact: false })).toBeVisible();
  }
  await page.goto(
    '/iframe.html?id=office-runs-panel--announcement-pending&viewMode=story',
  );
  await expect(
    page.getByRole('button', { name: 'Announcing…' }),
  ).toBeDisabled();
  await page.goto(
    '/iframe.html?id=office-runs-panel--cancellation-confirmation&viewMode=story',
  );
  await expect(page.getByText('Cancel this run?')).toBeVisible();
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
  'office-home--menus-screen',
  'office-home--missing-screen',
  'office-home--account-screen',
  'office-home--account-loading',
  'office-home--account-failure',
  'office-home--account-unsupported-notifications',
  'office-home--colleagues-screen',
  'office-home--colleagues-access-lost',
  'office-run-details--collected',
  'office-run-details--administrator',
  'office-run-details--cancelled',
  'office-run-details--no-request',
  'office-run-details--missing',
  'office-run-details--history',
  'office-run-details--restricted',
  'office-run-details--empty-history',
  'office-runner-list--unavailable-draft',
  'office-screenmessage--access-lost',
]) {
  test(`@visual ${story}`, async ({ page }) => {
    await page.goto(`/iframe.html?id=${story}&viewMode=story`);
    await expect(page.locator('#storybook-root')).not.toBeEmpty();
    if (['office-home--empty', 'office-home--long-identity'].includes(story))
      await expect(
        page.getByRole('heading', { name: 'No active run' }),
      ).toBeVisible();
    if (story === 'office-runner-list--unavailable-draft')
      await expect(
        page.getByRole('button', {
          name: 'Discard unavailable quantity changes',
        }),
      ).toBeVisible();
    if (story.startsWith('office-run-details--')) {
      await expect(page.getByText('Loading run details…')).toHaveCount(0);
      await expect(page.getByText('Loading run history…')).toHaveCount(0);
    }
    if (story.startsWith('office-home--account-') && !story.endsWith('loading'))
      await expect(
        page.getByText('Loading notification settings…'),
      ).toHaveCount(0);
    if (story === 'office-home--colleagues-screen')
      await expect(
        page.getByText('Office colleague', { exact: true }),
      ).toBeVisible();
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

for (const story of [
  'empty',
  'active',
  'shopping',
  'cancellation-confirmation',
]) {
  test(`@visual runs panel ${story}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-01T08:35:00Z'));
    await page.goto(
      `/iframe.html?id=office-runs-panel--${story}&viewMode=story`,
    );
    await expect(page.locator('#storybook-root')).not.toBeEmpty();
    if (story === 'empty')
      await expect(
        page.getByRole('heading', { name: 'No active run' }),
      ).toBeVisible();
    if (story === 'active' || story === 'shopping')
      await expect(
        page.getByRole('heading', { name: 'The Caffeinated Crumb Expedition' }),
      ).toBeVisible();
    if (story === 'active' || story === 'cancellation-confirmation')
      await expect(page.getByText('10:00', { exact: true })).toBeVisible();
    if (story === 'cancellation-confirmation') {
      await expect(page.getByText('Cancel this run?')).toBeVisible();
    }
    await expect(page).toHaveScreenshot(`office-runs-panel--${story}.png`, {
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

test('membership management restores ordinary access and confirms removal', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-colleagues--membership-management&viewMode=story',
  );
  await expect(page.getByText('Office access ended')).toBeVisible();
  await expect(
    page.getByLabel('Office administrator for Existing colleague'),
  ).toHaveCount(0);
  await page
    .getByRole('button', {
      name: 'Restore office access for Existing colleague',
    })
    .click();
  await expect(
    page.getByText(/Withdrawn requests stay withdrawn/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Confirm restoration' }).click();
  await expect(page.getByRole('status')).toHaveText('Office access restored.');
  await expect(
    page.getByLabel('Office administrator for Existing colleague'),
  ).not.toBeChecked();
  await page
    .getByRole('button', {
      name: 'Remove office access for Existing colleague',
    })
    .click();
  await expect(
    page.getByText(/active run they are running will be cancelled/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Confirm removal' }).click();
  await expect(page.getByText('Office access ended')).toBeVisible();
});

test('@visual office membership departure confirmation', async ({ page }) => {
  await page.goto(
    '/iframe.html?id=office-colleagueaction--leave&viewMode=story',
  );
  await page.getByRole('button', { name: 'Leave office' }).click();
  await expect(
    page.getByText(/active run you are running will be cancelled/),
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot('office-membership-departure.png', {
    fullPage: true,
    animations: 'disabled',
  });
});

test('profile keeps a pending departure from being submitted twice', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-profile--departure-pending&viewMode=story',
  );
  const profile = page.getByRole('region', { name: 'Your profile' });
  await profile.getByRole('button', { name: 'Leave office' }).click();
  const confirm = profile.getByRole('button', { name: 'Confirm leaving' });
  await confirm.click();
  await expect(confirm).toBeDisabled();
});

for (const denied of [false, true]) {
  test(`account deletion ${denied ? 'keeps the account on denial' : 'requires confirmation and removes the account'}`, async ({
    page,
  }) => {
    await page.goto(
      `/iframe.html?id=office-colleagues--account-deletion${denied ? '-denied' : ''}&viewMode=story`,
    );
    const start = page.getByRole('button', {
      name: 'Delete account for Existing colleague',
    });
    const confirm = page.getByRole('button', {
      name: 'Permanently delete account',
    });
    await expect(confirm).toHaveCount(0);
    await start.click();
    await expect(page.getByText(/Proceed only after confirming/)).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(confirm).toHaveCount(0);
    await start.click();
    await confirm.click();
    if (denied) {
      await expect(page.getByRole('alert')).toHaveText(
        'Keep at least one office administrator.',
      );
      await expect(page.getByText('existing@example.com')).toBeVisible();
    } else {
      await expect(
        page.getByText('Account permanently deleted.'),
      ).toBeVisible();
      await expect(page.getByText('existing@example.com')).toHaveCount(0);
    }
  });
}

test('@visual account deletion confirmation', async ({ page }) => {
  await page.goto(
    '/iframe.html?id=office-colleagueaction--delete-account&viewMode=story',
  );
  await page
    .getByRole('button', { name: 'Delete account for Example colleague' })
    .click();
  await expect(page.getByText(/Proceed only after confirming/)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot(
    'office-account-deletion-confirmation.png',
    {
      fullPage: true,
    },
  );
});

test('a pending account deletion cannot be submitted twice', async ({
  page,
}) => {
  await page.goto(
    '/iframe.html?id=office-colleagueaction--delete-account-pending&viewMode=story',
  );
  await page
    .getByRole('button', { name: 'Delete account for Example colleague' })
    .click();
  const confirm = page.getByRole('button', {
    name: 'Permanently delete account',
  });
  await confirm.click();
  await expect(confirm).toBeDisabled();
});

for (const state of ['empty', 'validation', 'pending']) {
  test(`@visual announcement ${state}`, async ({ page }) => {
    await page.goto(
      `/iframe.html?id=office-announcement-screen--${state}&viewMode=story`,
    );
    await expect(
      page.getByRole('heading', { name: 'Announce a run' }),
    ).toBeVisible();
    if (state === 'validation')
      await expect(
        page.getByText('Enter a whole number from 1 to 180.'),
      ).toBeVisible();
    if (state === 'pending')
      await expect(
        page.getByRole('button', { name: 'Announcing…' }),
      ).toBeDisabled();
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot(
      `office-announcement-screen--${state}.png`,
      { fullPage: true, animations: 'disabled' },
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}
