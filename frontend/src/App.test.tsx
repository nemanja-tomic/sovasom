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
