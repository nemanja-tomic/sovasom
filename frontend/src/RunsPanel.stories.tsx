import type { Meta, StoryObj } from '@storybook/react-vite';
import { ApiError } from './api';
import { RunsPanel, type RunActions } from './RunsPanel';
import type { OfficeRun, RunDetail } from './api';

const run: OfficeRun = {
  id: 'synthetic-run',
  runner_id: 'synthetic-account',
  runner_name: 'Sample colleague',
  title: 'Tuesday morning — The Caffeinated Crumb Expedition',
  status: 'accepting',
  created_at: '2026-12-01T08:30:00+00:00',
  closes_at: '2026-12-01T08:45:00+00:00',
  duration_minutes: 15,
  cancelled_reason: null,
  revision: 1,
  ended_at: null,
};

const shopping: OfficeRun = {
  ...run,
  status: 'shopping',
  revision: 2,
  shopping: [
    {
      shop: 'coffee',
      item_id: 'espresso',
      name: 'Espresso',
      coffee_choice: 'blend',
      quantity: 3,
      unavailable_quantity: 0,
      collect_quantity: 3,
      note: 'Extra hot',
      contributions: [
        {
          request_id: 'request-1',
          name: 'Sample colleague',
          quantity: 2,
          unavailable_quantity: 0,
          collect_quantity: 2,
          lines: [
            {
              id: 'sample-line-1',
              name: 'Espresso',
              quantity: 2,
              unavailable_quantity: 0,
              collect_quantity: 2,
            },
          ],
          submitted_names: { Espresso: 2 },
        },
        {
          request_id: 'request-2',
          name: 'Another colleague',
          quantity: 1,
          unavailable_quantity: 0,
          collect_quantity: 1,
          lines: [
            {
              id: 'sample-line-2',
              name: 'House espresso',
              quantity: 1,
              unavailable_quantity: 0,
              collect_quantity: 1,
            },
          ],
          submitted_names: { 'House espresso': 1 },
        },
      ],
    },
    {
      shop: 'bakery',
      item_id: 'croissant',
      name: 'Croissant',
      coffee_choice: null,
      quantity: 2,
      unavailable_quantity: 0,
      collect_quantity: 2,
      note: '',
      contributions: [
        {
          request_id: 'request-1',
          name: 'Sample colleague',
          quantity: 2,
          unavailable_quantity: 0,
          collect_quantity: 2,
          lines: [
            {
              id: 'croissant-line-1',
              name: 'Croissant',
              quantity: 2,
              unavailable_quantity: 0,
              collect_quantity: 2,
            },
          ],
          submitted_names: { Croissant: 2 },
        },
      ],
    },
  ],
};
const collected: OfficeRun = {
  ...run,
  status: 'collected',
  revision: 3,
  ended_at: '2026-12-01T08:50:00+00:00',
};
const cancelled: OfficeRun = {
  ...collected,
  status: 'cancelled',
  cancelled_reason: 'The bakery closed early.',
};

const actions: RunActions = {
  load: async () => null,
  history: async () => ({ runs: [], next_cursor: null }),
  announce: async () => run,
  close: async () => shopping,
  collect: async () => collected,
  changeDeadline: async () => run,
  cancel: async () => cancelled,
  setUnavailable: async (current) => current,
  detail: async (id) => {
    const terminal = id === 'cancelled-run' ? cancelled : collected;
    return {
      run: { ...terminal, id },
      shopping: null,
      requests: [
        {
          id: 'request-1',
          name: 'Sample colleague',
          lines: [
            {
              id: 'line-1',
              shop: 'coffee',
              name: 'Espresso',
              coffee_choice: 'blend',
              note: 'Extra hot',
              quantity: 2,
              unavailable_quantity: 1,
              unit_price: '120.00',
            },
          ],
        },
      ],
    };
  },
};

