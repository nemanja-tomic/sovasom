import type { Meta, StoryObj } from '@storybook/react-vite';
import { AnnouncementScreen } from '@/runs/AnnouncementScreen/AnnouncementScreen';
import type { OfficeRun } from '@/shared/api/api';
const meta = {
  title: 'Office/Announcement screen',
  component: AnnouncementScreen,
  args: {
    load: async (): Promise<OfficeRun | null> => null,
    announce: () => new Promise<OfficeRun>(() => {}),
  },
} satisfies Meta<typeof AnnouncementScreen>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Empty: Story = {};
export const Loading: Story = { args: { load: () => new Promise(() => {}) } };
export const Validation: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(
      await canvas.findByLabelText('Custom minutes (1–180)'),
      '181',
    );
  },
};
export const Pending: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Announce a 15-minute run' }),
    );
    await canvas.findByText('Announcing…');
  },
};
