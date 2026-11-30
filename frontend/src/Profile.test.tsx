import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { Profile } from './Profile';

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
