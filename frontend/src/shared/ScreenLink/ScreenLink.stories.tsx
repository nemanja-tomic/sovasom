import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScreenLink } from '@/shared/ScreenLink/ScreenLink';
export default {
  title: 'Office/Screen link',
  component: ScreenLink,
  args: { href: '/runs', children: 'Back to Office runs' },
} satisfies Meta<typeof ScreenLink>;
export const Default: StoryObj<typeof ScreenLink> = {};
export const Current: StoryObj<typeof ScreenLink> = {
  args: { 'aria-current': 'page' },
};
