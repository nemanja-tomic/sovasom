import type { Meta, StoryObj } from '@storybook/react-vite';
import { Colleagues } from '@/colleagues/Colleagues/Colleagues';
const person = {
  id: 'synthetic-person',
  email: 'existing@example.com',
  display_name: 'Existing colleague',
  is_administrator: false,
  is_menu_maintainer: false,
};
export default {
  title: 'Office/Colleagues',
  component: Colleagues,
  args: {
    load: async () => [person],
    create: async (values) => ({
      colleague: { ...person, ...values, id: 'synthetic-created' },
      temporary_password: 'synthetic-handoff-password',
      expires_at: '2026-12-01T12:00:00Z',
    }),
    save: async (_id, values) => ({ ...person, ...values }),
  },
} satisfies Meta<typeof Colleagues>;
export const Default: StoryObj<typeof Colleagues> = {};
export const Pending: StoryObj<typeof Colleagues> = {
  args: { create: () => new Promise(() => {}) },
};
export const DuplicateEmail: StoryObj<typeof Colleagues> = {
  args: {
    create: async () => {
      throw new Error('That email is already in use.');
    },
  },
};
export const Denied: StoryObj<typeof Colleagues> = {
  args: {
    load: async () => {
      throw new Error('Only office administrators can manage colleagues.');
    },
    create: async () => {
      throw new Error('Only office administrators can manage colleagues.');
    },
  },
};
export const LastAdministrator: StoryObj<typeof Colleagues> = {
  args: {
    load: async () => [{ ...person, is_administrator: true }],
    save: async () => {
      throw new Error('Keep at least one office administrator.');
    },
  },
};
export const ConnectionError: StoryObj<typeof Colleagues> = {
  args: {
    load: async () => {
      throw new Error('Could not reach the office. Try again.');
    },
  },
};
export const CredentialReset: StoryObj<typeof Colleagues> = {
  args: {
    reset: async (_id, email) => ({
      colleague: { ...person, email: email || person.email },
      temporary_password: 'synthetic-reset-password',
      expires_at: '2026-12-01T12:00:00Z',
    }),
  },
};
export const DuplicateCorrection: StoryObj<typeof Colleagues> = {
  args: {
    reset: async () => {
      throw new Error('That email is already in use.');
    },
  },
};

export const MembershipManagement: StoryObj<typeof Colleagues> = {
  args: {
    load: async () => [{ ...person, membership_active: false }],
    changeMembership: async (_id, action) => ({
      ...person,
      membership_active: action === 'restore',
    }),
  },
};

export const AccountDeletion: StoryObj<typeof Colleagues> = {
  args: { deleteAccount: async () => {} },
};

export const AccountDeletionDenied: StoryObj<typeof Colleagues> = {
  args: {
    load: async () => [{ ...person, is_administrator: true }],
    deleteAccount: async () => {
      throw new Error('Keep at least one office administrator.');
    },
  },
};
