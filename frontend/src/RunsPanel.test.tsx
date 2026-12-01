import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { RunsPanel, type RunActions } from './RunsPanel';
import type { OfficeRun } from './api';

const run: OfficeRun = {
  id: 'run-1',
  runner_id: 'account-1',
  runner_name: 'Test colleague',
  title: 'Monday morning — The Caffeinated Crumb Expedition',
  status: 'accepting',
  created_at: '2026-11-23T09:00:00Z',
  closes_at: '2026-11-23T09:15:00Z',
  duration_minutes: 15,
  cancelled_reason: null,
};

function renderPanel(actions: RunActions) {
  return render(
    <RunsPanel accountId="account-1" administrator={false} actions={actions} />,
  );
}

test('announces a run with the selected default duration and shows the persisted run', async () => {
  const announce = vi.fn(async () => run);
  renderPanel({ load: async () => null, announce, cancel: async () => run });
  await userEvent.click(
    await screen.findByRole('button', { name: 'Announce a 15-minute run' }),
  );
  expect(announce).toHaveBeenCalledWith(15);
  expect(await screen.findByRole('heading', { name: run.title })).toBeVisible();
  expect(screen.getByText('Accepting requests')).toBeVisible();
  expect(screen.getByText('Runner: Test colleague')).toBeVisible();
  expect(screen.getByText('Monday, 23 November 2026')).toBeVisible();
  expect(screen.getByText('10:15', { exact: true })).toBeVisible();
});

test('validates custom whole minutes and requires confirmation before cancellation', async () => {
  const cancel = vi.fn(async () => ({ ...run, status: 'cancelled' as const }));
  const load = vi.fn().mockResolvedValueOnce(run).mockResolvedValueOnce(null);
  const user = userEvent.setup();
  renderPanel({ load, announce: async () => run, cancel });
  await screen.findByRole('heading', { name: run.title });
  await user.click(screen.getByRole('button', { name: 'Cancel this run' }));
  expect(screen.getByText('Cancel this run?')).toBeVisible();
  expect(cancel).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText('Optional reason'), 'Plans changed');
  await user.click(
    screen.getByRole('button', { name: 'Confirm cancellation' }),
  );
  await waitFor(() =>
    expect(cancel).toHaveBeenCalledWith(run.id, 'Plans changed'),
  );
  expect(
    await screen.findByRole('heading', { name: 'No active run' }),
  ).toBeVisible();
});

test('a shopping run is active without a request countdown', async () => {
  renderPanel({
    load: async () => ({ ...run, status: 'shopping' }),
    announce: async () => run,
    cancel: async () => run,
  });
  expect(await screen.findByText('Shopping', { exact: true })).toBeVisible();
  expect(
    screen.getByText('Requests are closed. The runner is shopping.'),
  ).toBeVisible();
  expect(screen.queryByText('Requests close')).not.toBeInTheDocument();
});

test('rejects invalid custom duration values', async () => {
  const announce = vi.fn(async () => run);
  renderPanel({ load: async () => null, announce, cancel: async () => run });
  const field = await screen.findByLabelText('Custom minutes (1–180)');
  await userEvent.type(field, '181');
  expect(screen.getByRole('alert')).toHaveTextContent(
    'whole number from 1 to 180',
  );
  expect(screen.getByRole('button', { name: /Announce a/ })).toBeDisabled();
  expect(announce).not.toHaveBeenCalled();
});
