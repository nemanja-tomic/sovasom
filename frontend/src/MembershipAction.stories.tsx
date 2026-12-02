import type { Meta, StoryObj } from '@storybook/react-vite';
import { Postcard } from './design-system/Postcard';
import { MembershipAction } from './MembershipAction';

export default {
  title: 'Office/MembershipAction',
  component: MembershipAction,
  args: { kind: 'leave', onConfirm: async () => {} },
  decorators: [
    (Story) => (
      <main className="page">
        <Postcard tone="green">
          <Story />
        </Postcard>
      </main>
    ),
  ],
} satisfies Meta<typeof MembershipAction>;

export const Leave: StoryObj<typeof MembershipAction> = {};
export const Remove: StoryObj<typeof MembershipAction> = {
  args: { kind: 'remove', name: 'Example colleague' },
};
export const Restore: StoryObj<typeof MembershipAction> = {
  args: { kind: 'restore', name: 'Example colleague' },
};
export const Pending: StoryObj<typeof MembershipAction> = {
  args: { onConfirm: () => new Promise(() => {}) },
};
export const LastAdministrator: StoryObj<typeof MembershipAction> = {
  args: {
    onConfirm: async () => {
      throw new Error('Keep at least one office administrator.');
    },
  },
};

export const DeleteAccount: StoryObj<typeof MembershipAction> = {
  args: { kind: 'delete', name: 'Example colleague' },
};
