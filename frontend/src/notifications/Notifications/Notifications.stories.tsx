import type { Meta, StoryObj } from '@storybook/react-vite';
import { Notifications } from '@/notifications/Notifications/Notifications';
export default {
  title: 'Office/Notifications',
  component: Notifications,
  args: {
    load: async () => ({
      preferences: {
        new_runs: true,
        closing_reminders: true,
        joined_updates: true,
      },
      public_key: 'synthetic',
      device_enabled: false,
    }),
    save: async () => {},
    enable: async () => {},
    disable: async () => {},
    inspect: async () => 'available',
  },
} satisfies Meta<typeof Notifications>;
export const Available: StoryObj<typeof Notifications> = {};
export const Unsupported: StoryObj<typeof Notifications> = {
  args: { inspect: async () => 'unsupported' },
};
export const Denied: StoryObj<typeof Notifications> = {
  args: { inspect: async () => 'denied' },
};
export const Enabled: StoryObj<typeof Notifications> = {
  args: { inspect: async () => 'enabled' },
};
export const Expired: StoryObj<typeof Notifications> = {
  args: { inspect: async () => 'expired' },
};
export const SaveFailure: StoryObj<typeof Notifications> = {
  args: {
    save: async () => {
      throw new Error('offline');
    },
  },
};
