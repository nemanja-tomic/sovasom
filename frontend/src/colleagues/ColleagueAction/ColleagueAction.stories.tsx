import type { Meta, StoryObj } from '@storybook/react-vite';
import { Postcard } from '@/design-system/Postcard/Postcard';
import { ColleagueAction } from '@/colleagues/ColleagueAction/ColleagueAction';

export default {
  title: 'Office/ColleagueAction',
  component: ColleagueAction,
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
} satisfies Meta<typeof ColleagueAction>;

export const Leave: StoryObj<typeof ColleagueAction> = {};
export const Remove: StoryObj<typeof ColleagueAction> = {
  args: { kind: 'remove', name: 'Example colleague' },
};
export const Restore: StoryObj<typeof ColleagueAction> = {
  args: { kind: 'restore', name: 'Example colleague' },
};
export const Pending: StoryObj<typeof ColleagueAction> = {
  args: { onConfirm: () => new Promise(() => {}) },
};
export const LastAdministrator: StoryObj<typeof ColleagueAction> = {
  args: {
    onConfirm: async () => {
      throw new Error('Keep at least one office administrator.');
    },
  },
};

export const DeleteAccount: StoryObj<typeof ColleagueAction> = {
  args: { kind: 'delete', name: 'Example colleague' },
};

export const DeleteAccountPending: StoryObj<typeof ColleagueAction> = {
  args: {
    ...DeleteAccount.args,
    onConfirm: () => new Promise(() => {}),
  },
};
