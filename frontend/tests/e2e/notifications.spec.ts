import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const recording = process.env.PUSH_RECORDING_FILE;
test('account categories, subscription ownership, audience and session revocation with recording worker', async ({
  page,
  browser,
}) => {
  test.skip(
    !recording,
    'Requires isolated office.notifications.recording worker and PUSH_RECORDING_FILE',
  );
  async function login(
    target: Page,
    email: string,
    password: string,
    temporary = false,
  ) {
    await target.goto('/');
    await target.getByLabel('Email', { exact: true }).fill(email);
    await target.getByLabel('Password', { exact: true }).fill(password);
    await target.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(
      target.getByRole('heading', {
        name: temporary ? 'Choose your password' : 'Office runs',
      }),
    ).toBeVisible();
  }
  async function api(
    target: Page,
    path: string,
    body?: unknown,
    method = 'POST',
  ) {
    return target.evaluate(
      async ({ path, body, method }) => {
        const identity = await (await fetch('/api/auth/session')).json();
        const result = await fetch('/api' + path, {
          method,
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': identity.csrf_token,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        return {
          status: result.status,
          body: result.status === 204 ? null : await result.json(),
        };
      },
      { path, body, method },
    );
  }
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const other = await context.newPage();
  const secondContext = await browser.newContext({ ignoreHTTPSErrors: true });
  const secondDevice = await secondContext.newPage();
  let run: { id: string; revision: number } | undefined;
  try {
    await login(page, 'colleague@example.com', 'synthetic password only');
    const email = `push-${Date.now()}@example.com`;
    const created = await api(page, '/office/colleagues', {
      email,
      display_name: 'Push recipient',
      is_administrator: false,
      is_menu_maintainer: false,
    });
    expect(created.status).toBe(201);
    await login(other, email, created.body.temporary_password, true);
    await api(other, '/auth/setup-password', {
      password: 'synthetic recipient password',
    });
    await other.reload();
    await login(other, email, 'synthetic recipient password');
    const subscription = await other.evaluate(async () => {
      const key = await crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveBits'],
      );
      const raw = new Uint8Array(
        await crypto.subtle.exportKey('raw', key.publicKey),
      );
      const encode = (value: Uint8Array) =>
        btoa(String.fromCharCode(...value))
          .replaceAll('+', '-')
          .replaceAll('/', '_')
          .replaceAll('=', '');
      return {
        endpoint: `https://web.push.apple.com/synthetic-${Date.now()}`,
        keys: { p256dh: encode(raw), auth: encode(new Uint8Array(16).fill(7)) },
      };
    });
    expect(
      (await api(other, '/notifications/device', subscription, 'PUT')).status,
    ).toBe(204);
    expect(
      (await api(page, '/notifications/device', subscription, 'PUT')).status,
    ).toBe(409);
    await other.getByRole('link', { name: 'Account', exact: true }).click();
    await expect(other).toHaveURL(/\/account$/);
    await other.getByLabel('New runs', { exact: true }).uncheck();
    await expect
      .poll(
        async () =>
          (await api(other, '/notifications', undefined, 'GET')).body
            .preferences.new_runs,
      )
      .toBe(false);
    await other.reload();
    await expect(other).toHaveURL(/\/account$/);
    await expect(
      other.getByLabel('New runs', { exact: true }),
    ).not.toBeChecked();
    await other.getByLabel('New runs', { exact: true }).check();
    await expect
      .poll(
        async () =>
          (await api(other, '/notifications', undefined, 'GET')).body
            .preferences.new_runs,
      )
      .toBe(true);
    await login(secondDevice, email, 'synthetic recipient password');
    expect(
      (
        await api(
          secondDevice,
          '/notifications/device',
          { ...subscription, endpoint: subscription.endpoint + '-second' },
          'PUT',
        )
      ).status,
    ).toBe(204);
    run = (await api(page, '/office/runs', { duration_minutes: 15 })).body;
    const records = () => {
      try {
        return readFileSync(recording!, 'utf8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
          .filter((row) => row.payload.run_id === run!.id);
      } catch {
        return [];
      }
    };
    await expect.poll(() => records().length).toBe(2);
    expect(records()[0].payload.url).toBe(`/?run=${run!.id}`);
    expect(Object.keys(records()[0].payload).sort()).toEqual([
      'body',
      'closes_at',
      'run_id',
      'tag',
      'title',
      'url',
    ]);
    const changed = await api(
      page,
      `/office/runs/${run!.id}/deadline`,
      { revision: run!.revision, duration_minutes: 1 },
      'PUT',
    );
    expect(changed.status).toBe(200);
    run = changed.body;
    await expect.poll(() => records().length).toBe(4);
    const reminder = records().find(
      (row) => row.payload.title === 'Requests closing soon',
    );
    expect(reminder.payload.closes_at).toBe(changed.body.closes_at);
    await other.goto(reminder.payload.url);
    await expect(
      other.getByText('Runner: Test colleague').first(),
    ).toBeVisible();
    expect(
      (await api(other, `/office/runs/${run!.id}`, undefined, 'GET')).body.run
        .closes_at,
    ).toBe(changed.body.closes_at);
    await api(page, `/office/runs/${run!.id}/cancel`, {
      revision: run!.revision,
    });
    // Joined-run lifecycle through the real recording worker, with two devices.
    const item = (
      await api(page, '/office/menus/bakery/items', {
        name: 'Synthetic notification bread',
        kind: 'other',
        price: '100.00',
      })
    ).body;
    run = (await api(page, '/office/runs', { duration_minutes: 15 })).body;
    await expect.poll(() => records().length).toBe(2);
    expect(
      (
        await api(other, `/office/runs/${run!.id}/request`, {
          lines: [{ item_id: item.id, quantity: 1 }],
        })
      ).status,
    ).toBe(201);
    run = (
      await api(
        page,
        `/office/runs/${run!.id}/deadline`,
        {
          revision: run!.revision,
          duration_minutes: 20,
        },
        'PUT',
      )
    ).body;
    await expect
      .poll(
        () =>
          records().filter(
            (r) => r.payload.title === 'Closing deadline changed',
          ).length,
      )
      .toBe(2);
    run = (
      await api(page, `/office/runs/${run!.id}/close`, {
        revision: run!.revision,
      })
    ).body;
    await expect
      .poll(
        () =>
          records().filter((r) => r.payload.title === 'Requests closed early')
            .length,
      )
      .toBe(2);
    run = (
      await api(page, `/office/runs/${run!.id}/collect`, {
        revision: run!.revision,
      })
    ).body;
    await expect
      .poll(
        () =>
          records().filter((r) => r.payload.title === 'Items collected').length,
      )
      .toBe(2);
    await other.goto(`/?run=${run!.id}`);
    await expect(
      other.getByRole('region', { name: 'Run details' }),
    ).toBeVisible();
    await expect(
      other.getByRole('heading', { name: 'Your request', exact: true }),
    ).toBeVisible();
    await expect(
      other.getByRole('link', { name: 'Run history', exact: true }),
    ).toHaveCount(0);
    await expect(
      other.getByText('Collected', { exact: true }).first(),
    ).toBeVisible();
    await api(other, '/auth/logout');
    run = (await api(page, '/office/runs', { duration_minutes: 15 })).body;
    // Wait beyond two worker polls; the revoked session must receive nothing.
    await new Promise((resolve) => setTimeout(resolve, 2200));
    await expect.poll(() => records().length).toBe(1);
    await api(page, `/office/runs/${run!.id}/cancel`, {
      revision: run!.revision,
    });
    expect(
      (
        await api(
          page,
          `/office/colleagues/${created.body.colleague.id}/reset-credentials`,
          {},
        )
      ).status,
    ).toBe(200);
    run = (await api(page, '/office/runs', { duration_minutes: 15 })).body;
    await new Promise((resolve) => setTimeout(resolve, 2200));
    expect(records()).toEqual([]);
    await page.goto(`/?run=${run!.id}`);
    await expect(
      page.getByText('Runner: Test colleague').first(),
    ).toBeVisible();
  } finally {
    if (run)
      await api(page, `/office/runs/${run.id}/cancel`, {
        revision: run.revision,
      });
    await context.close();
    await secondContext.close();
  }
});
