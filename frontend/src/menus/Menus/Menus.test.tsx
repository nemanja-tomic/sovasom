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

test('curators add a coffee once across both choices, reorder and remove favourites', async () => {
  let ids: string[] = ['two'];
  const load = async () =>
    [coffee, bakery].map((shop) => ({
      ...shop,
      items: shop.items.map((item) => ({
        ...item,
        favourite_position: ids.includes(item.id) ? ids.indexOf(item.id) : null,
      })),
    }));
  const curate = vi.fn(async (next: string[]) => {
    ids = next;
  });
  render(<Menus load={load} curate={curate} />);
  await userEvent.click(
    await screen.findByRole('button', { name: 'Add Flat white to favourites' }),
  );
  expect(await screen.findByText('2 of 6 slots used')).toBeVisible();
  expect(curate).toHaveBeenCalledWith(['two', 'one']);
  expect(
    screen.queryByRole('button', { name: 'Add Flat white to favourites' }),
  ).toBeNull();
  await userEvent.click(
    screen.getByRole('button', { name: 'Move Flat white up in favourites' }),
  );
  expect(curate).toHaveBeenLastCalledWith(['one', 'two']);
  await userEvent.click(
    screen.getByRole('button', { name: 'Remove Bread from favourites' }),
  );
  expect(curate).toHaveBeenLastCalledWith(['one']);
});

test('a full list keeps unavailable favourites and blocks additional items', async () => {
  const items = Array.from({ length: 7 }, (_, index) => ({
    ...bakery.items[0],
    id: String(index),
    name: `Pastry ${index}`,
    available: index !== 2,
    favourite_position: index < 6 ? index : null,
  }));
  render(<Menus load={async () => [{ ...bakery, items }]} curate={vi.fn()} />);
  const list = await screen.findByRole('region', { name: 'Office favourites' });
  expect(within(list).getByText('6 of 6 slots used')).toBeVisible();
  expect(within(list).getAllByRole('listitem')[2]).toHaveTextContent(
    'Pastry 2 · Bakery · Currently unavailable',
  );
  expect(
    screen.getByRole('button', { name: 'Add Pastry 6 to favourites' }),
  ).toBeDisabled();
});

test('reordering sends unavailable favourites so they keep their positions', async () => {
  let ids = ['0', '1', '2'];
  const load = async () => [
    {
      ...bakery,
      items: ids.map((id) => ({
        ...bakery.items[0],
        id,
        name: `Pastry ${id}`,
        available: id !== '1',
        favourite_position: ids.indexOf(id),
      })),
    },
  ];
  const curate = vi.fn(async (next: string[]) => {
    ids = next;
  });
  render(<Menus load={load} curate={curate} />);
  await userEvent.click(
    await screen.findByRole('button', {
      name: 'Move Pastry 2 up in favourites',
    }),
  );
  expect(curate).toHaveBeenCalledWith(['0', '2', '1']);
  await userEvent.click(
    screen.getByRole('button', { name: 'Remove Pastry 0 from favourites' }),
  );
  expect(curate).toHaveBeenLastCalledWith(['2', '1']);
});

test('a rejected curation keeps the saved order and reports lost access', async () => {
  const curate = vi
    .fn()
    .mockRejectedValue(
      new Error(
        'Only administrators and menu maintainers can change favourites.',
      ),
    );
  render(<Menus load={async () => [coffee]} curate={curate} />);
  await userEvent.click(
    await screen.findByRole('button', { name: 'Add Flat white to favourites' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Only administrators',
  );
  expect(screen.getByText('0 of 6 slots used')).toBeVisible();
});
