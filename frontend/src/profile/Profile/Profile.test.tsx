import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { Profile } from '@/profile/Profile/Profile';
import { VisitDrafts } from '@/runs/VisitDrafts/VisitDrafts';
import { OfficeHome } from '@/office/OfficeHome/OfficeHome';

const account = {
  id: 'test',
  display_name: 'Before',
  email: 'test@example.com',
  is_administrator: false,
  is_menu_maintainer: false,
};

test('saves a display name and prevents mismatched password submission', async () => {
  const saveName = vi.fn().mockResolvedValue(undefined);
  const changePassword = vi.fn();
  render(
    <Profile
      account={{
        id: 'test',
        display_name: 'Before',
        email: 'test@example.com',
        is_administrator: false,
        is_menu_maintainer: false,
      }}
      saveName={saveName}
      changePassword={changePassword}
    />,
  );
  const user = userEvent.setup();
  await user.clear(screen.getByLabelText('Your display name'));
  await user.type(screen.getByLabelText('Your display name'), 'After');
  await user.click(screen.getByRole('button', { name: 'Save display name' }));
  expect(saveName).toHaveBeenCalledWith('After');
  await user.type(
    screen.getByLabelText('Current password'),
    'synthetic old password',
  );
  await user.type(
    screen.getByLabelText('New password', { exact: true }),
    'synthetic new password',
  );
  await user.type(
    screen.getByLabelText('Confirm new password'),
    'different synthetic password',
  );
  await user.click(screen.getByRole('button', { name: 'Change password' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Passwords must match');
  expect(changePassword).not.toHaveBeenCalled();
});

test('Account retains only the name draft across navigation and clears it on save or discard', async () => {
  const user = userEvent.setup();
  const saveName = vi.fn().mockResolvedValue(undefined);
  render(
    <VisitDrafts>
      <OfficeHome
        account={account}
        onSignOut={async () => {}}
        runs={<p>Office overview</p>}
        profile={
          <Profile
            account={account}
            saveName={saveName}
            changePassword={async () => {}}
          />
        }
      />
    </VisitDrafts>,
  );
  await user.click(screen.getByRole('link', { name: 'Account' }));
  await user.clear(screen.getByLabelText('Your display name'));
  await user.type(
    screen.getByLabelText('Your display name'),
    'Unfinished name',
  );
  await user.type(
    screen.getByLabelText('Current password'),
    'synthetic secret',
  );
  await user.type(
    screen.getByLabelText('New password', { exact: true }),
    'synthetic replacement',
  );
  await user.click(screen.getByRole('link', { name: 'Menus' }));
  await user.click(screen.getByRole('link', { name: 'Account' }));
  expect(screen.getByLabelText('Your display name')).toHaveValue(
    'Unfinished name',
  );
  expect(screen.getByLabelText('Current password')).toHaveValue('');
  expect(screen.getByLabelText('New password', { exact: true })).toHaveValue(
    '',
  );
  await user.click(
    screen.getByRole('button', { name: 'Discard display name changes' }),
  );
  expect(screen.getByLabelText('Your display name')).toHaveValue('Before');
  await user.clear(screen.getByLabelText('Your display name'));
  await user.type(screen.getByLabelText('Your display name'), 'Saved name');
  await user.click(screen.getByRole('button', { name: 'Save display name' }));
  expect(saveName).toHaveBeenCalledWith('Saved name');
  expect(screen.getByRole('status')).toHaveTextContent('Display name saved.');
  expect(window.location.pathname).toBe('/account');
  expect(
    screen.queryByRole('button', { name: 'Discard display name changes' }),
  ).not.toBeInTheDocument();
});

test('a rejected name save retains editable work for retry', async () => {
  const user = userEvent.setup();
  const saveName = vi
    .fn()
    .mockRejectedValueOnce(new Error('Could not save your name.'))
    .mockResolvedValue(undefined);
  render(
    <Profile
      account={account}
      saveName={saveName}
      changePassword={async () => {}}
    />,
  );
  await user.clear(screen.getByLabelText('Your display name'));
  await user.type(screen.getByLabelText('Your display name'), 'Retry name');
  await user.click(screen.getByRole('button', { name: 'Save display name' }));
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Could not save your name.',
  );
  expect(screen.getByLabelText('Your display name')).toHaveValue('Retry name');
  await user.click(screen.getByRole('button', { name: 'Save display name' }));
  expect(screen.getByRole('status')).toHaveTextContent('Display name saved.');
});
