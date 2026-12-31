import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { RequestScreen } from '@/requests/RequestScreen/RequestScreen';
import { VisitDrafts } from '@/runs/VisitDrafts/VisitDrafts';
import {
  ApiError,
  type MenuItem,
  type OfficeRun,
  type RequestSummary,
  type ShopMenu,
} from '@/shared/api/api';
import type { RunActions } from '@/runs/RunsPanel/RunsPanel';

const run: OfficeRun = {
  id: 'original',
  runner_id: 'runner',
  runner_name: 'Runner',
  title: 'Original run',
  status: 'accepting',
  created_at: '2026-01-01T10:00:00Z',
  closes_at: '2099-01-01T10:15:00Z',
  duration_minutes: 15,
  revision: 1,
  ended_at: null,
  cancelled_reason: null,
};
const saved: RequestSummary = {
  id: 'request',
  revision: 1,
  estimated_total: '120.00',
  lines: [
    {
      id: 'line',
      item_id: 'coffee',
      shop: 'coffee',
      name: 'Original coffee',
      quantity: 1,
      unit_price: '120.00',
      coffee_choice: 'blend',
      note: '',
      unavailable: false,
      unavailable_quantity: 0,
    },
  ],
};
function fixture() {
  const detail = vi
    .fn()
    .mockResolvedValue({ run, requests: null, shopping: null });
  const load = vi.fn().mockResolvedValue({ ...run, id: 'new-active' });
  const edit = vi.fn().mockResolvedValue(saved);
  const actions: RunActions = {
    load,
    detail,
    history: vi.fn(),
    announce: vi.fn(),
    close: vi.fn(),
    changeDeadline: vi.fn(),
    cancel: vi.fn(),
    collect: vi.fn(),
    setUnavailable: vi.fn(),
    requests: vi.fn(() => ({
      menus: async () => [],
      load: async () => saved,
      submit: vi.fn(),
      edit,
      withdraw: vi.fn(),
    })),
  };
  return { actions, detail, load, edit };
}

it('keeps the original run and visibly preserves edits after cancellation and a new active run', async () => {
  const { actions, detail, load, edit } = fixture();
  render(
    <VisitDrafts>
      <RequestScreen
        id="original"
        editing
        actions={actions}
        onSaved={vi.fn()}
      />
    </VisitDrafts>,
  );
  const user = userEvent.setup();
  await user.type(
    await screen.findByLabelText('Note for line 1'),
    'My blocked draft',
  );
  detail.mockResolvedValue({
    run: { ...run, status: 'cancelled', cancelled_reason: 'Plans changed' },
    requests: [],
    shopping: null,
  });
  fireEvent.focus(window);
  expect(await screen.findByText('Cancelled')).toBeVisible();
  expect(screen.getByText('My blocked draft')).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'View authoritative run state' }),
  ).toHaveAttribute('href', '/runs/original');
  expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  expect(edit).not.toHaveBeenCalled();
  expect(load).not.toHaveBeenCalled();
  expect(detail).toHaveBeenLastCalledWith('original');
});

it('stops protected request display when authoritative access is lost', async () => {
  const { actions, detail } = fixture();
  render(
    <RequestScreen id="original" editing actions={actions} onSaved={vi.fn()} />,
  );
  expect(await screen.findByLabelText('Note for line 1')).toBeVisible();
  detail.mockRejectedValue(
    new ApiError(
      403,
      'Your office access is no longer available.',
      'office_access_ended',
    ),
  );
  fireEvent.focus(window);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Your office access is no longer available.',
  );
  expect(screen.queryByText(/Original coffee/)).toBeNull();
});

it('ignores a slower accepting response after a newer cancellation response', async () => {
  const { actions, detail } = fixture();
  render(
    <RequestScreen id="original" editing actions={actions} onSaved={vi.fn()} />,
  );
  await screen.findByLabelText('Note for line 1');
  let finish: (value: {
    run: OfficeRun;
    requests: null;
    shopping: null;
  }) => void = () => {};
  detail
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue({
      run: { ...run, status: 'cancelled' },
      requests: [],
      shopping: null,
    });
  fireEvent.focus(window);
  fireEvent.focus(window);
  expect(await screen.findByText('Cancelled')).toBeVisible();
  await act(async () => {
    finish({ run, requests: null, shopping: null });
  });
  expect(screen.getByText('Cancelled')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
});

it('locks an open editor at its closing deadline without waiting for the next run poll', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2099-01-01T10:14:59Z'));
  try {
    const { actions, edit } = fixture();
    await act(async () => {
      render(
        <RequestScreen
          id="original"
          editing
          actions={actions}
          onSaved={vi.fn()}
        />,
      );
    });
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1001);
    });
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.getByText(/Your unsaved draft is preserved/)).toBeVisible();
    expect(edit).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

