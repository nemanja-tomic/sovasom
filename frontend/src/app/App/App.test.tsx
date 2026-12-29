import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '@/app/App/App';
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});
it('restores expiry guidance and lets the colleague sign out to another account', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      if (path.endsWith('/csrf'))
        return Response.json({ csrf_token: 'synthetic-csrf' });
      if (path.endsWith('/logout')) return new Response(null, { status: 204 });
      return Response.json(
        {
          detail:
            'Temporary password expired. Ask an office administrator for help.',
          code: 'temporary_password_expired',
        },
        { status: 403 },
      );
    }),
  );
  render(<App />);
  expect(
    await screen.findByText(
      'Temporary password expired. Ask an office administrator for help.',
    ),
  ).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible();
});

it('preserves a self-reset handoff when focus refresh denies the revoked session', async () => {
  const user = userEvent.setup();
  const account = {
    id: 'self',
    email: 'self@example.com',
    display_name: 'Self administrator',
    is_administrator: true,
    is_menu_maintainer: false,
  };
  let revoked = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.endsWith('/reset-credentials')) {
        revoked = true;
        return Response.json({
          colleague: account,
          temporary_password: 'synthetic-self-reset',
          expires_at: '2026-12-01T12:00:00Z',
        });
      }
      if (revoked)
        return Response.json(
          { detail: 'Please sign in again.', code: 'sign_in_required' },
          { status: 401 },
        );
      if (input.endsWith('/notifications'))
        return Response.json({
          preferences: {
            new_runs: true,
            closing_reminders: true,
            joined_updates: true,
          },
          public_key: '',
          device_enabled: false,
        });
      if (input.endsWith('/menus')) return Response.json([]);
      if (input.endsWith('/runs/active')) return Response.json(null);
      if (input.endsWith('/runs/history'))
        return Response.json({ runs: [], next_cursor: null });
      if (input.endsWith('/colleagues')) return Response.json([account]);
      if (input.endsWith('/home'))
        return Response.json({ active_run: null, history: [] });
      return Response.json({ account, csrf_token: 'synthetic-csrf' });
    }),
  );
  window.history.replaceState({}, '', '/colleagues');
  render(<App />);
  await user.click(
    await screen.findByRole('button', {
      name: 'Reset credentials for Self administrator',
    }),
  );
  expect(await screen.findByText('synthetic-self-reset')).toBeVisible();
  window.dispatchEvent(new Event('focus'));
  expect(await screen.findByText('synthetic-self-reset')).toBeVisible();
  await user.click(
    screen.getByRole('button', { name: 'I’ve saved it privately' }),
  );
  expect(
    await screen.findByRole('button', { name: /^Sign in$/ }),
  ).toBeVisible();
  expect(screen.queryByText('synthetic-self-reset')).not.toBeInTheDocument();
});

it('returns to Menus after sign-in, blocks retained edits on role loss and clears drafts on session loss', async () => {
  const user = userEvent.setup();
  window.history.replaceState({}, '', '/menus');
  const account = {
    id: 'menu-member',
    display_name: 'Menu member',
    email: 'menu@example.com',
    is_administrator: false,
    is_menu_maintainer: true,
  };
  let signedIn = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      if (path.endsWith('/csrf'))
        return Response.json({ csrf_token: 'synthetic-csrf' });
      if (path.endsWith('/login')) signedIn = true;
      if (!signedIn)
        return Response.json(
          { detail: 'Please sign in.', code: 'sign_in_required' },
          { status: 401 },
        );
      if (path.endsWith('/menus'))
        return Response.json([
          {
            id: 'bakery',
            name: 'Bakery',
            items: [
              {
                id: 'bread',
                name: 'Bread',
                kind: 'other',
                price: '120.00',
                blend_price: null,
                specialty_price: null,
                available: true,
                retired: false,
                position: 0,
              },
            ],
          },
        ]);
      return Response.json({ account, csrf_token: 'synthetic-csrf' });
    }),
  );
  render(<App />);
  await user.type(
    await screen.findByLabelText('Email', { exact: true }),
    account.email,
  );
  await user.type(
    screen.getByLabelText('Password', { exact: true }),
    'synthetic password',
  );
  await user.click(screen.getByRole('button', { name: /^Sign in$/ }));
  await user.click(await screen.findByRole('button', { name: 'Edit Bread' }));
  await user.clear(screen.getByLabelText('Item name'));
  await user.type(screen.getByLabelText('Item name'), 'Unfinished bread');
  account.is_menu_maintainer = false;
  window.dispatchEvent(new Event('focus'));
  expect(
    await screen.findByText(/Your menu-maintainer permission changed/),
  ).toBeVisible();
  expect(screen.getByLabelText('Item name')).toHaveValue('Unfinished bread');
  expect(screen.getByLabelText('Item name')).toBeDisabled();
  expect(
    screen.queryByRole('button', { name: 'Save item' }),
  ).not.toBeInTheDocument();
  signedIn = false;
  window.dispatchEvent(new Event('focus'));
  expect(
    await screen.findByRole('button', { name: /^Sign in$/ }),
  ).toBeVisible();
  expect(
    screen.queryByDisplayValue('Unfinished bread'),
  ).not.toBeInTheDocument();
  account.is_menu_maintainer = true;
  await user.type(
    screen.getByLabelText('Email', { exact: true }),
    account.email,
  );
  await user.type(
    screen.getByLabelText('Password', { exact: true }),
    'synthetic password',
  );
  await user.click(screen.getByRole('button', { name: /^Sign in$/ }));
  await user.click(await screen.findByRole('button', { name: 'Edit Bread' }));
  expect(screen.getByLabelText('Item name')).toHaveValue('Bread');
});

