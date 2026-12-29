import { VisitDrafts } from '@/runs/VisitDrafts/VisitDrafts';
import {
  act,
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
      'run_changed',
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

const shoppingLine: ShoppingGroup = {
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
};
const shoppingRun: OfficeRun = {
  ...run,
  status: 'shopping',
  revision: 3,
  shopping: [shoppingLine],
};
const unavailableLabel =
  'Unavailable quantity for Espresso requested by Colleague';

test('shows the editable shopping list and Everything collected on the postcard without a separate screen link', async () => {
  renderPanel({
    load: async () => shoppingRun,
    announce: async () => run,
    cancel: async () => run,
  });
  const list = await screen.findByRole('region', { name: 'Shopping list' });
  expect(screen.queryByRole('link', { name: 'Runner’s list' })).toBeNull();
  expect(
    within(list).getAllByText(/0 unavailable · 2 to collect/)[0],
  ).toBeVisible();
  const collect = screen.getByRole('button', { name: 'Everything collected' });
  expect(
    list.compareDocumentPosition(collect) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test('administrators who are not the runner get no shopping actions', async () => {
  render(
    <RunsPanel
      accountId="admin"
      administrator
      actions={{
        load: async () => ({ ...shoppingRun, shopping: undefined }),
        announce: async () => run,
        cancel: async () => run,
        history: async () => ({ runs: [], next_cursor: null }),
        detail: async () => ({ run, shopping: null, requests: [] }),
        changeDeadline: async () => run,
        close: async () => run,
        collect: async () => run,
        setUnavailable: async () => run,
      }}
    />,
  );
  await screen.findByText('Shopping', { exact: true });
  expect(
    screen.queryByRole('button', { name: 'Everything collected' }),
  ).toBeNull();
  expect(screen.queryByRole('region', { name: 'Shopping list' })).toBeNull();
});

test('keeps unavailable drafts across refreshes, discards them and saves against the authoritative revision', async () => {
  let current = shoppingRun;
  const setUnavailable = vi.fn(async () => {
    current = { ...current, revision: 4 };
    return current;
  });
  const user = userEvent.setup();
  render(
    <VisitDrafts>
      <RunsPanel
        accountId="account-1"
        administrator={false}
        actions={{
          load: async () => current,
          announce: async () => run,
          cancel: async () => run,
          history: async () => ({ runs: [], next_cursor: null }),
          detail: async () => ({ run, shopping: null, requests: [] }),
          changeDeadline: async () => run,
          close: async () => run,
          collect: async () => run,
          setUnavailable,
        }}
      />
    </VisitDrafts>,
  );
  await user.click(await screen.findByText('2 × Espresso · blend'));
  const input = screen.getByRole('spinbutton', { name: unavailableLabel });
  fireEvent.change(input, { target: { value: '3' } });
  expect(
    screen.getByRole('button', {
      name: 'Save unavailable quantity for Espresso requested by Colleague',
    }),
  ).toBeDisabled();
  fireEvent.change(input, { target: { value: '1' } });
  current = { ...current, revision: 4 };
  fireEvent.focus(window);
  await waitFor(() => expect(window.location.search).toBe(''));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(
    screen.getByRole('spinbutton', { name: unavailableLabel }),
  ).toHaveValue(1);
  await user.click(
    screen.getByRole('button', {
      name: 'Discard unavailable quantity changes',
    }),
  );
  expect(
    screen.getByRole('spinbutton', { name: unavailableLabel }),
  ).toHaveValue(0);
  fireEvent.change(screen.getByRole('spinbutton', { name: unavailableLabel }), {
    target: { value: '1' },
  });
  await user.click(
    screen.getByRole('button', {
      name: 'Save unavailable quantity for Espresso requested by Colleague',
    }),
  );
  await screen.findByText('Unavailable quantity saved.');
  expect(setUnavailable).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'run-1', revision: 4 }),
    'request',
    'line',
    1,
  );
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(false);
});

test('a failed collection never appears successful and stays retryable', async () => {
  const collect = vi.fn().mockRejectedValue(new Error('offline'));
  renderPanel({
    load: async () => shoppingRun,
    announce: async () => run,
    cancel: async () => run,
    collect,
  });
  await userEvent.click(
    await screen.findByRole('button', { name: 'Everything collected' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not update the run',
  );
  expect(screen.queryByText('Run collected.')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Everything collected' }),
  ).toBeEnabled();
});

test.each([
  {
    shows: 'the server reason for a rejected value',
    problem: new ApiError(
      422,
      'Unavailable quantity cannot exceed the requested quantity.',
      'unavailable_quantity_too_high',
    ),
    text: 'Unavailable quantity cannot exceed the requested quantity.',
  },
  {
    shows: 'the server reason for another conflict',
    problem: new ApiError(
      409,
      'This run has already ended. Refresh to see the latest state.',
      'run_ended',
    ),
    text: 'This run has already ended. Refresh to see the latest state.',
  },
  {
    shows: 'the connection message without a code',
    problem: new ApiError(409, 'Could not reach the office. Try again.'),
    text: 'Could not update the run. Check your connection and try again.',
  },
])('a rejected run action shows $shows', async ({ problem, text }) => {
  renderPanel({
    load: async () => run,
    announce: async () => run,
    cancel: async () => run,
    close: async () => {
      throw problem;
    },
  });
  await userEvent.click(
    await screen.findByRole('button', { name: 'Close requests now' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(text);
  expect(screen.queryByText('Requests closed.')).toBeNull();
});

test('collection opens the run summary and closing early stays on the postcard', async () => {
  window.history.replaceState({}, '', '/runs');
  const collect = vi.fn(async () => ({
    ...shoppingRun,
    status: 'collected' as const,
    ended_at: '2026-11-23T10:00:00Z',
  }));
  const close = vi.fn(async () => shoppingRun);
  let active: OfficeRun = { ...run, shopping: [] };
  renderPanel({
    load: async () => active,
    announce: async () => run,
    cancel: async () => run,
    close,
    collect,
  });
  const closeButton = await screen.findByRole('button', {
    name: 'Close requests now',
  });
  active = shoppingRun;
  await userEvent.click(closeButton);
  expect(close).toHaveBeenCalled();
  expect(window.location.pathname).toBe('/runs');
  await userEvent.click(
    await screen.findByRole('button', { name: 'Everything collected' }),
  );
  await waitFor(() => expect(window.location.pathname).toBe('/runs/run-1'));
  window.history.replaceState({}, '', '/');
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

test('the request link follows the current run and expires before the next poll', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-23T09:14:59.900Z'));
  try {
    const load = vi
      .fn<RunActions['load']>()
      .mockResolvedValueOnce(run)
      .mockResolvedValueOnce({ ...run, id: 'replacement' })
      .mockResolvedValue({ ...run, id: 'replacement', status: 'shopping' });
    await act(async () => {
      renderPanel({
        load,
        announce: vi.fn(),
        cancel: vi.fn(),
        requests: () => ({
          load: async () => null,
          menus: async () => [],
          submit: vi.fn(),
          edit: vi.fn(),
          withdraw: vi.fn(),
        }),
      });
    });
    expect(screen.getByRole('link', { name: 'Choose items' })).toHaveAttribute(
      'href',
      '/runs/run-1/request',
    );
    await act(async () => {
      fireEvent(window, new Event('focus'));
    });
    expect(screen.getByRole('link', { name: 'Choose items' })).toHaveAttribute(
      'href',
      '/runs/replacement/request',
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(screen.getByText('Closing now')).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4900);
    });
    expect(
      screen.getByText('Requests are closed. The runner is shopping.'),
    ).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
