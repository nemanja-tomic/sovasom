import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { RequestPanel } from './RequestPanel';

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
  const saved = {
    id: 'request',
    lines: [
      {
        item_id: 'coffee',
        name: 'Coffee',
        shop: 'coffee',
        quantity: 1,
        unit_price: '180.00',
        coffee_choice: 'specialty' as const,
        note: '',
      },
    ],
    estimated_total: '180.00',
  };
  const load = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(saved);
  render(
    <RequestPanel
      locked={false}
      actions={{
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
