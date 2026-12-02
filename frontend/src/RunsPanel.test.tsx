import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { RunsPanel, type RunActions } from './RunsPanel';
import { ApiError, type OfficeRun } from './api';

const run = {
  id: 'run-1',
  runner_id: 'account-1',
  runner_name: 'Test colleague',
  title: 'Monday morning — The Caffeinated Crumb Expedition',
  status: 'accepting',
  created_at: '2026-11-23T09:00:00Z',
  closes_at: '2026-11-23T09:15:00Z',
  duration_minutes: 15,
  cancelled_reason: null,
  revision: 1,
  ended_at: null,
} satisfies OfficeRun;

function renderPanel(
  actions: Pick<RunActions, 'load' | 'announce' | 'cancel'> &
    Partial<RunActions>,
) {
  const defaults: RunActions = {
    ...actions,
    history: async () => ({ runs: [], next_cursor: null }),
    detail: async () => ({
      run: { ...run, status: 'cancelled' },
      shopping: null,
      requests: [],
    }),
    changeDeadline: async () => run,
    close: async () => run,
    collect: async () => run,
    setUnavailable: async () => run,
  };
  return render(
    <RunsPanel
      accountId="account-1"
      administrator={false}
      actions={{ ...defaults, ...actions }}
    />,
  );
}

test('announces a run with the selected default duration and shows the persisted run', async () => {
  const announce = vi.fn(async () => run);
  renderPanel({
    load: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(run),
    announce,
    cancel: async () => run,
  });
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
    expect(cancel).toHaveBeenCalledWith(run, 'Plans changed'),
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

test('rejects a stale deadline action and refreshes shopping', async () => {
  const shopping = { ...run, status: 'shopping' as const, revision: 2 };
  const load = vi.fn().mockResolvedValueOnce(run).mockResolvedValue(shopping);
  const changeDeadline = vi.fn(async () => {
    throw new ApiError(
      409,
      'This run changed. Review the latest state and try again.',
    );
  });
  renderPanel({
    load,
    announce: async () => run,
    cancel: async () => run,
    changeDeadline,
  });
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole('button', { name: 'Change closing time' }),
  );
  await user.type(screen.getByLabelText('Minutes from now (1–180)'), '2.5');
  expect(
    screen.getByRole('button', { name: 'Save closing time' }),
  ).toBeDisabled();
  await user.clear(screen.getByLabelText('Minutes from now (1–180)'));
  await user.type(screen.getByLabelText('Minutes from now (1–180)'), '20');
  await user.click(screen.getByRole('button', { name: 'Save closing time' }));
  expect(changeDeadline).toHaveBeenCalledWith(run, 20);
  expect(await screen.findByText('Shopping', { exact: true })).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('This run changed.');
  expect(
    screen.queryByRole('button', { name: 'Close requests now' }),
  ).toBeNull();
});

test('a new run opens cancellation with its own blank reason', async () => {
  let active = run;
  renderPanel({
    load: async () => active,
    announce: async () => run,
    cancel: async () => run,
  });
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole('button', { name: 'Cancel this run' }),
  );
  await user.type(
    screen.getByLabelText('Optional reason'),
    'Reason for first run',
  );
  active = { ...run, id: 'next-run', title: 'Replacement run' };
  fireEvent.focus(window);
  await screen.findByRole('heading', { name: 'Replacement run' });
  await user.click(screen.getByRole('button', { name: 'Cancel this run' }));
  expect(screen.getByLabelText('Optional reason')).toHaveValue('');
});

test('shows the newly cancelled run alongside a linked collected run', async () => {
  let active: OfficeRun | null = run;
  const linkedRun = {
    ...run,
    id: 'linked-run',
    title: 'An earlier run',
    status: 'collected' as const,
  };
  const cancelled = {
    ...run,
    status: 'cancelled' as const,
    cancelled_reason: 'Shop closed',
  };
  const user = userEvent.setup();
  const actions: RunActions = {
    load: async () => active,
    history: async () => ({ runs: [], next_cursor: null }),
    detail: async (id) => ({
      run: id === run.id ? cancelled : linkedRun,
      requests: [],
      shopping: null,
    }),
    announce: async () => run,
    changeDeadline: async () => run,
    close: async () => run,
    collect: async () => run,
    setUnavailable: async () => run,
    cancel: async () => {
      active = null;
      return cancelled;
    },
  };
  render(
    <RunsPanel
      accountId={run.runner_id}
      administrator={false}
      linkedRunId={linkedRun.id}
      actions={actions}
    />,
  );
  await screen.findByRole('heading', { name: linkedRun.title });
  await user.click(screen.getByRole('button', { name: 'Cancel this run' }));
  await user.click(
    screen.getByRole('button', { name: 'Confirm cancellation' }),
  );
  await screen.findByRole('heading', { name: 'No active run' });
  await waitFor(() => {
    expect(screen.getByText('Shop closed', { exact: true })).toBeVisible();
    expect(
      screen.getByRole('heading', { name: linkedRun.title }),
    ).toBeVisible();
  });
});

