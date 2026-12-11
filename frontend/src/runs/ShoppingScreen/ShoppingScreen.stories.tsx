import type { Meta, StoryObj } from '@storybook/react-vite';
import { ShoppingScreen } from '@/runs/ShoppingScreen/ShoppingScreen';
import { ApiError, type OfficeRun } from '@/shared/api/api';
import type { RunActions } from '@/runs/RunsPanel/RunsPanel';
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

const actions = {
  detail: async () => ({
    run: shopping,
    shopping: shopping.shopping ?? [],
    requests: null,
  }),
  collect: async () => collected,
  setUnavailable: async (current) => current,
} satisfies Pick<RunActions, 'detail' | 'collect' | 'setUnavailable'>;
const meta = {
  title: 'Office/Runner list',
  component: ShoppingScreen,
  args: {
    id: run.id,
    accountId: 'synthetic-account',
    administrator: false,
    actions,
  },
} satisfies Meta<typeof ShoppingScreen>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Shopping: Story = {};
export const UnavailableRecorded: Story = {
  args: {
    actions: {
      ...actions,
      detail: async () => ({
        run: partialShopping,
        shopping: partialShopping.shopping ?? [],
        requests: null,
      }),
    },
  },
};
export const Loading: Story = {
  args: { actions: { ...actions, detail: () => new Promise(() => {}) } },
};
export const CollectionPending: Story = {
  args: { actions: { ...actions, collect: () => new Promise(() => {}) } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Everything collected' }),
    );
  },
};
export const Rejected: Story = {
  args: {
    actions: {
      ...actions,
      collect: async () => {
        throw new ApiError(
          409,
          'This run changed. Review the current list and try again.',
        );
      },
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Everything collected' }),
    );
  },
};
export const AdministratorWithoutRunner: Story = {
  args: { accountId: 'another-account', administrator: true },
};
export const Cancelled: Story = {
  args: {
    actions: {
      ...actions,
      detail: async () => ({ run: cancelled, shopping: null, requests: [] }),
    },
  },
};
export const Collected: Story = {
  args: {
    actions: {
      ...actions,
      detail: async () => ({ run: collected, shopping: null, requests: [] }),
    },
  },
};
export const AccessLost: Story = {
  args: {
    actions: {
      ...actions,
      detail: async () => {
        throw new ApiError(403, 'Office access unavailable.');
      },
    },
  },
};
export const UnavailableOutcome: Story = {
  render: (args) => {
    let current = shopping;
    return (
      <ShoppingScreen
        {...args}
        actions={{
          ...actions,
          detail: async () => ({
            run: current,
            shopping: current.shopping ?? [],
            requests: null,
          }),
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

export const UnavailableDraft: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText('3 × Espresso · blend'));
    const quantity = canvas.getByRole('spinbutton', {
      name: 'Unavailable quantity for Espresso requested by Sample colleague',
    });
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '1');
  },
};
