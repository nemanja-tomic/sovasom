import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { PasswordSetup } from '@/auth/PasswordSetup/PasswordSetup';

it('requires matching passwords before submitting and displays expiry guidance', async () => {
  const user = userEvent.setup();
  const submit = vi
    .fn()
    .mockRejectedValue(
      new Error(
        'Temporary password expired. Ask an office administrator for help.',
      ),
    );
  render(<PasswordSetup onSubmit={submit} onSignOut={vi.fn()} />);
  await user.type(
    screen.getByLabelText('New password'),
    'personal synthetic password',
  );
  await user.type(
    screen.getByLabelText('Confirm password'),
    'different synthetic password',
  );
  await user.click(
    screen.getByRole('button', { name: 'Save personal password' }),
  );
  expect(submit).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('Passwords must match');
  await user.clear(screen.getByLabelText('Confirm password'));
  await user.type(
    screen.getByLabelText('Confirm password'),
    'personal synthetic password',
  );
  await user.click(
    screen.getByRole('button', { name: 'Save personal password' }),
  );
  expect(submit).toHaveBeenCalledWith('personal synthetic password');
  expect(await screen.findByRole('alert')).toHaveTextContent('administrator');
});
