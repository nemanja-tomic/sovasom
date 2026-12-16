import type { Meta, StoryObj } from '@storybook/react-vite';
import { ShoppingRedirect } from '@/runs/ShoppingRedirect/ShoppingRedirect';

const meta = {
  title: 'Office/Shopping redirect',
  component: ShoppingRedirect,
  args: { id: 'synthetic-run', load: () => new Promise(() => {}) },
} satisfies Meta<typeof ShoppingRedirect>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Opening: Story = {};
