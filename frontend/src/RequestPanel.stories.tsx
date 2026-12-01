import type { Meta, StoryObj } from '@storybook/react-vite';
import { RequestPanel } from './RequestPanel';
import type { RequestSummary, ShopMenu } from './api';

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
  estimated_total: '440.00',
  lines: [
    {
      item_id: 'coffee',
      name: 'Flat white',
      shop: 'coffee',
      coffee_choice: 'specialty',
      quantity: 1,
      unit_price: '250.00',
      note: 'No sugar',
    },
    {
      item_id: 'coffee',
      name: 'Flat white',
      shop: 'coffee',
      coffee_choice: 'blend',
      quantity: 1,
      unit_price: '190.00',
      note: '',
    },
  ],
};
const meta = {
  title: 'Office/Request panel',
  component: RequestPanel,
  args: {
    locked: false,
    actions: {
      menus: async () => menus,
      load: async () => null,
      submit: async () => saved,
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
