import { favouriteSlots } from '@/shared/favourites';
import type { MenuItem, ShopMenu } from '@/shared/api/api';

export type ShopFilter = 'all' | 'coffee' | 'bakery';
export const firstScreen = favouriteSlots;

/** Orders requestable items: curated favourites, then shops alternating. */
export function gridItems(menus: ShopMenu[], filter: ShopFilter = 'all') {
  const shops = menus
    .filter((shop) => filter === 'all' || shop.id === filter)
    .map((shop) =>
      shop.items.filter((item) => item.available && !item.retired),
    );
  const favourites = shops
    .flat()
    .filter((item) => item.favourite_position != null)
    .sort((a, b) => a.favourite_position! - b.favourite_position!);
  const chosen = new Set(favourites.map((item) => item.id));
  const rest = shops.map((items) =>
    items.filter((item) => !chosen.has(item.id)),
  );
  const ordered: MenuItem[] = [...favourites];
  for (
    let index = 0;
    index < Math.max(0, ...rest.map((r) => r.length));
    index++
  )
    for (const items of rest) if (items[index]) ordered.push(items[index]);
  return ordered;
}