test('the runner records a partial unavailable quantity against one request line', async () => {
  const shopping: OfficeRun = {
    ...run,
    status: 'shopping',
    revision: 2,
    shopping: [
      {
        shop: 'coffee',
        item_id: 'espresso',
        name: 'Espresso',
        coffee_choice: 'blend',
        note: '',
        quantity: 2,
        unavailable_quantity: 0,
        collect_quantity: 2,
        contributions: [
          {
            request_id: 'request-1',
            name: 'Sample colleague',
            quantity: 2,
            unavailable_quantity: 0,
            collect_quantity: 2,
            lines: [
              {
                id: 'line-1',
                name: 'Espresso',
                quantity: 2,
                unavailable_quantity: 0,
                collect_quantity: 2,
              },
            ],
            submitted_names: { Espresso: 2 },
          },
        ],
      },
    ],
  };
  let current = shopping;
  const setUnavailable = vi.fn(
    async (
      _run: OfficeRun,
      _requestId: string,
      _lineId: string,
      quantity: number,
    ) => {
      current = {
        ...shopping,
        revision: 3,
        shopping: shopping.shopping?.map((group) => ({
          ...group,
          unavailable_quantity: quantity,
          collect_quantity: group.quantity - quantity,
          contributions: group.contributions.map((contribution) => ({
            ...contribution,
            unavailable_quantity: quantity,
            collect_quantity: contribution.quantity - quantity,
            lines: contribution.lines.map((line) => ({
              ...line,
              unavailable_quantity: quantity,
              collect_quantity: line.quantity - quantity,
            })),
          })),
        })),
      };
      return current;
    },
  );
  const user = userEvent.setup();
  renderPanel({
    load: async () => current,
    announce: async () => run,
    cancel: async () => run,
    setUnavailable,
  });
  const input = await screen.findByLabelText(
    'Unavailable quantity for Espresso requested by Sample colleague',
  );
  await user.clear(input);
  await user.type(input, '1');
  await user.click(
    screen.getByRole('button', {
      name: 'Save unavailable quantity for Espresso requested by Sample colleague',
    }),
  );
  await waitFor(() =>
    expect(setUnavailable).toHaveBeenCalledWith(
      shopping,
      'request-1',
      'line-1',
      1,
    ),
  );
  expect(
    await screen.findAllByText('1 unavailable · 1 to collect'),
  ).toHaveLength(2);
});

test('loads more run summaries and opens retained outcome details', async () => {
  const latest = {
    ...run,
    status: 'collected' as const,
    ended_at: '2026-11-23T10:00:00Z',
  };
  const older = {
    ...latest,
    id: 'older-run',
    title: 'An older collected run',
    ended_at: '2026-11-22T10:00:00Z',
  };
  const history = vi
    .fn()
    .mockResolvedValueOnce({
      runs: [latest],
      next_cursor: { before_ended_at: latest.ended_at!, before_id: latest.id },
    })
    .mockResolvedValueOnce({ runs: [older], next_cursor: null });
  const actions: RunActions = {
    load: async () => null,
    history,
    detail: async (id) => ({
      run: id === latest.id ? latest : older,
      shopping: [
        {
          shop: 'coffee',
          item_id: 'espresso',
          name: 'Espresso',
          coffee_choice: 'blend',
          note: '',
          quantity: 2,
          unavailable_quantity: 1,
          collect_quantity: 1,
          contributions: [],
        },
      ],
      requests: [
        {
          id: 'request-1',
          name: 'Sample colleague',
          lines: [
            {
              id: 'line-1',
              shop: 'coffee',
              name: 'Espresso',
              coffee_choice: 'blend',
              note: '',
              quantity: 2,
              unavailable_quantity: 1,
              unit_price: '120.00',
            },
          ],
        },
      ],
    }),
    announce: async () => run,
    changeDeadline: async () => run,
    close: async () => run,
    collect: async () => latest,
    cancel: async () => run,
    setUnavailable: async () => run,
  };
  const user = userEvent.setup();
  render(
    <RunsPanel accountId="account-1" administrator={false} actions={actions} />,
  );
  await screen.findByRole('heading', { name: latest.title });
  await user.click(screen.getByRole('button', { name: 'Load more' }));
  await screen.findByRole('heading', { name: older.title });
  await user.click(screen.getAllByRole('button', { name: 'Show details' })[0]);
  expect(
    await screen.findByRole('region', { name: 'Run outcome' }),
  ).toHaveTextContent('1 collected · 1 unavailable');
  await user.click(screen.getByText('Sample colleague’s request'));
  expect(
    await screen.findAllByText('1 collected · 1 unavailable'),
  ).toHaveLength(2);
  expect(history).toHaveBeenLastCalledWith({
    before_ended_at: latest.ended_at,
    before_id: latest.id,
  });
});