const meta = {
  title: 'Office/Runs panel',
  component: RunsPanel,
  args: { accountId: 'synthetic-account', administrator: false, actions },
} satisfies Meta<typeof RunsPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};
export const Active: Story = {
  args: {
    ...meta.args,
    actions: { ...actions, load: async () => run },
  },
};
export const AdministratorActiveRun: Story = {
  args: {
    ...meta.args,
    accountId: 'another-account',
    administrator: true,
    actions: { ...actions, load: async () => run },
  },
};
export const Shopping: Story = {
  args: {
    ...meta.args,
    actions: { ...actions, load: async () => shopping },
  },
};
export const DurationValidation: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(
      await canvas.findByLabelText('Custom minutes (1–180)'),
      '181',
    );
  },
};
export const CancellationConfirmation: Story = {
  args: { ...meta.args, actions: { ...actions, load: async () => run } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Cancel this run' }),
    );
  },
};
export const AnnouncementPending: Story = {
  args: {
    ...meta.args,
    actions: { ...actions, announce: () => new Promise<OfficeRun>(() => {}) },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Announce a 15-minute run' }),
    );
    await canvas.findByRole('button', { name: 'Announcing…' });
  },
};
export const AnnouncementError: Story = {
  args: {
    ...meta.args,
    actions: {
      ...actions,
      announce: async () => {
        throw new Error('unavailable');
      },
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Announce a 15-minute run' }),
    );
    await canvas.findByRole('alert');
  },
};
export const AnnouncementConflict: Story = {
  render: (args) => {
    let active = false;
    return (
      <RunsPanel
        {...args}
        actions={{
          ...actions,
          load: async () => (active ? run : null),
          announce: async () => {
            active = true;
            throw new ApiError(409, 'Another run is active.');
          },
        }}
      />
    );
  },
};

export const DeadlineEdit: Story = {
  args: Active.args,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Change closing time' }),
    );
    await userEvent.type(
      canvas.getByLabelText('Minutes from now (1–180)'),
      '181',
    );
    await canvas.findByText('Enter a whole number from 1 to 180.');
  },
};

export const ClosingPending: Story = {
  args: {
    actions: {
      ...actions,
      load: async () => run,
      close: () => new Promise<OfficeRun>(() => {}),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Close requests now' }),
    );
    await canvas.findByRole('button', { name: 'Closing requests…' });
  },
};

export const DeadlinePending: Story = {
  args: {
    actions: {
      ...actions,
      load: async () => run,
      changeDeadline: () => new Promise<OfficeRun>(() => {}),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Change closing time' }),
    );
    await userEvent.type(
      canvas.getByLabelText('Minutes from now (1–180)'),
      '30',
    );
    await userEvent.click(
      canvas.getByRole('button', { name: 'Save closing time' }),
    );
    await canvas.findByRole('button', { name: 'Saving closing time…' });
  },
};

export const CollectionPending: Story = {
  args: {
    actions: {
      ...actions,
      load: async () => shopping,
      collect: () => new Promise<OfficeRun>(() => {}),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Everything collected' }),
    );
    await canvas.findByRole('button', { name: 'Marking collected…' });
  },
};

export const CancellationPending: Story = {
  args: {
    actions: {
      ...actions,
      load: async () => run,
      cancel: () => new Promise<OfficeRun>(() => {}),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Cancel this run' }),
    );
    await userEvent.click(
      canvas.getByRole('button', { name: 'Confirm cancellation' }),
    );
    await canvas.findByRole('button', { name: 'Cancelling…' });
  },
};

export const StaleAction: Story = {
  render: (args) => {
    let changed = false;
    return (
      <RunsPanel
        {...args}
        actions={{
          ...actions,
          load: async () => (changed ? shopping : run),
          close: async () => {
            changed = true;
            throw new ApiError(
              409,
              'This run changed. Review the latest state and try again.',
            );
          },
        }}
      />
    );
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Close requests now' }),
    );
    await canvas.findByRole('alert');
    await canvas.findByRole('heading', { name: 'Shopping list' });
  },
};

export const Collected: Story = { args: { linkedRunId: 'collected-run' } };
export const Cancelled: Story = { args: { linkedRunId: 'cancelled-run' } };
export const ShoppingAsAdministrator: Story = {
  args: {
    accountId: 'another-account',
    administrator: true,
    actions: {
      ...actions,
      load: async () => ({ ...shopping, shopping: undefined }),
    },
  },
};

const historyRun: OfficeRun = {
  ...collected,
  id: 'history-collected-run',
  title: 'Earlier espresso run',
};
const historyDetail: RunDetail = {
  run: historyRun,
  shopping: [
    {
      shop: 'coffee',
      item_id: 'espresso',
      name: 'Espresso',
      coffee_choice: 'blend',
      note: 'Extra hot',
      quantity: 2,
      unavailable_quantity: 1,
      collect_quantity: 1,
      contributions: [],
    },
  ],
  requests: [
    {
      id: 'history-request',
      name: 'Sample colleague',
      lines: [
        {
          id: 'history-line',
          shop: 'coffee',
          name: 'Espresso',
          coffee_choice: 'blend',
          note: 'Extra hot',
          quantity: 2,
          unavailable_quantity: 1,
          unit_price: '120.00',
        },
      ],
    },
  ],
};

