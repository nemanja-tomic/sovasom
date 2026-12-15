import { VisitDrafts } from '@/runs/VisitDrafts/VisitDrafts';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { RunDetails, RunHistory } from '@/runs/RunScreens/RunScreens';
import { RunsPanel, type RunActions } from '@/runs/RunsPanel/RunsPanel';
import { ApiError, type OfficeRun, type ShoppingGroup } from '@/shared/api/api';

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

test('offers a dedicated announcement screen from the empty overview', async () => {
  renderPanel({
    load: async () => null,
    announce: async () => run,
    cancel: async () => run,
  });
  expect(
    await screen.findByRole('link', { name: 'Announce a run' }),
  ).toHaveAttribute('href', '/runs/announce');
  expect(
    screen.queryByLabelText('Custom minutes (1–180)'),
  ).not.toBeInTheDocument();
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

test('offers the separate runner list during shopping', async () => {
  renderPanel({
    load: async () => ({ ...run, status: 'shopping' }),
    announce: async () => run,
    cancel: async () => run,
  });
  expect(
    await screen.findByRole('link', { name: 'Runner’s list' }),
  ).toHaveAttribute('href', '/runs/run-1/shopping');
  expect(
    screen.queryByRole('button', { name: 'Everything collected' }),
  ).not.toBeInTheDocument();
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
  render(<RunHistory administrator load={history} />);
  await screen.findByRole('heading', { name: latest.title });
  await user.click(screen.getByRole('button', { name: 'Load more' }));
  await screen.findByRole('heading', { name: older.title });
  expect(screen.getByRole('link', { name: latest.title })).toHaveAttribute(
    'href',
    `/runs/${latest.id}`,
  );
  render(<RunDetails id={latest.id} administrator load={actions.detail} />);
  expect(await screen.findByText('Sample colleague’s request')).toBeVisible();
  expect(await screen.findByText('1 unavailable · 1 collected')).toBeVisible();
  expect(history).toHaveBeenLastCalledWith({
    before_ended_at: latest.ended_at,
    before_id: latest.id,
  });
});

test('retains closing time and cancellation forms during visit navigation and clears explicit discard', async () => {
  const user = userEvent.setup();
  const actions: RunActions = {
    load: async () => run,
    history: async () => ({ runs: [], next_cursor: null }),
    detail: vi.fn(),
    announce: vi.fn(),
    changeDeadline: vi.fn(),
    close: vi.fn(),
    collect: vi.fn(),
    cancel: vi.fn(),
    setUnavailable: vi.fn(),
  };
  const panel = (
    <RunsPanel accountId="account-1" administrator={false} actions={actions} />
  );
  const { rerender } = render(<VisitDrafts>{panel}</VisitDrafts>);
  await user.click(
    await screen.findByRole('button', { name: 'Change closing time' }),
  );
  await user.type(screen.getByLabelText('Minutes from now (1–180)'), '23');
  await user.click(screen.getByRole('button', { name: 'Cancel this run' }));
  await user.type(
    screen.getByLabelText('Optional reason'),
    'Unfinished reason',
  );
  rerender(
    <VisitDrafts>
      <p>Menus</p>
    </VisitDrafts>,
  );
  rerender(<VisitDrafts>{panel}</VisitDrafts>);
  expect(await screen.findByLabelText('Minutes from now (1–180)')).toHaveValue(
    23,
  );
  expect(screen.getByLabelText('Optional reason')).toHaveValue(
    'Unfinished reason',
  );
  const dirtyUnload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(dirtyUnload);
  expect(dirtyUnload.defaultPrevented).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Keep closing time' }));
  await user.click(screen.getByRole('button', { name: 'Keep run' }));
  const cleanUnload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(cleanUnload);
  expect(cleanUnload.defaultPrevented).toBe(false);
});

const submittedGroup: ShoppingGroup = {
  shop: 'coffee',
  item_id: 'espresso',
  name: 'Espresso',
  coffee_choice: 'blend',
  quantity: 2,
  unavailable_quantity: 0,
  collect_quantity: 2,
  note: '',
  contributions: [],
};

test('shows the runner an open-requests list between the actions and their own request and refreshes it', async () => {
  const load = vi
    .fn<RunActions['load']>()
    .mockResolvedValueOnce({ ...run, shopping: [] })
    .mockResolvedValue({ ...run, shopping: [submittedGroup] });
  renderPanel({
    load,
    announce: async () => run,
    cancel: async () => run,
    requests: () => ({
      menus: async () => [],
      load: async () => null,
      submit: async () => {
        throw new Error('unused');
      },
      edit: async () => {
        throw new Error('unused');
      },
      withdraw: async () => {},
    }),
  });
  const list = await screen.findByRole('region', { name: 'Shopping list' });
  expect(
    within(list).getByText('Requests still open — list may change until 10:15'),
  ).toBeVisible();
  expect(within(list).getByText('No requests submitted yet.')).toBeVisible();
  const request = screen.getByRole('region', { name: 'Your request' });
  const actions = screen.getByRole('button', { name: 'Close requests now' });
  expect(
    actions.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    list.compareDocumentPosition(request) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();

  fireEvent(window, new Event('focus'));
  expect(await within(list).findByText('2 × Espresso · blend')).toBeVisible();
  expect(within(list).queryByText('No requests submitted yet.')).toBeNull();
});

test('does not show a shopping list to someone who is not the runner', async () => {
  renderPanel({
    load: async () => ({ ...run, runner_id: 'someone-else' }),
    announce: async () => run,
    cancel: async () => run,
  });
  await screen.findByRole('heading', { name: run.title });
  expect(screen.queryByRole('region', { name: 'Shopping list' })).toBeNull();
});

test('keeps the list visible while a closing-time change is saved', async () => {
  const changeDeadline = vi.fn(async () => ({ ...run, revision: 2 }));
  const load = vi
    .fn<RunActions['load']>()
    .mockResolvedValue({ ...run, shopping: [submittedGroup] });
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
  await user.type(screen.getByLabelText('Minutes from now (1–180)'), '20');
  await user.click(screen.getByRole('button', { name: 'Save closing time' }));
  await waitFor(() => expect(changeDeadline).toHaveBeenCalled());
  expect(await screen.findByText('2 × Espresso · blend')).toBeVisible();
});
