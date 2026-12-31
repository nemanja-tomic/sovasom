import type { Meta, StoryObj } from '@storybook/react-vite';
import { RequestScreen } from '@/requests/RequestScreen/RequestScreen';
import {
  ApiError,
  type OfficeRun,
  type RequestSummary,
} from '@/shared/api/api';
import type { RunActions } from '@/runs/RunsPanel/RunsPanel';

const run: OfficeRun = {
  id: 'synthetic-run',
  runner_id: 'sample-runner',
  runner_name: 'Sample colleague',
  title: 'The coffee expedition',
  status: 'accepting',
  created_at: '2026-12-01T08:30:00Z',
  closes_at: '2099-12-01T08:45:00Z',
  ended_at: null,
  duration_minutes: 15,
  revision: 1,
  cancelled_reason: null,
};
const saved: RequestSummary = {
  id: 'sample-request',
  revision: 1,
  estimated_total: '240.00',
  lines: [
    {
      id: 'sample-line',
      item_id: 'coffee',
      name: 'Espresso',
      shop: 'coffee',
      quantity: 2,
      unit_price: '120.00',
      coffee_choice: 'blend',
      note: 'Extra hot',
      unavailable: false,
      unavailable_quantity: 0,
    },
  ],
};
const actions: RunActions = {
  load: async () => run,
  detail: async () => ({ run, requests: null, shopping: null }),
  history: async () => ({ runs: [], next_cursor: null }),
  announce: async () => run,
  changeDeadline: async () => run,
  close: async () => run,
  collect: async () => run,
  cancel: async () => run,
  setUnavailable: async () => run,
  requests: () => ({
    menus: async () => [
      {
        id: 'coffee',
        name: 'Coffee shop',
        items: [
          {
            id: 'coffee',
            name: 'Espresso',
            kind: 'coffee',
            price: null,
            blend_price: '120.00',
            specialty_price: '180.00',
            available: true,
            retired: false,
            position: 0,
          },
        ],
      },
    ],
    load: async () => null,
    submit: async () => saved,
    edit: async () => saved,
    withdraw: async () => {},
  }),
};
const meta = {
  title: 'Office/Request screen',
  component: RequestScreen,
  args: { id: run.id, editing: false, actions, onSaved: () => {} },
} satisfies Meta<typeof RequestScreen>;
export default meta;
type Story = StoryObj<typeof meta>;
export const ChooseItems: Story = {};
export const Editing: Story = {
  args: {
    editing: true,
    actions: {
      ...actions,
      requests: () => ({
        ...actions.requests!(run.id),
        load: async () => saved,
      }),
    },
  },
};
export const Shopping: Story = {
  args: {
    actions: {
      ...actions,
      detail: async () => ({
        run: { ...run, status: 'shopping' },
        requests: null,
        shopping: null,
      }),
    },
  },
};
export const Collected: Story = {
  args: {
    actions: {
      ...actions,
      detail: async () => ({
        run: { ...run, status: 'collected' },
        requests: [],
        shopping: null,
      }),
      requests: () => ({
        ...actions.requests!(run.id),
        load: async () => saved,
      }),
    },
  },
};
export const Cancelled: Story = {
  args: {
    actions: {
      ...actions,
      detail: async () => ({
        run: {
          ...run,
          status: 'cancelled',
          cancelled_reason: 'Plans changed.',
        },
        requests: [],
        shopping: null,
      }),
    },
  },
};
export const Loading: Story = {
  args: { actions: { ...actions, detail: () => new Promise(() => {}) } },
};
export const AccessLost: Story = {
  args: {
    actions: {
      ...actions,
      detail: async () => {
        throw new ApiError(
          403,
          'Your office access is no longer available.',
          'office_access_ended',
        );
      },
    },
  },
};