const coffee = {
  id: 'coffee',
  name: 'Espresso',
  kind: 'coffee' as const,
  price: null,
  specialty_price: '180.00',
  blend_price: '130.00',
  position: 0,
  available: true,
  retired: false,
};
function cards(
  editing = false,
  menus: ShopMenu[] = [
    {
      id: 'coffee',
      name: 'Coffee shop',
      items: [coffee, { ...coffee, id: 'second', name: 'Latte' }],
    },
  ],
  request: RequestSummary = saved,
) {
  const { actions, detail } = fixture();
  detail.mockResolvedValue({
    run: { ...run, request_cards: true },
    requests: null,
    shopping: null,
  });
  let current = menus;
  const listeners = new Set<() => void>();
  const requests = {
    menus: async () => current,
    watchMenus: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    load: vi.fn(async () => (editing ? request : null)),
    submit: vi.fn(),
    edit: vi.fn(),
    withdraw: vi.fn(),
  };
  actions.requests = vi.fn(() => requests);
  const grid = (
    <RequestScreen
      id={run.id}
      editing={editing}
      actions={actions}
      onSaved={vi.fn()}
    />
  );
  const view = render(<VisitDrafts>{grid}</VisitDrafts>);
  return {
    ...requests,
    detail,
    publish: async (next: ShopMenu[]) => {
      current = next;
      await act(async () => listeners.forEach((listener) => listener()));
    },
    leave: () => view.rerender(<VisitDrafts>Home</VisitDrafts>),
    back: () => view.rerender(<VisitDrafts>{grid}</VisitDrafts>),
  };
}
it('keeps a run announced before rollout on its note and save controls after reloads', async () => {
  for (const flag of [false, undefined]) {
    const { actions, detail } = fixture();
    detail.mockResolvedValue({
      run: { ...run, request_cards: flag },
      requests: null,
      shopping: null,
    });
    const view = render(
      <RequestScreen
        id="original"
        editing
        actions={actions}
        onSaved={vi.fn()}
      />,
    );
    expect(await screen.findByLabelText('Note for line 1')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    view.unmount();
  }
});

it('shows a run announced after rollout as one grid without notes, drafts or a save step', async () => {
  cards(true);
  expect(
    await screen.findByRole('button', {
      name: 'Request Espresso Specialty for 180.00 RSD',
    }),
  ).toBeVisible();
  expect(screen.queryByLabelText(/Note for line/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Submit request' })).toBeNull();
});

it('switches one coffee without ordering and shows the saved Blend price and count', async () => {
  const requests = cards(true);
  expect(
    await screen.findByRole('button', {
      name: 'Request Espresso Specialty for 180.00 RSD',
    }),
  ).toBeEnabled();
  expect(
    screen.getByRole('button', { name: 'Remove Espresso Specialty' }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Espresso Blend' }));
  expect(
    screen.getByRole('button', {
      name: 'Request Espresso Blend for 120.00 RSD',
    }),
  ).toBeEnabled();
  expect(screen.getByLabelText('Espresso Blend quantity')).toHaveTextContent(
    '1',
  );
  expect(
    screen.getByRole('button', {
      name: 'Request Latte Specialty for 180.00 RSD',
    }),
  ).toBeEnabled();
  expect(requests.edit).not.toHaveBeenCalled();
});

it('keeps focus, pending quantities and the intended item when a live reorder moves cards', async () => {
  const user = userEvent.setup();
  const { publish, submit } = cards();
  const add = await screen.findByRole('button', {
    name: 'Add Latte Specialty',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Latte Blend' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add Latte Blend' }));
  expect(screen.getByLabelText('Latte Blend quantity')).toHaveTextContent('1');
  await user.click(screen.getByRole('button', { name: 'Add Latte Blend' }));
  screen.getByRole('button', { name: 'Add Latte Blend' }).focus();
  const [first, second] = [coffee, { ...coffee, id: 'second', name: 'Latte' }];
  await publish([
    {
      id: 'coffee',
      name: 'Coffee shop',
      items: [
        { ...second, favourite_position: 0 },
        { ...first, name: 'Espresso doppio' },
      ],
    },
  ]);
  const cardNames = screen
    .getAllByRole('article')
    .map((card) => card.getAttribute('aria-label'));
  expect(cardNames).toEqual(['Latte', 'Espresso doppio']);
  expect(screen.getByLabelText('Latte Blend quantity')).toHaveTextContent('2');
  expect(screen.getByRole('button', { name: 'Add Latte Blend' })).toHaveFocus();
  expect(add).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Add Latte Blend' }));
  expect(screen.getByLabelText('Latte Blend quantity')).toHaveTextContent('3');
  expect(
    screen.getByLabelText('Espresso doppio Specialty quantity'),
  ).toHaveTextContent('0');
  await vi.waitFor(() => expect(submit).toHaveBeenCalled());
  expect(submit).toHaveBeenCalledWith([
    { item_id: 'second', quantity: 3, coffee_choice: 'blend', note: '' },
  ]);
});

it('keeps a retired saved line removable at its saved price and the filter active after a live change', async () => {
  const { publish, edit, withdraw } = cards(true);
  await screen.findByRole('button', { name: 'Espresso Blend' });
  fireEvent.click(screen.getByRole('button', { name: 'Coffee shop' }));
  await publish([
    {
      id: 'coffee',
      name: 'Coffee shop',
      items: [
        { ...coffee, retired: true },
        { ...coffee, id: 'second', name: 'Latte' },
      ],
    },
  ]);
  expect(screen.getByRole('button', { name: 'Coffee shop' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(screen.queryByLabelText('Espresso')).toBeNull();
  expect(
    screen.getByText(/1 × Original coffee Blend · 120.00 RSD/),
  ).toBeVisible();
  expect(edit).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Remove Original coffee Blend' }),
  );
  await vi.waitFor(() => expect(withdraw).toHaveBeenCalledWith(saved));
});

it('stops listening for menu changes when the grid closes', async () => {
  const { leave } = cards();
  await screen.findByRole('button', { name: 'Add Latte Specialty' });
  leave();
  expect(screen.queryByRole('article')).toBeNull();
});

it('submits the first tap and edits the confirmed line using its identity and price', async () => {
  const { submit, edit } = cards();
  const line = {
    ...saved.lines[0],
    name: 'Espresso',
    coffee_choice: 'specialty',
    unit_price: '190.00',
  };
  const confirmed = { ...saved, lines: [line], estimated_total: '190.00' };
  let accept!: (value: typeof confirmed) => void;
  submit.mockReturnValue(
    new Promise((resolve) => {
      accept = resolve;
    }),
  );
  edit.mockResolvedValue({
    ...confirmed,
    revision: 2,
    lines: [{ ...line, quantity: 2 }],
    estimated_total: '380.00',
  });
  fireEvent.click(
    await screen.findByRole('button', { name: /Request Espresso Specialty/ }),
  );
  expect(screen.getByText('Saving')).toBeVisible();
  expect(screen.getByText('Estimated total: 180.00 RSD')).toBeVisible();
  await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  expect(submit).toHaveBeenCalledWith([
    { item_id: 'coffee', quantity: 1, coffee_choice: 'specialty', note: '' },
  ]);
  accept(confirmed);
  expect(await screen.findByText('Sent')).toBeVisible();
  expect(screen.getByText('Estimated total: 190.00 RSD')).toBeVisible();
  fireEvent.click(
    screen.getByRole('button', { name: 'Add Espresso Specialty' }),
  );
  await vi.waitFor(() => expect(edit).toHaveBeenCalledTimes(1));
  expect(edit).toHaveBeenCalledWith(confirmed, [
    { line_id: 'line', quantity: 2, note: '' },
  ]);
  expect(await screen.findByText('Sent')).toBeVisible();
  expect(screen.getByText('Estimated total: 380.00 RSD')).toBeVisible();
});

it('withdraws the final line, then rolls back an unsuccessful resubmission', async () => {
  const { withdraw, submit, load } = cards(true);
  submit.mockRejectedValue(new Error('Failed'));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Espresso Blend' }),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Remove Espresso Blend' }),
  );
  await vi.waitFor(() => expect(withdraw).toHaveBeenCalledWith(saved));
  expect(await screen.findByText('Request withdrawn')).toBeVisible();
  load.mockResolvedValue(null);
  fireEvent.click(screen.getByRole('button', { name: 'Add Espresso Blend' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Some changes were not saved',
  );
  expect(screen.queryByText('Sent')).toBeNull();
  expect(screen.getByLabelText('Espresso Blend quantity')).toHaveTextContent(
    '0',
  );
});

afterEach(() => {
  vi.useRealTimers();
});
async function advance(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}
function tap(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}
async function timedCards() {
  vi.useFakeTimers();
  let requests!: ReturnType<typeof cards>;
  await act(async () => {
    requests = cards();
  });
  return requests;
}
it('shares a trailing 300 ms delay across cards and displays the entire pending request', async () => {
  const { submit } = await timedCards();
  submit.mockReturnValue(new Promise(() => {}));
  tap('Add Espresso Specialty');
  await advance(299);
  tap('Add Latte Specialty');
  await advance(299);
  expect(submit).not.toHaveBeenCalled();
  expect(screen.getByText('Saving')).toBeVisible();
  expect(screen.getByText('Estimated total: 360.00 RSD')).toBeVisible();
  await advance(1);
  expect(submit).toHaveBeenCalledExactlyOnceWith([
    { item_id: 'coffee', quantity: 1, coffee_choice: 'specialty', note: '' },
    { item_id: 'second', quantity: 1, coffee_choice: 'specialty', note: '' },
  ]);
});
it('cancels a first submission when its last item disappears', async () => {
  const { submit } = await timedCards();
  tap('Add Espresso Specialty');
  tap('Remove Espresso Specialty');
  await advance(300);
  expect(submit).not.toHaveBeenCalled();
  expect(screen.queryByText('Saving')).toBeNull();
});
it('keeps newer taps during refresh and serializes them against the returned line and revision', async () => {
  const { submit, edit } = await timedCards();
  const first = deferred();
  const second = deferred();
  submit.mockReturnValue(first.promise);
  edit.mockReturnValue(second.promise);
  tap('Espresso Blend');
  tap('Add Espresso Blend');
  await advance(300);
  tap('Add Espresso Blend');
  await act(async () => {
    fireEvent.focus(window);
  });
  await advance(300);
  expect(submit).toHaveBeenCalledTimes(1);
  expect(edit).not.toHaveBeenCalled();
  await act(async () => first.resolve(saved));
  expect(screen.getByText('Saving')).toBeVisible();
  expect(screen.getByLabelText('Espresso Blend quantity')).toHaveTextContent(
    '2',
  );
  expect(screen.getByText('Estimated total: 240.00 RSD')).toBeVisible();
  expect(edit).toHaveBeenCalledExactlyOnceWith(saved, [
    { line_id: 'line', quantity: 2, note: '' },
  ]);
  await act(async () =>
    second.resolve({
      ...saved,
      revision: 2,
      lines: [{ ...saved.lines[0], quantity: 2 }],
    }),
  );
  expect(screen.getByText('Sent')).toBeVisible();
});
function deferred() {
  let resolve!: (value: typeof saved) => void;
  const promise = new Promise<typeof saved>((accept) => {
    resolve = accept;
  });
  return { promise, resolve };
}
it('sends on navigation and shows a late failure when returning to the run', async () => {
  const { submit, leave, back } = await timedCards();
  submit.mockRejectedValue(new Error('Network error'));
  tap('Add Espresso Specialty');
  leave();
  expect(submit).toHaveBeenCalledTimes(1);
  await advance(1);
  await act(async () => back());
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Some changes were not saved',
  );
});
it('flushes when a revised deadline reaches five seconds and sends subsequent taps immediately', async () => {
  const { submit, edit, detail } = await timedCards();
  submit.mockResolvedValue(saved);
  edit.mockReturnValue(new Promise(() => {}));
  tap('Espresso Blend');
  tap('Add Espresso Blend');
  detail.mockResolvedValue({
    run: {
      ...run,
      request_cards: true,
      closes_at: new Date(Date.now() + 5100).toISOString(),
    },
    requests: null,
    shopping: null,
  });
  await act(async () => {
    fireEvent.focus(window);
  });
  await advance(99);
  expect(submit).not.toHaveBeenCalled();
  await advance(1);
  expect(submit).toHaveBeenCalledTimes(1);
  tap('Add Espresso Blend');
  expect(edit).toHaveBeenCalledTimes(1);
});
it('keeps the original trailing delay when closing moves later', async () => {
  const { submit, detail } = await timedCards();
  submit.mockReturnValue(new Promise(() => {}));
  tap('Add Espresso Specialty');
  await advance(200);
  detail.mockResolvedValue({
    run: {
      ...run,
      request_cards: true,
      closes_at: new Date(Date.now() + 20000).toISOString(),
    },
    requests: null,
    shopping: null,
  });
  await act(async () => {
    fireEvent.focus(window);
  });
  await advance(100);
  expect(submit).toHaveBeenCalledTimes(1);
});
it('sends a pending change even when the browser clock is past closing and lets the server decide', async () => {
  const { submit, detail } = await timedCards();
  submit.mockRejectedValue(
    new ApiError(409, 'Requests are closed for this run.', 'requests_closed'),
  );
  tap('Add Espresso Specialty');
  detail.mockResolvedValue({
    run: {
      ...run,
      request_cards: true,
      closes_at: new Date(Date.now() - 1000).toISOString(),
    },
    requests: null,
    shopping: null,
  });
  await act(async () => {
    fireEvent.focus(window);
  });
  await advance(0);
  expect(submit).toHaveBeenCalledTimes(1);
});

const pastry = { ...coffee, kind: 'other' as const, price: '100.00' };
function shops(coffees: number, pastries: number, extra = {}): ShopMenu[] {
  const make = (
    shop: string,
    count: number,
    base: Omit<MenuItem, 'id' | 'name' | 'position'>,
  ) => ({
    id: shop,
    name: shop,
    items: Array.from({ length: count }, (_, position) => ({
      ...base,
      ...extra,
      id: `${shop}-${position + 1}`,
      name: `${shop === 'coffee' ? 'Coffee' : 'Pastry'} ${position + 1}`,
      position,
    })),
  });
  return [make('coffee', coffees, coffee), make('bakery', pastries, pastry)];
}
const names = () =>
  screen.getAllByRole('article').map((card) => card.getAttribute('aria-label'));

it('shows six items first, filters by shop and loads every remaining match once', async () => {
  cards(false, shops(5, 5));
  await screen.findByRole('article', { name: 'Coffee 1' });
  expect(names()).toEqual([
    'Coffee 1',
    'Pastry 1',
    'Coffee 2',
    'Pastry 2',
    'Coffee 3',
    'Pastry 3',
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  expect(names()).toHaveLength(10);
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Bakery' }));
  expect(names()).toHaveLength(5);
  fireEvent.click(screen.getByRole('button', { name: 'All' }));
  expect(names()).toHaveLength(10);
});

it('limits a filtered shop to six items until Load more', async () => {
  cards(false, shops(7, 1));
  await screen.findByRole('article', { name: 'Coffee 1' });
  fireEvent.click(screen.getByRole('button', { name: 'Coffee shop' }));
  expect(names()).toHaveLength(6);
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  expect(names()).toHaveLength(7);
});

it('hides Load more when everything fits and explains an empty menu', async () => {
  cards(false, shops(2, 1));
  await screen.findByRole('article', { name: 'Coffee 1' });
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  cleanup();
  cards(false, shops(2, 1, { available: false }));
  expect(await screen.findByText('No items available.')).toBeVisible();
});

it('keeps quantities and the estimate through filtering and expanding', async () => {
  cards(false, shops(5, 5));
  fireEvent.click(await screen.findByLabelText('Add Pastry 3'));
  fireEvent.click(screen.getByRole('button', { name: 'Coffee shop' }));
  expect(screen.queryByLabelText('Add Pastry 3')).toBeNull();
  expect(screen.getByText(/1 × Pastry 3/)).toBeVisible();
  expect(screen.getByText('Estimated total: 100.00 RSD')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'All' }));
  expect(screen.getByLabelText('Pastry 3 quantity')).toHaveTextContent('1');
});

it('lets a saved item that became unavailable be reduced or removed but not increased', async () => {
  const gone = {
    ...saved,
    estimated_total: '300.00',
    lines: [
      {
        ...saved.lines[0],
        item_id: 'gone',
        name: 'Retired pie',
        coffee_choice: null,
        quantity: 3,
        unit_price: '100.00',
        unavailable: true,
      },
    ],
  };
  const requests = cards(true, shops(1, 0), gone);
  await screen.findByRole('article', { name: 'Coffee 1' });
  expect(screen.getByText(/3 × Retired pie · 100.00 RSD/)).toBeVisible();
  expect(screen.queryByLabelText('Add Retired pie')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Remove Retired pie' }));
  expect(screen.getByText(/2 × Retired pie/)).toBeVisible();
  expect(screen.getByText('Estimated total: 200.00 RSD')).toBeVisible();
  expect(requests.edit).not.toHaveBeenCalled();
});

const recoveryTitle = 'Some changes were not saved';
function twice(requests: ReturnType<typeof cards>) {
  fireEvent.click(screen.getByRole('button', { name: 'Add Espresso Blend' }));
  return vi.waitFor(() => expect(requests.edit).toHaveBeenCalledTimes(1));
}
it('acknowledges a lost response once without repeating the save', async () => {
  const requests = cards(true);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Espresso Blend' }),
  );
  const accepted = {
    ...saved,
    revision: 2,
    lines: [{ ...saved.lines[0], quantity: 2 }],
  };
  requests.edit.mockRejectedValue(new Error('Network error'));
  requests.load.mockResolvedValue(accepted);
  await twice(requests);
  expect(await screen.findByText('Sent')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(requests.edit).toHaveBeenCalledTimes(1);
});

it('shows confirmed quantities, lists unsaved differences and retries on the latest revision keeping another tab’s edits', async () => {
  const requests = cards(true);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Espresso Blend' }),
  );
  const other: RequestSummary['lines'][number] = {
    ...saved.lines[0],
    id: 'other',
    item_id: 'second',
    name: 'Latte',
    coffee_choice: 'specialty' as const,
  };
  const latest = {
    ...saved,
    revision: 3,
    lines: [saved.lines[0], other],
  };
  requests.edit.mockRejectedValueOnce(
    new ApiError(409, 'Changed', 'request_changed'),
  );
  requests.load.mockResolvedValue(latest);
  await twice(requests);
  expect(await screen.findByRole('alert')).toHaveTextContent(recoveryTitle);
  expect(screen.getByRole('alert')).toHaveTextContent(
    'you wanted 2, confirmed 1',
  );
  expect(screen.getByLabelText('Espresso Blend quantity')).toHaveTextContent(
    '1',
  );
  expect(screen.getByLabelText('Latte Specialty quantity')).toHaveTextContent(
    '1',
  );
  requests.edit.mockResolvedValue({ ...latest, revision: 4 });
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Sent')).toBeVisible();
  expect(requests.edit).toHaveBeenLastCalledWith(latest, [
    { line_id: 'line', quantity: 2, note: '' },
    { line_id: 'other', quantity: 1, note: '' },
  ]);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('shows Checking while confirmation is unavailable and never replays the tap', async () => {
  const requests = cards(true);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Espresso Blend' }),
  );
  requests.edit.mockRejectedValue(new Error('Network error'));
  requests.load.mockRejectedValue(new Error('Offline'));
  await twice(requests);
  expect(await screen.findByText('Checking')).toBeVisible();
  expect(screen.getByLabelText('Espresso Blend quantity')).toHaveTextContent(
    '2',
  );
  requests.load.mockResolvedValue({
    ...saved,
    revision: 2,
    lines: [{ ...saved.lines[0], quantity: 2 }],
  });
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
  expect(await screen.findByText('Sent')).toBeVisible();
  expect(requests.edit).toHaveBeenCalledTimes(1);
});

it('stops retries when the server reports the run closed and names the missed change', async () => {
  const requests = cards(true);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Espresso Blend' }),
  );
  requests.edit.mockRejectedValue(
    new ApiError(409, 'Requests are closed for this run.', 'requests_closed'),
  );
  await twice(requests);
  expect(await screen.findByRole('alert')).toHaveTextContent('missed closing');
  expect(screen.getByRole('alert')).toHaveTextContent(
    'you wanted 2, confirmed 1',
  );
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Add Espresso Blend' }),
  ).toBeDisabled();
});

it('keeps a failure visible after leaving and returning', async () => {
  const requests = cards(true);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Espresso Blend' }),
  );
  requests.edit.mockRejectedValue(
    new ApiError(422, 'Rejected', 'saved_line_invalid'),
  );
  await twice(requests);
  expect(await screen.findByRole('alert')).toHaveTextContent('you wanted 2');
  requests.leave();
  requests.back();
  expect(await screen.findByRole('alert')).toHaveTextContent('you wanted 2');
});

function undo() {
  fireEvent.click(screen.getByRole('button', { name: /^Undo/ }));
}
it('undoes only the last of three rapid additions in one combined save', async () => {
  const { submit } = await timedCards();
  submit.mockReturnValue(new Promise(() => {}));
  tap('Add Espresso Specialty');
  tap('Add Espresso Specialty');
  tap('Add Espresso Specialty');
  undo();
  expect(
    screen.getByLabelText('Espresso Specialty quantity'),
  ).toHaveTextContent('2');
  await advance(300);
  expect(submit).toHaveBeenCalledExactlyOnceWith([
    { item_id: 'coffee', quantity: 2, coffee_choice: 'specialty', note: '' },
  ]);
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
});
it('skips the write when undo returns to the confirmed request and keeps coffee choices apart', async () => {
  const { edit } = await timedCards();
  tap('Add Espresso Specialty');
  tap('Espresso Blend');
  tap('Add Espresso Blend');
  undo();
  tap('Add Espresso Blend');
  undo();
  expect(screen.getByLabelText('Espresso Blend quantity')).toHaveTextContent(
    '0',
  );
  tap('Espresso Specialty');
  expect(
    screen.getByLabelText('Espresso Specialty quantity'),
  ).toHaveTextContent('1');
  await advance(300);
  expect(edit).not.toHaveBeenCalled();
});
it('keeps an undo made during a save and acknowledges the confirmed result without another write', async () => {
  const { submit, edit } = await timedCards();
  const first = deferred();
  submit.mockReturnValue(first.promise);
  tap('Espresso Blend');
  tap('Add Espresso Blend');
  await advance(300);
  tap('Add Espresso Blend');
  undo();
  await act(async () => first.resolve(saved));
  expect(edit).not.toHaveBeenCalled();
  expect(screen.getByText('Sent')).toBeVisible();
  expect(screen.getByLabelText('Espresso Blend quantity')).toHaveTextContent(
    '1',
  );
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
});
it('does not bring back an undo action when a late response arrives', async () => {
  const { submit } = await timedCards();
  const first = deferred();
  submit.mockReturnValue(first.promise);
  tap('Espresso Blend');
  tap('Add Espresso Blend');
  tap('Add Espresso Blend');
  await advance(300);
  undo();
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  await act(async () =>
    first.resolve({ ...saved, lines: [{ ...saved.lines[0], quantity: 2 }] }),
  );
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
});
it('sends the correction against the confirmed state after a save', async () => {
  const { edit } = cards(true);
  const confirmed = {
    ...saved,
    revision: 2,
    lines: [{ ...saved.lines[0], quantity: 2 }],
  };
  edit.mockResolvedValueOnce(confirmed).mockResolvedValueOnce(saved);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Espresso Blend' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add Espresso Blend' }));
  expect(await screen.findByText('Sent')).toBeVisible();
  undo();
  await vi.waitFor(() => expect(edit).toHaveBeenCalledTimes(2));
  expect(edit).toHaveBeenLastCalledWith(confirmed, [
    { line_id: 'line', quantity: 1, note: '' },
  ]);
});
it('restores one item with a new request after a confirmed withdrawal and replaces the target on the next tap', async () => {
  const { withdraw, submit } = cards(true);
  submit.mockResolvedValue(saved);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Espresso Blend' }),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Remove Espresso Blend' }),
  );
  expect(await screen.findByText('Request withdrawn')).toBeVisible();
  expect(withdraw).toHaveBeenCalledTimes(1);
  undo();
  await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  expect(submit).toHaveBeenCalledWith([
    { item_id: 'coffee', quantity: 1, coffee_choice: 'blend', note: '' },
  ]);
  expect(await screen.findByText('Sent')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
});
it('clears undo when a save fails', async () => {
  const { submit } = await timedCards();
  submit.mockRejectedValue(new Error('Failed'));
  tap('Add Espresso Specialty');
  expect(screen.getByRole('button', { name: /^Undo/ })).toBeVisible();
  await advance(300);
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Some changes were not saved',
  );
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
});
it('clears undo when the run is cancelled', async () => {
  const { submit, detail } = await timedCards();
  submit.mockReturnValue(new Promise(() => {}));
  tap('Add Espresso Specialty');
  detail.mockResolvedValue({
    run: { ...run, status: 'cancelled', request_cards: true },
    requests: [],
    shopping: null,
  });
  await act(async () => {
    fireEvent.focus(window);
  });
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
});