it('keeps a colleague credential handoff usable after session loss and clears privileged forms on permission loss', async () => {
  const user = userEvent.setup();
  window.history.replaceState({}, '', '/colleagues');
  const account = {
    id: 'admin',
    email: 'admin@example.com',
    display_name: 'Administrator',
    is_administrator: true,
    is_menu_maintainer: false,
  };
  let signedIn = true;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      if (!signedIn)
        return Response.json(
          { detail: 'Please sign in again.', code: 'sign_in_required' },
          { status: 401 },
        );
      if (path.endsWith('/colleagues') && init?.method === 'POST')
        return Response.json({
          colleague: {
            ...account,
            id: 'new',
            display_name: 'Created colleague',
          },
          temporary_password: 'synthetic-created-password',
          expires_at: '2026-12-01T12:00:00Z',
        });
      if (path.endsWith('/colleagues')) return Response.json([account]);
      return Response.json({ account, csrf_token: 'synthetic-csrf' });
    }),
  );
  render(<App />);
  await user.type(
    await screen.findByLabelText('Display name', { exact: true }),
    'Private unfinished colleague',
  );
  account.is_administrator = false;
  window.dispatchEvent(new Event('focus'));
  expect(
    await screen.findByText(/administrator access is required/i),
  ).toBeVisible();
  expect(
    screen.queryByDisplayValue('Private unfinished colleague'),
  ).not.toBeInTheDocument();
  account.is_administrator = true;
  window.dispatchEvent(new Event('focus'));
  expect(
    await screen.findByLabelText('Display name', { exact: true }),
  ).toHaveValue('');
  await user.type(
    screen.getByLabelText('Display name', { exact: true }),
    'Created colleague',
  );
  await user.type(
    screen.getByLabelText('Login email', { exact: true }),
    'created@example.com',
  );
  await user.click(screen.getByRole('button', { name: 'Add colleague' }));
  expect(await screen.findByText('synthetic-created-password')).toBeVisible();
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  signedIn = false;
  window.dispatchEvent(new Event('focus'));
  await waitFor(() =>
    expect(screen.getByText('synthetic-created-password')).toBeVisible(),
  );
  await user.click(
    screen.getByRole('button', { name: 'I’ve saved it privately' }),
  );
  expect(
    await screen.findByRole('button', { name: /^Sign in$/ }),
  ).toBeVisible();
  expect(
    screen.queryByText('synthetic-created-password'),
  ).not.toBeInTheDocument();
});

it('returns to Account after sign-in and clears profile drafts when its session expires', async () => {
  const user = userEvent.setup();
  window.history.replaceState({}, '', '/account');
  const account = {
    id: 'account-member',
    display_name: 'Account member',
    email: 'account@example.com',
    is_administrator: false,
    is_menu_maintainer: false,
  };
  let signedIn = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      if (path.endsWith('/csrf'))
        return Response.json({ csrf_token: 'synthetic-csrf' });
      if (path.endsWith('/login')) signedIn = true;
      if (!signedIn)
        return Response.json(
          { detail: 'Please sign in.', code: 'sign_in_required' },
          { status: 401 },
        );
      if (path.endsWith('/notifications'))
        return Response.json({
          preferences: {
            new_runs: true,
            closing_reminders: true,
            joined_updates: true,
          },
          public_key: '',
          device_enabled: false,
        });
      return Response.json({ account, csrf_token: 'synthetic-csrf' });
    }),
  );
  render(<App />);
  async function signIn() {
    await user.type(
      await screen.findByLabelText('Email', { exact: true }),
      account.email,
    );
    await user.type(
      screen.getByLabelText('Password', { exact: true }),
      'synthetic password',
    );
    await user.click(screen.getByRole('button', { name: /^Sign in$/ }));
    expect(
      await screen.findByRole('heading', { name: /^Account$/ }),
    ).toBeVisible();
  }
  await signIn();
  await user.clear(screen.getByLabelText('Your display name'));
  await user.type(
    screen.getByLabelText('Your display name'),
    'Private unfinished name',
  );
  const warning = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(warning);
  expect(warning.defaultPrevented).toBe(true);
  signedIn = false;
  window.dispatchEvent(new Event('focus'));
  expect(
    await screen.findByRole('button', { name: /^Sign in$/ }),
  ).toBeVisible();
  expect(
    screen.queryByDisplayValue('Private unfinished name'),
  ).not.toBeInTheDocument();
  account.id = 'another-account';
  await signIn();
  expect(screen.getByLabelText('Your display name')).toHaveValue(
    'Account member',
  );
  const clean = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(clean);
  expect(clean.defaultPrevented).toBe(false);
});
