import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { Menus } from '@/menus/Menus/Menus';

const coffee = {
  id: 'coffee',
  name: 'Coffee shop',
  items: [
    {
      id: 'one',
      name: 'Flat white',
      kind: 'coffee' as const,
      price: null,
      blend_price: '190.00',
      specialty_price: '240.00',
      available: true,
      retired: false,
      position: 0,
    },
  ],
};
const bakery = {
  id: 'bakery',
  name: 'Bakery',
  items: [
    {
      ...coffee.items[0],
      id: 'two',
      name: 'Bread',
      kind: 'other' as const,
      price: '120.00',
      blend_price: null,
      specialty_price: null,
    },
  ],
};

test('Specialty is initially selected and visible prices follow the choice; non-coffee has no choice', async () => {
  render(<Menus load={async () => [coffee, bakery]} />);
  const card = await screen.findByRole('region', { name: 'Flat white' });
  expect(within(card).getByRole('radio', { name: 'Specialty' })).toBeChecked();
  expect(within(card).getByText('240.00 RSD')).toBeVisible();
  await userEvent.click(within(card).getByRole('radio', { name: 'Blend' }));
  expect(within(card).getByText('190.00 RSD')).toBeVisible();
  expect(
    within(screen.getByRole('region', { name: 'Bread' })).queryByRole('radio'),
  ).toBeNull();
  expect(screen.queryByRole('button', { name: /edit/i })).toBeNull();
});

test('maintainer corrects prices and receives save rejection without losing input', async () => {
  const save = vi.fn().mockRejectedValue(new Error('Menu access changed.'));
  render(
    <Menus load={async () => [coffee, bakery]} save={save} reorder={vi.fn()} />,
  );
  await userEvent.click(
    await screen.findByRole('button', { name: 'Edit Flat white' }),
  );
  await userEvent.clear(screen.getByLabelText('Specialty price (RSD)'));
  await userEvent.type(screen.getByLabelText('Specialty price (RSD)'), '260');
  await userEvent.click(screen.getByRole('button', { name: 'Save item' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Menu access changed.',
  );
  expect(screen.getByLabelText('Specialty price (RSD)')).toHaveValue(260);
  expect(save).toHaveBeenCalledWith(
    'coffee',
    'one',
    expect.objectContaining({ specialty_price: '260' }),
  );
});

test('refreshes shared menu changes on focus while keeping an editor draft', async () => {
  const load = vi.fn().mockResolvedValue([coffee, bakery]);
  render(<Menus load={load} save={vi.fn()} />);
  await screen.findByRole('region', { name: 'Flat white' });
  load.mockResolvedValue([
    { ...coffee, items: [{ ...coffee.items[0], name: 'Updated flat white' }] },
    bakery,
  ]);
  window.dispatchEvent(new Event('focus'));
  await screen.findByRole('region', { name: 'Updated flat white' });
  await userEvent.click(
    screen.getByRole('button', { name: 'Edit Updated flat white' }),
  );
  await userEvent.clear(screen.getByLabelText('Item name'));
  await userEvent.type(screen.getByLabelText('Item name'), 'Draft name');
  window.dispatchEvent(new Event('online'));
  expect(screen.getByLabelText('Item name')).toHaveValue('Draft name');
});

test('menu draft survives screen navigation, warns on unload and clears on discard', async () => {
  const user = userEvent.setup();
  const { VisitDrafts } = await import('@/runs/VisitDrafts/VisitDrafts');
  const { OfficeHome } = await import('@/office/OfficeHome/OfficeHome');
  render(
    <VisitDrafts>
      <OfficeHome
        account={{
          id: 'member',
          display_name: 'Member',
          email: 'member@example.com',
          is_administrator: false,
          is_menu_maintainer: true,
        }}
        onSignOut={async () => {}}
        runs={<p>Run overview</p>}
        menus={<Menus load={async () => [coffee, bakery]} save={vi.fn()} />}
      />
    </VisitDrafts>,
  );
  await user.click(screen.getByRole('link', { name: 'Menus' }));
  await user.click(
    await screen.findByRole('button', { name: 'Edit Flat white' }),
  );
  await user.clear(screen.getByLabelText('Item name'));
  await user.type(screen.getByLabelText('Item name'), 'Unfinished flat white');
  await user.click(screen.getByRole('link', { name: 'Office runs' }));
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  await user.click(screen.getByRole('link', { name: 'Menus' }));
  expect(await screen.findByLabelText('Item name')).toHaveValue(
    'Unfinished flat white',
  );
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  const cleanUnload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(cleanUnload);
  expect(cleanUnload.defaultPrevented).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Edit Flat white' }));
  expect(screen.getByLabelText('Item name')).toHaveValue('Flat white');
});
