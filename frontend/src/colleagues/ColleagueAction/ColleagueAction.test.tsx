import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { ColleagueAction } from '@/colleagues/ColleagueAction/ColleagueAction';

test('leaving warns about the active run and requires explicit confirmation', async () => {
  const user = userEvent.setup();
  const leave = vi.fn(async () => {});
  render(<ColleagueAction kind="leave" onConfirm={leave} />);
  await user.click(screen.getByRole('button', { name: 'Leave office' }));
  expect(
    screen.getByText(/active run you are running will be cancelled/),
  ).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(leave).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Leave office' }));
  await user.click(screen.getByRole('button', { name: 'Confirm leaving' }));
  expect(leave).toHaveBeenCalledTimes(1);
});

test('a rejected departure leaves the confirmation available', async () => {
  const user = userEvent.setup();
  render(
    <ColleagueAction
      kind="leave"
      onConfirm={async () => {
        throw new Error('Keep at least one office administrator.');
      }}
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Leave office' }));
  await user.click(screen.getByRole('button', { name: 'Confirm leaving' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Keep at least one office administrator.',
  );
  expect(screen.getByRole('button', { name: 'Confirm leaving' })).toBeEnabled();
});
