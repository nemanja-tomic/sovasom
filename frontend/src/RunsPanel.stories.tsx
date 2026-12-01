import type { Meta, StoryObj } from '@storybook/react-vite';
import userEvent from '@testing-library/user-event';
import { within } from '@testing-library/react';
import { ApiError } from './api';
import { RunsPanel, type RunActions } from './RunsPanel';
import type { OfficeRun } from './api';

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
};

const actions: RunActions = {
  load: async () => null,
  announce: async () => run,
  cancel: async () => ({ ...run, status: 'cancelled' }),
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
    administrator: true,
    actions: { ...actions, load: async () => run },
  },
};
export const Shopping: Story = {
  args: {
    ...meta.args,
    actions: { ...actions, load: async () => ({ ...run, status: 'shopping' }) },
  },
};
export const DurationValidation: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent
      .setup()
      .type(canvas.getByLabelText('Custom minutes (1–180)'), '181');
  },
};
export const CancellationConfirmation: Story = {
  args: { ...meta.args, actions: { ...actions, load: async () => run } },
  play: async ({ canvasElement }) => {
    await userEvent
      .setup()
      .click(
        within(canvasElement).getByRole('button', { name: 'Cancel this run' }),
      );
  },
};
export const AnnouncementPending: Story = {
  args: {
    ...meta.args,
    actions: { ...actions, announce: () => new Promise<OfficeRun>(() => {}) },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent
      .setup()
      .click(canvas.getByRole('button', { name: 'Announce a 15-minute run' }));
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
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent
      .setup()
      .click(canvas.getByRole('button', { name: 'Announce a 15-minute run' }));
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
