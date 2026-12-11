import type { Meta, StoryObj } from '@storybook/react-vite';
import { MenuItemCard } from '@/menus/Menus/Menus';
import { sampleCoffee, sampleMenus } from '@/menus/Menus/Menus.stories';
export default {
  title: 'Office/Menu item',
  component: MenuItemCard,
  args: { item: sampleCoffee },
} satisfies Meta<typeof MenuItemCard>;
export const Coffee: StoryObj<typeof MenuItemCard> = {};
export const NonCoffee: StoryObj<typeof MenuItemCard> = {
  args: { item: sampleMenus[0].items[1] },
};
export const Unavailable: StoryObj<typeof MenuItemCard> = {
  args: { item: { ...sampleCoffee, available: false } },
};
export const Retired: StoryObj<typeof MenuItemCard> = {
  args: { item: { ...sampleCoffee, retired: true } },
};
