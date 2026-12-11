import type { Meta, StoryObj } from '@storybook/react-vite';
import { PushNotice } from '@/app/PushNotice/PushNotice';
const meta = {
  title: 'Office/PushNotice',
  component: PushNotice,
  decorators: [
    (Story) => (
      <div>
        <p>Foreground updates</p>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PushNotice>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Idle: Story = {};
export const Collected: Story = {
  play: async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    navigator.serviceWorker?.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'office-push',
          tag: 'collected-example',
          title: 'Items collected',
          run_id: 'example-run',
        },
      }),
    );
  },
};
