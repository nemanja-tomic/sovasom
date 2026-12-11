import type { Meta, StoryObj } from '@storybook/react-vite';
import { Menus } from '@/menus/Menus/Menus';
import { sampleMenus } from '@/menus/Menus/Menus.stories';
import { Profile } from '@/profile/Profile/Profile';
import { Notifications } from '@/notifications/Notifications/Notifications';
import profileStories from '@/profile/Profile/Profile.stories';
import notificationStories from '@/notifications/Notifications/Notifications.stories';
import { VisitDrafts } from '@/runs/VisitDrafts/VisitDrafts';
import { OfficeHome } from '@/office/OfficeHome/OfficeHome';
import { RunsPanel } from '@/runs/RunsPanel/RunsPanel';

import { Colleagues } from '@/colleagues/Colleagues/Colleagues';
const unavailable = async () => {
  throw new Error('Action unavailable');
};

export default {
  title: 'Office/Home',
  component: OfficeHome,
  decorators: [
    (Story, context) => {
      window.history.replaceState(
        {},
        '',
        context.parameters.navigationPath || '/runs',
      );
      return <Story />;
    },
  ],
  args: {
    account: {
      id: 'synthetic-story',
      display_name: 'Test colleague',
      email: 'colleague@example.com',
      is_administrator: true,
      is_menu_maintainer: true,
    },
    onSignOut: async () => {},
    runs: (
      <RunsPanel
        accountId="synthetic-story"
        administrator
        actions={{
          load: async () => null,
          history: async () => ({ runs: [], next_cursor: null }),
          announce: unavailable,
          cancel: unavailable,
          detail: unavailable,
          changeDeadline: unavailable,
          close: unavailable,
          collect: unavailable,
          setUnavailable: unavailable,
        }}
      />
    ),
  },
} satisfies Meta<typeof OfficeHome>;
type Story = StoryObj<typeof OfficeHome>;
export const Empty: Story = {};
export const Reconnecting: Story = {
  args: { notice: 'Connection lost. Reconnecting…' },
};
export const LongIdentity: Story = {
  args: {
    account: {
      id: 'synthetic-long',
      display_name: 'A colleague with a longer display name',
      email: 'a.long.email.address.for.layout@example.com',
      is_administrator: false,
      is_menu_maintainer: false,
    },
  },
};
export const SignOutPending: Story = {
  args: { onSignOut: () => new Promise(() => {}) },
};
export const SignOutError: Story = {
  args: {
    onSignOut: async () => {
      throw new Error('Offline');
    },
  },
};

export const MenusScreen: Story = {
  parameters: { navigationPath: '/menus' },
  args: { menus: <Menus load={async () => sampleMenus} /> },
};
export const MissingScreen: Story = {
  parameters: { navigationPath: '/missing-screen' },
};

export const ColleaguesScreen: Story = {
  parameters: { navigationPath: '/colleagues' },
  args: {
    colleagues: (
      <Colleagues
        load={async () => [
          {
            id: 'synthetic-colleague',
            display_name: 'Office colleague',
            email: 'office@example.com',
            is_administrator: false,
            is_menu_maintainer: true,
          },
        ]}
        create={async () => {
          throw new Error('Story action unavailable');
        }}
        save={async () => {
          throw new Error('Story action unavailable');
        }}
      />
    ),
  },
};
export const ColleaguesAccessLost: Story = {
  parameters: { navigationPath: '/colleagues' },
  args: {
    account: {
      id: 'synthetic-member',
      display_name: 'Office member',
      email: 'member@example.com',
      is_administrator: false,
      is_menu_maintainer: false,
    },
  },
};

export const AccountScreen: Story = {
  parameters: { navigationPath: '/account' },
  decorators: [
    (Story) => (
      <VisitDrafts>
        <Story />
      </VisitDrafts>
    ),
  ],
  args: {
    profile: (
      <>
        <Notifications {...notificationStories.args} />
        <Profile {...profileStories.args} leaveOffice={async () => {}} />
      </>
    ),
  },
};
export const AccountLoading: Story = {
  ...AccountScreen,
  args: {
    profile: (
      <Notifications
        {...notificationStories.args}
        load={() => new Promise(() => {})}
      />
    ),
  },
};
export const AccountFailure: Story = {
  ...AccountScreen,
  args: {
    profile: (
      <>
        <Notifications
          {...notificationStories.args}
          load={async () => {
            throw new Error('Could not load notification settings.');
          }}
        />
        <Profile {...profileStories.args} />
      </>
    ),
  },
};
export const AccountUnsupportedNotifications: Story = {
  ...AccountScreen,
  args: {
    profile: (
      <>
        <Notifications
          {...notificationStories.args}
          inspect={async () => 'unsupported'}
        />
        <Profile {...profileStories.args} />
      </>
    ),
  },
};
