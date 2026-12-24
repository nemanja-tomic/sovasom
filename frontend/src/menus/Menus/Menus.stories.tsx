import type { Meta, StoryObj } from '@storybook/react-vite';
import type { MenuItem, ShopMenu } from '@/shared/api/api';
import { Menus } from '@/menus/Menus/Menus';
export const sampleCoffee: MenuItem = {
  id: 'coffee-one',
  name: 'Flat white',
  kind: 'coffee',
  price: null,
  blend_price: '190.00',
  specialty_price: '240.00',
  available: true,
  retired: false,
  position: 0,
};
export const sampleMenus: ShopMenu[] = [
  {
    id: 'coffee',
    name: 'Coffee shop',
    items: [
      sampleCoffee,
      {
        ...sampleCoffee,
        id: 'juice',
        name: 'Juice',
        kind: 'other',
        price: '180.00',
        blend_price: null,
        specialty_price: null,
        position: 1,
      },
      {
        ...sampleCoffee,
        id: 'chocolate',
        name: 'Hot chocolate',
        kind: 'other',
        price: '220.00',
        blend_price: null,
        specialty_price: null,
        available: false,
        position: 2,
      },
    ],
  },
  {
    id: 'bakery',
    name: 'Bakery',
    items: [
      {
        ...sampleCoffee,
        id: 'bread',
        name: 'Bread',
        kind: 'other',
        price: '100.00',
        blend_price: null,
        specialty_price: null,
      },
      {
        ...sampleCoffee,
        id: 'retired',
        name: 'Old pastry',
        kind: 'other',
        price: '120.00',
        blend_price: null,
        specialty_price: null,
        retired: true,
        position: 1,
      },
    ],
  },
];
export default {
  title: 'Office/Menus',
  component: Menus,
  args: { load: async () => sampleMenus },
} satisfies Meta<typeof Menus>;
export const Browse: StoryObj<typeof Menus> = {};
function favouritesStory(initial: string[], readOnly = false) {
  let ids = initial;
  const bread = sampleMenus[1].items[0];
  return {
    load: async () =>
      sampleMenus.map((shop) => ({
        ...shop,
        items: [
          ...shop.items,
          ...(shop.id === 'bakery'
            ? [
                { ...bread, id: 'roll', name: 'Cinnamon roll', position: 2 },
                { ...bread, id: 'bun', name: 'Bun', position: 3 },
              ]
            : []),
        ].map((item) => ({
          ...item,
          favourite_position: ids.includes(item.id)
            ? ids.indexOf(item.id)
            : null,
        })),
      })),
    curate: readOnly
      ? undefined
      : async (next: string[]) => {
          ids = next;
        },
  };
}
const partial = ['bread', 'chocolate', 'coffee-one'];
export const Administrator: StoryObj<typeof Menus> = {
  args: favouritesStory([]),
};
export const ReadOnly: StoryObj<typeof Menus> = {
  args: favouritesStory(partial, true),
};
export const Full: StoryObj<typeof Menus> = {
  args: favouritesStory([...partial, 'juice', 'bun', 'roll']),
};
export const Maintenance: StoryObj<typeof Menus> = {
  args: {
    save: async (_shop, id, values) => ({
      ...values,
      id: id || 'created',
      position: 3,
    }),
    reorder: async () => {},
  },
};
export const Empty: StoryObj<typeof Menus> = {
  args: {
    load: async () => sampleMenus.map((shop) => ({ ...shop, items: [] })),
  },
};
export const Maintainer: StoryObj<typeof Menus> = {
  args: { ...Maintenance.args, ...favouritesStory(partial) },
};
export const Loading: StoryObj<typeof Menus> = {
  args: { load: () => new Promise(() => {}) },
};
export const LoadFailure: StoryObj<typeof Menus> = {
  args: {
    load: async () => {
      throw new Error('Offline');
    },
  },
};
export const SaveFailure: StoryObj<typeof Menus> = {
  args: {
    ...Maintenance.args,
    save: async () => {
      throw new Error('Only menu maintainers can change menus.');
    },
  },
};
export const Saving: StoryObj<typeof Menus> = {
  args: { ...Maintenance.args, save: () => new Promise(() => {}) },
};
