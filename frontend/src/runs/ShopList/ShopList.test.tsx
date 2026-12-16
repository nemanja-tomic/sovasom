import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { ShopList } from '@/runs/ShopList/ShopList';
import type { ShoppingGroup } from '@/shared/api/api';

const line: ShoppingGroup = {
  shop: 'coffee',
  item_id: 'espresso',
  name: 'Espresso',
  coffee_choice: 'blend',
  quantity: 3,
  unavailable_quantity: 0,
  collect_quantity: 3,
  note: 'Extra hot',
  contributions: [
    {
      request_id: 'request-1',
      name: 'Sample colleague',
      quantity: 3,
      unavailable_quantity: 0,
      collect_quantity: 3,
      lines: [
        {
          id: 'line-1',
          name: 'House espresso',
          quantity: 3,
          unavailable_quantity: 0,
          collect_quantity: 3,
        },
      ],
      submitted_names: { 'House espresso': 3 },
    },
  ],
};

test('renders grouped read-only lines with collapsed contributions and no counts or inputs', async () => {
  render(
    <ShopList
      lines={[line, { ...line, shop: 'bakery', item_id: 'cake', name: 'Cake' }]}
      notice="Requests still open — list may change until 08:45"
    />,
  );
  const list = screen.getByRole('region', { name: 'Shopping list' });
  expect(within(list).getByText(/still open/)).toBeVisible();
  expect(
    within(list).getByRole('heading', { name: 'Coffee shop' }),
  ).toBeVisible();
  expect(within(list).getByRole('heading', { name: 'Bakery' })).toBeVisible();
  expect(within(list).getByText('3 × Espresso · blend')).toBeVisible();
  expect(within(list).getAllByText('Extra hot')[0]).toBeVisible();
  expect(within(list).queryByText(/to collect|unavailable/)).toBeNull();
  expect(within(list).queryByRole('spinbutton')).toBeNull();
  expect(within(list).queryByRole('button')).toBeNull();
  const contribution = within(list).getAllByText(/Sample colleague/)[0];
  expect(contribution).not.toBeVisible();
  await userEvent.click(within(list).getByText('3 × Espresso · blend'));
  expect(contribution).toBeVisible();
  expect(
    within(list).getAllByText('Submitted as 3 × House espresso')[0],
  ).toBeVisible();
});

test('shows the heading and an empty message without per-shop lines', () => {
  render(<ShopList lines={[]} />);
  expect(screen.getByRole('heading', { name: 'Shopping list' })).toBeVisible();
  expect(screen.getByText('No requests submitted yet.')).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Coffee shop' })).toBeNull();
});

test('editable mode shows counts, validates per-line quantities and reports saves and discards', async () => {
  const onSave = vi.fn();
  const onDiscard = vi.fn();
  const onChange = vi.fn();
  const editing = { drafts: {}, onChange, onSave, onDiscard };
  const { rerender } = render(<ShopList lines={[line]} editing={editing} />);
  expect(screen.getAllByText('0 unavailable · 3 to collect')[0]).toBeVisible();
  expect(
    screen.queryByRole('button', {
      name: 'Discard unavailable quantity changes',
    }),
  ).toBeNull();
  await userEvent.click(screen.getByText('3 × Espresso · blend'));
  const label =
    'Unavailable quantity for House espresso requested by Sample colleague';
  await userEvent.click(
    screen.getByRole('button', { name: /Save unavailable quantity for/ }),
  );
  expect(onSave).toHaveBeenCalledWith('request-1', 'line-1', 0);
  rerender(
    <ShopList
      lines={[line]}
      editing={{ ...editing, drafts: { 'line-1': '4' } }}
    />,
  );
  expect(screen.getByRole('spinbutton', { name: label })).toHaveValue(4);
  expect(
    screen.getByRole('button', { name: /Save unavailable quantity for/ }),
  ).toBeDisabled();
  await userEvent.click(
    screen.getByRole('button', {
      name: 'Discard unavailable quantity changes',
    }),
  );
  expect(onDiscard).toHaveBeenCalled();
});
