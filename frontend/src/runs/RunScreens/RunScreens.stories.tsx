import type { Meta, StoryObj } from '@storybook/react-vite';
import { RunDetails, RunHistory } from '@/runs/RunScreens/RunScreens';
import { ApiError, type RunDetail } from '@/shared/api/api';
const detail: RunDetail = {
  run: {
    id: 'synthetic-run',
    runner_id: 'synthetic-member',
    runner_name: 'Sample colleague',
    title: 'The coffee expedition',
    status: 'collected',
    created_at: '2026-12-01T08:30:00Z',
    closes_at: '2026-12-01T08:45:00Z',
    ended_at: '2026-12-01T09:00:00Z',
    duration_minutes: 15,
    revision: 3,
    cancelled_reason: null,
  },
  shopping: null,
  requests: [
    {
      id: 'synthetic-request',
      name: 'Sample colleague',
      lines: [
        {
          id: 'synthetic-line',
          shop: 'coffee',
          name: 'Espresso',
          coffee_choice: 'blend',
          quantity: 2,
          unavailable_quantity: 1,
          unit_price: '120.00',
          note: 'Extra hot',
        },
      ],
    },
  ],
};
const meta = {
  title: 'Office/Run details',
  component: RunDetails,
  args: { id: 'synthetic-run', administrator: false, load: async () => detail },
} satisfies Meta<typeof RunDetails>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Collected: Story = {};
export const Administrator: Story = { args: { administrator: true } };
export const NoRequest: Story = {
  args: { load: async () => ({ ...detail, requests: [] }) },
};
export const Cancelled: Story = {
  args: {
    load: async () => ({
      ...detail,
      run: {
        ...detail.run,
        status: 'cancelled',
        cancelled_reason: 'Plans changed',
      },
    }),
  },
};
export const Loading: Story = { args: { load: () => new Promise(() => {}) } };
export const Missing: Story = {
  args: {
    load: async () => {
      throw new ApiError(404, 'This run could not be found.', 'run_not_found');
    },
  },
};
export const AccessLost: Story = {
  args: {
    load: async () => {
      throw new ApiError(
        403,
        'Your office access is no longer available.',
        'office_access_ended',
      );
    },
  },
};
export const History: Story = {
  render: () => (
    <RunHistory
      administrator
      load={async () => ({ runs: [detail.run], next_cursor: null })}
    />
  ),
};
export const Restricted: Story = {
  render: () => (
    <RunHistory
      administrator={false}
      load={async () => ({ runs: [], next_cursor: null })}
    />
  ),
};
export const EmptyHistory: Story = {
  render: () => (
    <RunHistory
      administrator
      load={async () => ({ runs: [], next_cursor: null })}
    />
  ),
};
