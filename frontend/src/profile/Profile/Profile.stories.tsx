import type { Meta, StoryObj } from '@storybook/react-vite';
import { Profile } from '@/profile/Profile/Profile';
export default {
  title: 'Office/Profile',
  component: Profile,
  args: {
    account: {
      id: 'synthetic-profile',
      display_name: 'Test colleague',
      email: 'colleague@example.com',
      is_administrator: false,
      is_menu_maintainer: false,
    },
    saveName: async () => {},
    changePassword: async () => {},
  },
} satisfies Meta<typeof Profile>;
export const Default: StoryObj<typeof Profile> = {};
export const Pending: StoryObj<typeof Profile> = {
  args: { saveName: () => new Promise(() => {}) },
};
export const Rejected: StoryObj<typeof Profile> = {
  args: {
    changePassword: async () => {
      throw new Error('Current password is incorrect.');
    },
  },
};
export const ConnectionError: StoryObj<typeof Profile> = {
  args: {
    saveName: async () => {
      throw new Error('Could not reach the office. Try again.');
    },
  },
};

export const DeparturePending: StoryObj<typeof Profile> = {
  args: { leaveOffice: () => new Promise(() => {}) },
};
