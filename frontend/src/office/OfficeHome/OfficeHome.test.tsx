import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { OfficeHome } from '@/office/OfficeHome/OfficeHome';
import { RunsPanel } from '@/runs/RunsPanel/RunsPanel';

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
    await screen.findByRole('link', { name: 'Announce a run' }),
  ).toHaveAttribute('href', '/runs/announce');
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

test('menus has its own destination and browser navigation restores office runs', async () => {
  const user = userEvent.setup();
  render(
    <OfficeHome
      account={account}
      onSignOut={async () => {}}
      runs={<p>Active run overview</p>}
      menus={<p>Menu choices</p>}
    />,
  );
  await user.click(screen.getByRole('link', { name: 'Menus' }));
  expect(window.location.pathname).toBe('/menus');
  expect(screen.getByRole('link', { name: 'Menus' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(screen.getByText('Menu choices')).toBeVisible();
  expect(screen.queryByText('Active run overview')).not.toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'Office runs' }));
  expect(window.location.pathname).toBe('/runs');
  expect(screen.getByText('Active run overview')).toBeVisible();
});

test('colleague administration has an administrator-only destination and rejects direct member access', async () => {
  const user = userEvent.setup();
  const props = {
    onSignOut: async () => {},
    runs: <p>Run overview</p>,
    colleagues: <p>Protected colleague data</p>,
  };
  const view = render(
    <OfficeHome {...props} account={{ ...account, is_administrator: true }} />,
  );
  expect(
    screen.queryByText('Protected colleague data'),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'Colleagues' }));
  expect(window.location.pathname).toBe('/colleagues');
  expect(screen.getByRole('heading', { name: 'Colleagues' })).toBeVisible();
  expect(screen.getByText('Protected colleague data')).toBeVisible();
  view.rerender(<OfficeHome {...props} account={account} />);
  expect(
    screen.queryByText('Protected colleague data'),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Colleagues' }),
  ).not.toBeInTheDocument();
  expect(screen.getByText(/administrator access is required/i)).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'Back to Office runs' }),
  ).toHaveAttribute('href', '/runs');
});

test('Account has a dedicated destination and personal settings leave Office runs', async () => {
  const user = userEvent.setup();
  render(
    <OfficeHome
      account={account}
      onSignOut={async () => {}}
      runs={<p>Active run overview</p>}
      profile={<p>Personal settings</p>}
    />,
  );
  expect(screen.queryByText('Personal settings')).not.toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'Account' }));
  expect(window.location.pathname).toBe('/account');
  expect(screen.getByRole('heading', { name: 'Account' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Account' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(screen.getByText('Personal settings')).toBeVisible();
  expect(screen.queryByText('Active run overview')).not.toBeInTheDocument();
});
