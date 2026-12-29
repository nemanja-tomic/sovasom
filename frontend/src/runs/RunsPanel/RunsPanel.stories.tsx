import { AnnouncementScreen } from '@/runs/AnnouncementScreen/AnnouncementScreen';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ApiError } from '@/shared/api/api';
import { RunDetails, RunHistory } from '@/runs/RunScreens/RunScreens';
import { RunsPanel, type RunActions } from '@/runs/RunsPanel/RunsPanel';
import type { OfficeRun, RunDetail } from '@/shared/api/api';

const run: OfficeRun = {
  id: 'synthetic-run',
  runner_id: 'synthetic-account',
  runner_name: 'Sample colleague',
  title: 'Tuesday morning — The Caffeinated Crumb Expedition',
  status: 'accepting',
  created_at: '2026-12-01T08:30:00+00:00',
  closes_at: new Date(Date.now() + 10 * 60_000).toISOString(),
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
const requests: RunActions['requests'] = () => ({
  menus: async () => [],
  load: async () => null,
  submit: async () => {
    throw new Error('Not used in this story.');
  },
  edit: async () => {
    throw new Error('Not used in this story.');
  },
  withdraw: async () => {},
});
const accepting: OfficeRun = { ...run, shopping: shopping.shopping };
export const AcceptingWithShoppingList: Story = {
  args: {
    ...meta.args,
    actions: { ...actions, requests, load: async () => accepting },
  },
};
export const AcceptingWithEmptyShoppingList: Story = {
  args: {
    ...meta.args,
    actions: {
      ...actions,
      requests,
      load: async () => ({ ...run, shopping: [] }),
    },
  },
};
export const MemberSubmittedRequest: Story = {
  args: {
    accountId: 'another-account',
    actions: {
      ...actions,
      load: async () => run,
      requests: (id) => ({
        ...requests(id),
        load: async () => ({
          id: 'own-request',
          revision: 1,
          estimated_total: '120.00',
          lines: [
            {
              id: 'line',
              item_id: 'espresso',
              name: 'Espresso',
              shop: 'coffee',
              coffee_choice: 'blend',
              quantity: 1,
              unit_price: '120.00',
              note: '',
              unavailable_quantity: 0,
              unavailable: false,
            },
          ],
        }),
      }),
    },
  },
};
export const AdministratorActiveRun: Story = {
  args: {
    ...meta.args,
    accountId: 'another-account',
    administrator: true,
    actions: { ...actions, requests, load: async () => run },
  },
};
export const Shopping: Story = {
  args: {
    ...meta.args,
    actions: { ...actions, load: async () => shopping },
  },
};
export const ShoppingUnavailableOutcome: Story = {
  render: (args) => {
    let current = shopping;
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
              shopping: current.shopping?.map((group) => {
                const contributions = group.contributions.map(
                  (contribution) => {
                    const lines = contribution.lines.map((line) =>
                      contribution.request_id === requestId &&
                      line.id === lineId
                        ? {
                            ...line,
                            unavailable_quantity: quantity,
                            collect_quantity: line.quantity - quantity,
                          }
                        : line,
                    );
                    const unavailable_quantity = lines.reduce(
                      (sum, line) => sum + line.unavailable_quantity,
                      0,
                    );
                    return {
                      ...contribution,
                      lines,
                      unavailable_quantity,
                      collect_quantity:
                        contribution.quantity - unavailable_quantity,
                    };
                  },
                );
                const unavailable_quantity = contributions.reduce(
                  (sum, line) => sum + line.unavailable_quantity,
                  0,
                );
                return {
                  ...group,
                  contributions,
                  unavailable_quantity,
                  collect_quantity: group.quantity - unavailable_quantity,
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
export const ShoppingUnavailableRecorded: Story = {
  args: {
    actions: {
      ...actions,
      load: async () => ({
        ...shopping,
        shopping: shopping.shopping?.map((group, index) =>
          index === 0
            ? {
                ...group,
                unavailable_quantity: 1,
                collect_quantity: group.quantity - 1,
              }
            : group,
        ),
      }),
    },
  },
};
export const ShoppingUnavailableDraft: Story = {
  args: { actions: { ...actions, load: async () => shopping } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText('3 × Espresso · blend'));
    const quantity = canvas.getByRole('spinbutton', {
      name: 'Unavailable quantity for Espresso requested by Sample colleague',
    });
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '1');
  },
};
export const ShoppingUnavailableRejected: Story = {
  args: {
    actions: {
      ...actions,
      load: async () => shopping,
      setUnavailable: async () => {
        throw new ApiError(
          422,
          'Unavailable quantity cannot exceed the requested quantity.',
          'unavailable_quantity_too_high',
        );
      },
    },
  },
  play: async (context) => {
    await ShoppingUnavailableDraft.play?.(context);
    const { canvas, userEvent } = context;
    await userEvent.click(
      canvas.getByRole('button', {
        name: 'Save unavailable quantity for Espresso requested by Sample colleague',
      }),
    );
    await canvas.findByRole('alert');
  },
};
export const ShoppingCollectionPending: Story = {
  args: {
    actions: {
      ...actions,
      load: async () => shopping,
      collect: () => new Promise(() => {}),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Everything collected' }),
    );
    await canvas.findByRole('button', { name: 'Marking collected…' });
  },
};
export const ShoppingCollectionRejected: Story = {
  args: {
    actions: {
      ...actions,
      load: async () => shopping,
      collect: async () => {
        throw new ApiError(
          409,
          'This run changed. Review the current list and try again.',
          'run_changed',
        );
      },
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Everything collected' }),
    );
    await canvas.findByRole('alert');
  },
};
export const DurationValidation: Story = {
  render: (args) => (
    <AnnouncementScreen
      load={args.actions.load}
      announce={args.actions.announce}
    />
  ),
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
  render: (args) => (
    <AnnouncementScreen
      load={args.actions.load}
      announce={args.actions.announce}
    />
  ),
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
  render: (args) => (
    <AnnouncementScreen
      load={args.actions.load}
      announce={args.actions.announce}
    />
  ),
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
  render: () => {
    let active = false;
    return (
      <AnnouncementScreen
        load={async () => (active ? run : null)}
        announce={async () => {
          active = true;
          throw new ApiError(
            409,
            'Another run is active.',
            'run_already_active',
          );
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
      requests,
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
              'run_changed',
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
    await canvas.findByRole('button', { name: 'Everything collected' });
  },
};

export const Collected: Story = {
  render: () => (
    <RunDetails id="collected-run" administrator load={actions.detail} />
  ),
};
export const Cancelled: Story = {
  render: () => (
    <RunDetails id="cancelled-run" administrator load={actions.detail} />
  ),
};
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
  render: (args) => (
    <RunDetails administrator id={historyRun.id} load={args.actions.detail} />
  ),
  args: {
    administrator: true,
    actions: {
      ...actions,
      history: async () => ({ runs: [historyRun], next_cursor: null }),
      detail: async () => historyDetail,
    },
  },
};

export const HistoryLoading: Story = {
  render: (args) => <RunHistory administrator load={args.actions.history} />,
  args: {
    administrator: true,
    actions: {
      ...actions,
      history: () => new Promise(() => {}),
    },
  },
};

export const HistoryCancelled: Story = {
  render: (args) => <RunHistory administrator load={args.actions.history} />,
  args: {
    administrator: true,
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
  render: (args) => <RunHistory administrator load={args.actions.history} />,
  args: {
    administrator: true,
    actions: {
      ...actions,
      history: async () => {
        throw new Error('Synthetic history failure');
      },
    },
  },
};

export const HistoryPagination: Story = {
  render: (args) => <RunHistory administrator load={args.actions.history} />,
  args: {
    administrator: true,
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
