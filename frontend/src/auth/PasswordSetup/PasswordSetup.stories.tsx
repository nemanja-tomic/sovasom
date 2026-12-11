import type { Meta, StoryObj } from '@storybook/react-vite';
import { PasswordSetup } from '@/auth/PasswordSetup/PasswordSetup';
export default {
  title: 'Office/Password setup',
  component: PasswordSetup,
  args: { onSubmit: async () => {}, onSignOut: async () => {} },
} satisfies Meta<typeof PasswordSetup>;
export const Default: StoryObj<typeof PasswordSetup> = {};
export const Pending: StoryObj<typeof PasswordSetup> = {
  args: { onSubmit: () => new Promise(() => {}) },
};
export const Expired: StoryObj<typeof PasswordSetup> = {
  args: {
    onSubmit: async () => {
      throw new Error(
        'Temporary password expired. Ask an office administrator for help.',
      );
    },
  },
};
export const ConnectionError: StoryObj<typeof PasswordSetup> = {
  args: {
    onSubmit: async () => {
      throw new Error('Could not reach the office. Try again.');
    },
  },
};