export const HistoryWithOutcomes: Story = {
  args: {
    linkedRunId: historyRun.id,
    actions: {
      ...actions,
      history: async () => ({ runs: [historyRun], next_cursor: null }),
      detail: async () => historyDetail,
    },
  },
};

export const HistoryLoading: Story = {
  args: {
    actions: {
      ...actions,
      history: () => new Promise(() => {}),
    },
  },
};

export const HistoryCancelled: Story = {
  args: {
    linkedRunId: 'history-cancelled-run',
    actions: {
      ...actions,
      history: async () => ({
        runs: [
          {
            ...historyRun,
            id: 'history-cancelled-run',
            status: 'cancelled',
            cancelled_reason: 'The bakery closed early.',
          },
        ],
        next_cursor: null,
      }),
      detail: async () => ({
        run: {
          ...historyRun,
          id: 'history-cancelled-run',
          status: 'cancelled',
          cancelled_reason: 'The bakery closed early.',
        },
        shopping: [],
        requests: [],
      }),
    },
  },
};

export const HistoryError: Story = {
  args: {
    actions: {
      ...actions,
      history: async () => {
        throw new Error('Synthetic history failure');
      },
    },
  },
};

export const HistoryPagination: Story = {
  args: {
    actions: {
      ...actions,
      history: async (cursor) =>
        cursor
          ? {
              runs: [
                { ...historyRun, id: 'older-run', title: 'Older espresso run' },
              ],
              next_cursor: null,
            }
          : {
              runs: [historyRun],
              next_cursor: {
                before_ended_at: historyRun.ended_at!,
                before_id: historyRun.id,
              },
            },
      detail: async () => historyDetail,
    },
  },
};

const partialShopping: OfficeRun = {
  ...shopping,
  shopping: shopping.shopping?.map((group) => {
    if (group.item_id !== 'espresso') return group;
    return {
      ...group,
      unavailable_quantity: 1,
      collect_quantity: 2,
      contributions: group.contributions.map((contribution) => {
        if (contribution.request_id !== 'request-1') return contribution;
        return {
          ...contribution,
          unavailable_quantity: 1,
          collect_quantity: 1,
          lines: contribution.lines.map((line) => ({
            ...line,
            unavailable_quantity: 1,
            collect_quantity: 1,
          })),
        };
      }),
    };
  }),
};

export const UnavailableRecorded: Story = {
  args: {
    ...meta.args,
    actions: { ...actions, load: async () => partialShopping },
  },
};

export const UnavailableOutcome: Story = {
  render: (args) => {
    let current: OfficeRun = shopping;
    return (
      <RunsPanel
        {...args}
        actions={{
          ...actions,
          load: async () => current,
          setUnavailable: async (active, requestId, lineId, quantity) => {
            current = {
              ...active,
              revision: active.revision + 1,
              shopping: active.shopping?.map((group) => {
                const contributions = group.contributions.map(
                  (contribution) => ({
                    ...contribution,
                    lines: contribution.lines.map((line) =>
                      contribution.request_id === requestId &&
                      line.id === lineId
                        ? {
                            ...line,
                            unavailable_quantity: quantity,
                            collect_quantity: line.quantity - quantity,
                          }
                        : line,
                    ),
                  }),
                );
                const unavailable = contributions.reduce(
                  (sum, contribution) =>
                    sum +
                    contribution.lines.reduce(
                      (subtotal, line) => subtotal + line.unavailable_quantity,
                      0,
                    ),
                  0,
                );
                return {
                  ...group,
                  unavailable_quantity: unavailable,
                  collect_quantity: group.quantity - unavailable,
                  contributions: contributions.map((contribution) => {
                    const unavailableQuantity = contribution.lines.reduce(
                      (sum, line) => sum + line.unavailable_quantity,
                      0,
                    );
                    return {
                      ...contribution,
                      unavailable_quantity: unavailableQuantity,
                      collect_quantity:
                        contribution.quantity - unavailableQuantity,
                    };
                  }),
                };
              }),
            };
            return current;
          },
        }}
      />
    );
  },
};
