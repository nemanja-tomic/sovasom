import type { Meta, StoryObj } from '@storybook/react-vite';
import { MenuItemForm } from '@/menus/Menus/Menus';
import { sampleCoffee } from '@/menus/Menus/Menus.stories';
export default {
  title: 'Office/Menu editor',
  component: MenuItemForm,
  args: {
    coffeeShop: true,
    pending: false,
    onSave: async () => {},
    onCancel: () => {},
  },
} satisfies Meta<typeof MenuItemForm>;
export const New: StoryObj<typeof MenuItemForm> = {};
export const Coffee: StoryObj<typeof MenuItemForm> = {
  args: { item: sampleCoffee },
};
export const Bakery: StoryObj<typeof MenuItemForm> = {
  args: { coffeeShop: false },
};
export const Pending: StoryObj<typeof MenuItemForm> = {
  args: { item: sampleCoffee, pending: true },
};
export const Validation: StoryObj<typeof MenuItemForm> = {
  args: { item: { ...sampleCoffee, specialty_price: '-1' } },
};
export const PermissionLost: StoryObj<typeof MenuItemForm> = {
  args: {
    item: sampleCoffee,
    draft: { ...sampleCoffee, name: 'Unfinished flat white' },
    readOnly: true,
  },
};
