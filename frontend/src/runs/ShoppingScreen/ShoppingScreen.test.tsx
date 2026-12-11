import { VisitDrafts } from '@/runs/VisitDrafts/VisitDrafts';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ShoppingScreen } from '@/runs/ShoppingScreen/ShoppingScreen';
import type { RunActions } from '@/runs/RunsPanel/RunsPanel';
import type { OfficeRun } from '@/shared/api/api';
const run: OfficeRun = {
  id: 'target',
  runner_id: 'runner',
  runner_name: 'Runner',
  title: 'Coffee trip',
  status: 'shopping',
  revision: 3,
  created_at: '2026-12-01T08:30:00Z',
  closes_at: '2026-12-01T08:45:00Z',
  ended_at: null,
  duration_minutes: 15,
  cancelled_reason: null,
};
const actions = {
  detail: vi.fn().mockResolvedValue({ run, shopping: [], requests: null }),
  collect: vi.fn().mockRejectedValue(new Error('offline')),
} as unknown as RunActions;
it('retains the selected run and does not imply failed collection succeeded', async () => {
  render(
    <ShoppingScreen
      id="target"
      accountId="runner"
      administrator={false}
      actions={actions}
    />,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Everything collected' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
  expect(
    screen.getByRole('button', { name: 'Everything collected' }),
  ).toBeEnabled();
  expect(actions.detail).toHaveBeenCalledWith('target');
});

it('administrator permission alone does not grant shopping actions', async () => {
  render(
    <ShoppingScreen
      id="target"
      accountId="admin"
      administrator
      actions={actions}
    />,
  );
  expect(await screen.findByText(/Only this run’s runner/)).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Everything collected' }),
  ).not.toBeInTheDocument();
});
it('discards loaded contributions when concurrent cancellation ends the run', async () => {
  const detail = vi
    .fn()
    .mockResolvedValueOnce({
      run,
      shopping: [
        {
          shop: 'coffee',
          item_id: 'item',
          name: 'Private espresso',
          coffee_choice: 'blend',
          quantity: 1,
          unavailable_quantity: 0,
          collect_quantity: 1,
          note: '',
          contributions: [],
        },
      ],
      requests: null,
    })
    .mockResolvedValue({
      run: { ...run, status: 'cancelled', revision: 4 },
      shopping: null,
      requests: [],
    });
  render(
    <ShoppingScreen
      id="target"
      accountId="runner"
      administrator={false}
      actions={{ ...actions, detail }}
    />,
  );
  expect(await screen.findByText(/Private espresso/)).toBeInTheDocument();
  fireEvent.focus(window);
  await waitFor(() =>
    expect(screen.queryByText(/Private espresso/)).not.toBeInTheDocument(),
  );
  expect(await screen.findByText('Cancelled')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Everything collected' }),
  ).not.toBeInTheDocument();
});

it('retains unavailable drafts across navigation and saves against the authoritative revision', async () => {
  let current = {
    ...run,
    shopping: [
      {
        shop: 'coffee',
        item_id: 'item',
        name: 'Espresso',
        coffee_choice: 'blend',
        quantity: 2,
        unavailable_quantity: 0,
        collect_quantity: 2,
        note: 'Extra hot',
        contributions: [
          {
            request_id: 'request',
            name: 'Colleague',
            quantity: 2,
            unavailable_quantity: 0,
            collect_quantity: 2,
            submitted_names: { Espresso: 2 },
            lines: [
              {
                id: 'line',
                name: 'Espresso',
                quantity: 2,
                unavailable_quantity: 0,
                collect_quantity: 2,
              },
            ],
          },
        ],
      },
    ],
  };
  const setUnavailable = vi.fn().mockImplementation(async () => {
    current = { ...current, revision: 4 };
    return current;
  });
  const detail = vi.fn().mockImplementation(async () => ({
    run: current,
    shopping: current.shopping,
    requests: null,
  }));
  const shopping = (
    <ShoppingScreen
      id="target"
      accountId="runner"
      administrator={false}
      actions={{ ...actions, detail, setUnavailable }}
    />
  );
  const { rerender } = render(<VisitDrafts>{shopping}</VisitDrafts>);
  fireEvent.click(await screen.findByText('2 × Espresso · blend'));
  const input = screen.getByRole('spinbutton', {
    name: 'Unavailable quantity for Espresso requested by Colleague',
  });
  fireEvent.change(input, { target: { value: '3' } });
  expect(
    screen.getByRole('button', {
      name: 'Save unavailable quantity for Espresso requested by Colleague',
    }),
  ).toBeDisabled();
  fireEvent.change(input, { target: { value: '1' } });
  rerender(
    <VisitDrafts>
      <p>Menus</p>
    </VisitDrafts>,
  );
  rerender(<VisitDrafts>{shopping}</VisitDrafts>);
  fireEvent.click(await screen.findByText('2 × Espresso · blend'));
  expect(screen.getByRole('spinbutton')).toHaveValue(1);
  const dirtyUnload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(dirtyUnload);
  expect(dirtyUnload.defaultPrevented).toBe(true);

  fireEvent.click(
    screen.getByRole('button', {
      name: 'Save unavailable quantity for Espresso requested by Colleague',
    }),
  );
  await screen.findByText('Unavailable quantity saved.');
  const cleanUnload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(cleanUnload);
  expect(cleanUnload.defaultPrevented).toBe(false);
  expect(setUnavailable).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'target', revision: 3 }),
    'request',
    'line',
    1,
  );
});
