import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { RequestPanel, type RequestActions } from './RequestPanel';
import { ApiError, type RequestSummary } from './api';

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
  expect(await screen.findByText('Submitted request')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('Already submitted');
});

it('reduces a flagged line with its original price and saves the changed note', async () => {
  const edit = vi.fn().mockResolvedValue({
    ...saved,
    revision: 2,
    estimated_total: '180.00',
    lines: [{ ...saved.lines[0], quantity: 1, note: 'Bring a lid' }],
  });
  render(<RequestPanel locked={false} actions={{ ...editingActions, edit }} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Edit request' }));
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
      locked={false}
      actions={{
        ...editingActions,
        load,
        edit: async () => {
          throw new ApiError(409, 'Requests are closed for this run.');
        },
      }}
    />,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Edit request' }));
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Latest note')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('Requests are closed');
  expect(screen.queryByRole('button', { name: 'Edit request' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Withdraw request' })).toBeNull();
});
