import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App';
afterEach(() => vi.unstubAllGlobals());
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
          { detail: 'Please sign in again.' },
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
