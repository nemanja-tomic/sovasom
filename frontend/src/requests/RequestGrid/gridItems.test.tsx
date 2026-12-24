import { expect, it } from 'vitest';
import { gridItems } from '@/requests/RequestGrid/gridItems';
import type { MenuItem, ShopMenu } from '@/shared/api/api';

function make(
  shop: string,
  count: number,
  overrides: Record<string, Partial<MenuItem>> = {},
): ShopMenu {
  return {
    id: shop,
    name: shop,
    items: Array.from({ length: count }, (_, position) => {
      const name = `${shop[0]}${position + 1}`;
      return {
        id: name,
        name,
        position,
        kind: shop === 'coffee' ? 'coffee' : 'other',
        price: '100.00',
        blend_price: null,
        specialty_price: null,
        available: true,
        retired: false,
        favourite_position: null,
        ...overrides[name],
      } as MenuItem;
    }),
  };
}
const names = (menus: ShopMenu[], filter?: 'coffee' | 'bakery') =>
  gridItems(menus, filter).map((item) => item.name);
const favourite = (...order: string[]) =>
  Object.fromEntries(
    order.map((name, index) => [name, { favourite_position: index }]),
  );

it('alternates shops starting with the coffee shop when nothing is curated', () => {
  expect(names([make('coffee', 4), make('bakery', 4)])).toEqual([
    'c1',
    'b1',
    'c2',
    'b2',
    'c3',
    'b3',
    'c4',
    'b4',
  ]);
});

it('places favourites first in curated order and fills the rest without duplicates', () => {
  const picks = favourite('b2', 'c3');
  expect(names([make('coffee', 3, picks), make('bakery', 3, picks)])).toEqual([
    'b2',
    'c3',
    'c1',
    'b1',
    'c2',
    'b3',
  ]);
});

it('continues with one shop when the other runs out', () => {
  expect(names([make('coffee', 5), make('bakery', 1)])).toEqual([
    'c1',
    'b1',
    'c2',
    'c3',
    'c4',
    'c5',
  ]);
  expect(names([make('coffee', 0), make('bakery', 2)])).toEqual(['b1', 'b2']);
});

it('hides unavailable and retired items while an unavailable favourite regains its place', () => {
  const picks = favourite('c2', 'c1');
  const hidden = {
    ...picks,
    c2: { ...picks.c2, available: false },
    b1: { retired: true },
  };
  const menus = (overrides: Record<string, Partial<MenuItem>>) => [
    make('coffee', 2, overrides),
    make('bakery', 2, overrides),
  ];
  expect(names(menus(hidden))).toEqual(['c1', 'b2']);
  expect(names(menus(picks))).toEqual(['c2', 'c1', 'b1', 'b2']);
});

it('keeps only the chosen shop when filtered', () => {
  const picks = favourite('b2');
  const menus = [make('coffee', 2, picks), make('bakery', 2, picks)];
  expect(names(menus, 'bakery')).toEqual(['b2', 'b1']);
  expect(names(menus, 'coffee')).toEqual(['c1', 'c2']);
});
