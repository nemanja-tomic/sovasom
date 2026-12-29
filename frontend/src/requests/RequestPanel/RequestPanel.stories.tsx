import type { Meta, StoryObj } from '@storybook/react-vite';
import { RequestPanel } from '@/requests/RequestPanel/RequestPanel';
import { ApiError } from '@/shared/api/api';
import type { RequestSummary, ShopMenu } from '@/shared/api/api';

const menus: ShopMenu[] = [
  {
    id: 'coffee',
    name: 'Coffee shop',
    items: [
      {
        id: 'coffee',
        name: 'Flat white',
        kind: 'coffee',
        blend_price: '190.00',
        specialty_price: '250.00',
        price: null,
        available: true,
        retired: false,
        position: 0,
      },
    ],
  },
  {
    id: 'bakery',
    name: 'Bakery',
    items: [
      {
        id: 'bread',
        name: 'Croissant',
        kind: 'other',
        price: '150.00',
        blend_price: null,
        specialty_price: null,
        available: true,
        retired: false,
        position: 0,
      },
    ],
  },
];
const saved: RequestSummary = {
  id: 'request',
  revision: 1,
  estimated_total: '440.00',
  lines: [
    {
      id: 'specialty',
      unavailable: false,
      item_id: 'coffee',
      name: 'Flat white',
      shop: 'coffee',
      coffee_choice: 'specialty',
      quantity: 1,
      unit_price: '250.00',
      unavailable_quantity: 0,
      note: 'No sugar',
    },
    {
      id: 'blend',
      unavailable: false,
      item_id: 'coffee',
      name: 'Flat white',
      shop: 'coffee',
      coffee_choice: 'blend',
      quantity: 1,
      unit_price: '190.00',
      unavailable_quantity: 0,
      note: '',
    },
  ],
};
const meta = {
  title: 'Office/Request panel',
  component: RequestPanel,
  args: {
    mode: 'choose',
    locked: false,
    actions: {
      menus: async () => menus,
      load: async () => null,
      submit: async () => saved,
      edit: async () => saved,
      withdraw: async () => {},
    },
  },
} satisfies Meta<typeof RequestPanel>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Draft: Story = {};
export const NotesAndChoices: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await canvas.findByLabelText('Note'), 'No sugar');
    await userEvent.click(canvas.getByRole('button', { name: 'Add line' }));
    await userEvent.selectOptions(
      canvas.getByLabelText('Coffee choice'),
      'blend',
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Add line' }));
  },
};
export const Submitted: Story = {
  args: { actions: { ...meta.args.actions, load: async () => saved } },
};
export const Locked: Story = { args: { locked: true } };
const submitDraft: NonNullable<Story['play']> = async ({
  canvas,
  userEvent,
}) => {
  await canvas.findByLabelText('Note');
  await userEvent.click(canvas.getByRole('button', { name: 'Add line' }));
  await userEvent.click(canvas.getByRole('button', { name: 'Submit request' }));
};
export const Validation: Story = {
  play: async ({ canvas, userEvent }) => {
    const input = await canvas.findByLabelText('Quantity');
    await userEvent.clear(input);
    await userEvent.type(input, '0');
    await userEvent.click(canvas.getByRole('button', { name: 'Add line' }));
  },
};
export const SubmissionError: Story = {
  play: submitDraft,
  args: {
    actions: {
      ...meta.args.actions,
      submit: async () => {
        throw new Error('Requests are closed for this run.');
      },
    },
  },
};
export const LoadingError: Story = {
  args: {
    actions: {
      ...meta.args.actions,
      load: async () => {
        throw new Error('Offline');
      },
    },
  },
};
export const Pending: Story = {
  play: submitDraft,
  args: {
    actions: { ...meta.args.actions, submit: () => new Promise(() => {}) },
  },
};

const preserved: RequestSummary = {
  ...saved,
  estimated_total: '740.00',
  lines: [
    {
      ...saved.lines[0],
      item_id: 'retired-flat-white',
      name: 'Original flat white',
      unit_price: '275.00',
      quantity: 2,
      unavailable_quantity: 1,
      unavailable: true,
    },
    saved.lines[1],
  ],
};
const startEdit: NonNullable<Story['play']> = async ({ canvas }) => {
  await canvas.findByLabelText('Quantity for line 1');
};

export const EditingSavedLines: Story = {
  args: {
    mode: 'edit',
    actions: { ...meta.args.actions, load: async () => preserved },
  },
  play: startEdit,
};
export const LockedSavedRequest: Story = {
  args: { locked: true, actions: EditingSavedLines.args?.actions },
};
export const WithdrawalConfirmation: Story = {
  args: Submitted.args,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Withdraw request' }),
    );
  },
};
export const EditConflict: Story = {
  args: {
    mode: 'edit',
    actions: {
      ...meta.args.actions,
      load: async () => saved,
      edit: async () => {
        throw new ApiError(
          409,
          'Requests are closed for this run.',
          'requests_closed',
        );
      },
    },
  },
  play: async (context) => {
    await startEdit(context);
    await context.userEvent.click(
      context.canvas.getByRole('button', { name: 'Save changes' }),
    );
    await context.canvas.findByRole('alert');
  },
};
export const EditingError: Story = {
  args: {
    mode: 'edit',
    actions: {
      ...meta.args.actions,
      load: async () => saved,
      edit: async () => {
        throw new Error('Could not reach the office. Try again.');
      },
    },
  },
  play: EditConflict.play,
};

export const OverviewEmpty: Story = {
  args: { mode: 'summary', runId: 'synthetic-run' },
};
export const OverviewSubmitted: Story = {
  args: { ...Submitted.args, mode: 'summary', runId: 'synthetic-run' },
};
export const ContextualEditing: Story = {
  args: { ...EditingSavedLines.args, mode: 'edit', runId: 'synthetic-run' },
};
export const BlockedDraft: Story = {
  args: EditConflict.args,
  play: async (context) => {
    await startEdit(context);
    await context.userEvent.type(
      context.canvas.getByLabelText('Note for line 1'),
      ' · Unsaved draft note',
    );
    await context.userEvent.click(
      context.canvas.getByRole('button', { name: 'Save changes' }),
    );
    await context.canvas.findByRole('alert');
  },
};
