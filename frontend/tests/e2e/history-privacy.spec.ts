import { expect, test } from '@playwright/test';

test('history uses its own destination and known completion links stay on their selected run', async ({
  page,
}) => {
  await page.goto('/history');
  await page.getByLabel('Email', { exact: true }).fill('colleague@example.com');
  await page
    .getByLabel('Password', { exact: true })
    .fill('synthetic password only');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Run history', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  const ended = await page.evaluate(async () => {
    const identity = await (await fetch('/api/auth/session')).json();
    const current = await (await fetch('/api/office/runs/active')).json();
    const headers = {
      'Content-Type': 'application/json',
      'X-CSRF-Token': identity.csrf_token,
    };
    if (current)
      await fetch(`/api/office/runs/${current.id}/cancel`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ revision: current.revision }),
      });
    const run = await (
      await fetch('/api/office/runs', {
        method: 'POST',
        headers,
        body: JSON.stringify({ duration_minutes: 15 }),
      })
    ).json();
    await fetch(`/api/office/runs/${run.id}/cancel`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        revision: run.revision,
        reason: 'Known completed destination',
      }),
    });
    const active = await (
      await fetch('/api/office/runs', {
        method: 'POST',
        headers,
        body: JSON.stringify({ duration_minutes: 15 }),
      })
    ).json();
    return { run, active, token: identity.csrf_token };
  });
  try {
    await page.goto(`/?run=${ended.run.id}`);
    await expect(
      page.getByRole('region', { name: 'Run details' }),
    ).toContainText('Known completed destination');
    await page.goto(`/runs/${ended.run.id}`);
    await page.reload();
    await expect(
      page.getByRole('region', { name: 'Run details' }),
    ).toContainText('Cancelled');
    await page
      .getByRole('region', { name: 'Run details' })
      .getByRole('link', { name: 'Office runs', exact: true })
      .click();
    await expect(page).toHaveURL(/\/runs$/);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/runs/${ended.run.id}$`));
  } finally {
    await page.request.post(`/api/office/runs/${ended.active.id}/cancel`, {
      headers: { 'X-CSRF-Token': ended.token },
      data: { revision: ended.active.revision },
    });
  }
});
