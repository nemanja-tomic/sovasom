import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import {
  RequestPanel,
  type RequestActions,
} from '@/requests/RequestPanel/RequestPanel';
import { VisitDrafts } from '@/runs/VisitDrafts/VisitDrafts';
import { ApiError, type RequestSummary } from '@/shared/api/api';

const saved: RequestSummary = {
  id: 'request',
  revision: 1,
  lines: [
    {
      id: 'line',
      item_id: 'coffee',
      name: 'Original coffee',
      shop: 'coffee',
      quantity: 2,
      unit_price: '180.00',
      coffee_choice: 'specialty',
      note: '',
      unavailable_quantity: 1,
      unavailable: true,
    },
  ],
  estimated_total: '360.00',
};

const editingActions: RequestActions = {
  menus: async () => [],
  load: async () => saved,
  submit: vi.fn(),
  edit: vi.fn(),
  withdraw: vi.fn(),
};

it('shows the original request quantity beside its unavailable outcome', async () => {
  render(<RequestPanel locked actions={editingActions} />);
  expect(await screen.findByText('1 unavailable of 2 requested')).toBeVisible();
  expect(screen.getByText(/2 × Original coffee/)).toBeVisible();
});

it('keeps draft lines separate and submits choices and notes', async () => {
  const submit = vi.fn().mockResolvedValue({
    id: 'request',
    lines: [
      {
        name: 'Coffee',
        shop: 'coffee',
        quantity: 1,
        unit_price: '180.00',
        coffee_choice: 'specialty',
        note: 'No sugar',
      },
    ],
    estimated_total: '180.00',
  });
  render(
    <RequestPanel
      locked={false}
      actions={{
        ...editingActions,
        menus: async () => [
          {
            id: 'coffee',
            name: 'Coffee shop',
            items: [
              {
                id: 'coffee',
                name: 'Coffee',
                kind: 'coffee',
                price: null,
                blend_price: '120.00',
                specialty_price: '180.00',
                available: true,
                retired: false,
                position: 0,
              },
            ],
          },
        ],
        load: async () => null,
        submit,
      }}
    />,
  );
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Note'), 'No sugar');
  await user.click(screen.getByRole('button', { name: 'Add line' }));
  expect(submit).not.toHaveBeenCalled();
  expect(screen.getByText('Estimated total: 180.00 RSD')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Submit request' }));
  expect(submit).toHaveBeenCalledWith([
    {
      item_id: 'coffee',
      quantity: 1,
      coffee_choice: 'specialty',
      note: 'No sugar',
    },
  ]);
  expect(await screen.findByText('Submitted request')).toBeVisible();
});

it('refreshes the saved request after another tab wins submission', async () => {
  const load = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(saved);
  render(
    <RequestPanel
      locked={false}
      actions={{
        ...editingActions,
        menus: async () => [
          {
            id: 'coffee',
            name: 'Coffee shop',
            items: [
              {
                id: 'coffee',
                name: 'Coffee',
                kind: 'coffee',
                price: null,
                blend_price: '120.00',
                specialty_price: '180.00',
                available: true,
                retired: false,
                position: 0,
              },
            ],
          },
        ],
        load,
        submit: async () => {
          throw new Error('Already submitted');
        },
      }}
    />,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Add line' }));
  await user.click(screen.getByRole('button', { name: 'Submit request' }));
  expect(await screen.findByText('Latest saved request')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('Already submitted');
});

it('reduces a flagged line with its original price and saves the changed note', async () => {
  const edit = vi.fn().mockResolvedValue({
    ...saved,
    revision: 2,
    estimated_total: '180.00',
    lines: [{ ...saved.lines[0], quantity: 1, note: 'Bring a lid' }],
  });
  render(
    <RequestPanel
      mode="edit"
      locked={false}
      actions={{ ...editingActions, edit }}
    />,
  );
  const user = userEvent.setup();
  await screen.findByLabelText('Quantity for line 1');
  expect(
    screen.getByText(/Original coffee.*180.00 RSD.*Saved price/),
  ).toBeVisible();
  const quantity = screen.getByLabelText('Quantity for line 1');
  const save = screen.getByRole('button', { name: 'Save changes' });
  await user.clear(quantity);
  await user.type(quantity, '3');
  expect(save).toBeDisabled();
  await user.clear(quantity);
  await user.type(quantity, '1');
  await user.type(screen.getByLabelText('Note for line 1'), 'Bring a lid');
  expect(screen.getByText('Estimated total: 180.00 RSD')).toBeVisible();
  await user.click(save);
  expect(edit).toHaveBeenCalledWith(saved, [
    { line_id: 'line', quantity: 1, note: 'Bring a lid' },
  ]);
  expect(await screen.findByText('Bring a lid')).toBeVisible();
});

it('requires withdrawal confirmation and returns to an empty draft', async () => {
  const withdraw = vi.fn().mockResolvedValue(undefined);
  render(
    <RequestPanel locked={false} actions={{ ...editingActions, withdraw }} />,
  );
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole('button', { name: 'Withdraw request' }),
  );
  await user.click(screen.getByRole('button', { name: 'Keep request' }));
  expect(withdraw).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
  await user.click(screen.getByRole('button', { name: 'Confirm withdrawal' }));
  expect(withdraw).toHaveBeenCalledWith(saved);
  expect(await screen.findByText('Your request draft')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Submit request' })).toBeDisabled();
});

it('shows the latest saved request and locks controls after a closing conflict', async () => {
  const load = vi
    .fn()
    .mockResolvedValueOnce(saved)
    .mockResolvedValue({
      ...saved,
      revision: 2,
      lines: [{ ...saved.lines[0], note: 'Latest note' }],
    });
  render(
    <RequestPanel
      mode="edit"
      locked={false}
      actions={{
        ...editingActions,
        load,
        edit: async () => {
          throw new ApiError(
            409,
            'Requests are closed for this run.',
            'requests_closed',
          );
        },
      }}
    />,
  );
  const user = userEvent.setup();
  await screen.findByLabelText('Quantity for line 1');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(
    await screen.findByRole('region', { name: 'Latest saved request' }),
  ).toHaveTextContent('Latest note');
  expect(screen.getByRole('alert')).toHaveTextContent('Requests are closed');
  expect(screen.queryByRole('button', { name: 'Edit request' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Withdraw request' })).toBeNull();
});

it('locks on the closed code whatever the sentence says', async () => {
  const onConflict = vi.fn();
  render(
    <RequestPanel
      mode="edit"
      locked={false}
      onConflict={onConflict}
      actions={{
        ...editingActions,
        edit: async () => {
          throw new ApiError(409, 'Too late for this one.', 'requests_closed');
        },
      }}
    />,
  );
  const user = userEvent.setup();
  await screen.findByLabelText('Quantity for line 1');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Too late for this one.',
  );
  expect(screen.getByText('Requests are closed for this run.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  expect(onConflict).toHaveBeenCalledWith('Too late for this one.');
});

it('stays editable when a conflict has another code', async () => {
  render(
    <RequestPanel
      mode="edit"
      locked={false}
      actions={{
        ...editingActions,
        edit: async () => {
          throw new ApiError(
            409,
            'Requests are closed for this run.',
            'item_unavailable',
          );
        },
      }}
    />,
  );
  const user = userEvent.setup();
  await screen.findByLabelText('Quantity for line 1');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByRole('alert');
  expect(
    await screen.findByRole('button', { name: 'Save changes' }),
  ).toBeEnabled();
});

it('shows entry links without a request form on the overview', async () => {
  render(
    <RequestPanel
      locked={false}
      actions={{ ...editingActions, load: async () => null }}
      mode="summary"
      runId="run-one"
    />,
  );
  expect(
    await screen.findByRole('link', { name: 'Choose items' }),
  ).toHaveAttribute('href', '/runs/run-one/request');
  expect(screen.queryByRole('button', { name: 'Add line' })).toBeNull();
});

it('keeps unsaved editing work when navigating away, and displays it when the run closes', async () => {
  const user = userEvent.setup();
  const { rerender } = render(
    <VisitDrafts>
      <RequestPanel
        runId="original"
        mode="edit"
        locked={false}
        actions={editingActions}
      />
    </VisitDrafts>,
  );
  await user.type(
    await screen.findByLabelText('Note for line 1'),
    'My unsaved note',
  );
  rerender(
    <VisitDrafts>
      <p>Menus screen</p>
    </VisitDrafts>,
  );
  rerender(
    <VisitDrafts>
      <RequestPanel
        runId="original"
        mode="edit"
        locked
        actions={editingActions}
      />
    </VisitDrafts>,
  );
  expect(await screen.findByText('My unsaved note')).toBeVisible();
  expect(screen.getByText(/Your unsaved draft is preserved/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  expect(
    screen.getByRole('link', { name: 'View authoritative run state' }),
  ).toHaveAttribute('href', '/runs/original');
  await user.click(screen.getByRole('button', { name: 'Discard draft' }));
  expect(screen.queryByText('My unsaved note')).toBeNull();
});

it('keeps an unadded item note understandable when an edit becomes locked', async () => {
  const user = userEvent.setup();
  const { rerender } = render(
    <RequestPanel
      mode="edit"
      runId="run"
      locked={false}
      actions={editingActions}
    />,
  );
  await user.type(await screen.findByLabelText('Note'), 'Unadded pastry note');
  rerender(
    <RequestPanel mode="edit" runId="run" locked actions={editingActions} />,
  );
  expect(screen.getByText('Unadded pastry note')).toBeVisible();
});

it('preserves a choose-items draft when another tab submits before editing', async () => {
  const user = userEvent.setup();
  const { rerender } = render(
    <VisitDrafts>
      <RequestPanel
        mode="choose"
        runId="same"
        locked={false}
        actions={{
          ...editingActions,
          load: async () => null,
          menus: async () => [
            {
              id: 'bakery',
              name: 'Bakery',
              items: [
                {
                  id: 'pastry',
                  name: 'Draft pastry',
                  kind: 'other',
                  price: '100.00',
                  blend_price: null,
                  specialty_price: null,
                  available: true,
                  retired: false,
                  position: 0,
                },
              ],
            },
          ],
        }}
      />
    </VisitDrafts>,
  );
  await user.click(await screen.findByRole('button', { name: 'Add line' }));
  rerender(
    <VisitDrafts>
      <p>Overview</p>
    </VisitDrafts>,
  );
  rerender(
    <VisitDrafts>
      <RequestPanel
        mode="edit"
        runId="same"
        locked={false}
        actions={editingActions}
      />
    </VisitDrafts>,
  );
  expect(await screen.findByText(/1 × Draft pastry/)).toBeVisible();
  expect(
    await screen.findByText(/Your unsaved draft is preserved/),
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
});

it('offers only the current summary link through a failed load, retry and withdrawal', async () => {
  const user = userEvent.setup();
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValue(saved);
  let fail!: (reason: Error) => void;
  const pending = new Promise<void>((_, reject) => {
    fail = reject;
  });
  const withdraw = vi
    .fn()
    .mockReturnValueOnce(pending)
    .mockResolvedValue(undefined);
  render(
    <RequestPanel
      mode="summary"
      runId="today"
      locked={false}
      actions={{ ...editingActions, load, withdraw }}
    />,
  );
  expect(screen.getByText('Loading your request…')).toBeVisible();
  expect(screen.queryByRole('link')).toBeNull();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not load your request',
  );
  expect(screen.queryByRole('link')).toBeNull();
  window.dispatchEvent(new Event('online'));
  expect(
    await screen.findByRole('link', { name: 'Edit request' }),
  ).toHaveAttribute('href', '/runs/today/request/edit');
  await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
  await user.click(screen.getByRole('button', { name: 'Confirm withdrawal' }));
  expect(screen.getByRole('button', { name: 'Withdrawing…' })).toBeDisabled();
  expect(screen.queryByRole('link')).toBeNull();
  fail(new Error('Retry withdrawal'));
  expect(
    await screen.findByRole('link', { name: 'Edit request' }),
  ).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
  await user.click(screen.getByRole('button', { name: 'Confirm withdrawal' }));
  expect(
    await screen.findByRole('link', { name: 'Choose items' }),
  ).toHaveAttribute('href', '/runs/today/request');
});
