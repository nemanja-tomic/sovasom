import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { OfficeHome } from './OfficeHome';
import { RunsPanel } from './RunsPanel';

const unavailable = async () => {
  throw new Error('Action unavailable');
};

const account = {
  id: 'synthetic',
  display_name: 'Test colleague',
  email: 'colleague@example.com',
  is_administrator: false,
  is_menu_maintainer: false,
};

test('the empty office offers a working run announcement action', async () => {
  render(
    <OfficeHome
      account={account}
      onSignOut={async () => {}}
      runs={
        <RunsPanel
          accountId={account.id}
          administrator={false}
          actions={{
            load: async () => null,
            history: async () => ({ runs: [], next_cursor: null }),
            announce: unavailable,
            cancel: unavailable,
            detail: unavailable,
            changeDeadline: unavailable,
            close: unavailable,
            collect: unavailable,
            setUnavailable: unavailable,
          }}
        />
      }
    />,
  );
  expect(screen.getByRole('heading', { name: 'Office runs' })).toBeVisible();
  expect(
    await screen.findByRole('heading', { name: 'No active run' }),
  ).toBeVisible();
  expect(
    await screen.findByRole('button', { name: /announce a 15-minute run/i }),
  ).toBeVisible();
});

test('sign-out failure leaves a useful retry action', async () => {
  render(
    <OfficeHome
      account={account}
      onSignOut={async () => {
        throw new Error('offline');
      }}
      runs={<p>No active run</p>}
    />,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Could not sign out');
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
});
