import type { Meta, StoryObj } from '@storybook/react-vite';
import { App } from '@/app/App/App';

export default {
  title: 'Office/App',
  component: App,
  decorators: [
    (Story) => {
      window.history.replaceState({}, '', '/runs');
      return <Story />;
    },
  ],
} satisfies Meta<typeof App>;
export const SignedOut: StoryObj<typeof App> = {
  beforeEach: () => {
    const original = globalThis.fetch;
    globalThis.fetch = async () =>
      Response.json(
        { detail: 'Please sign in again.', code: 'sign_in_required' },
        { status: 401 },
      );
    return () => {
      globalThis.fetch = original;
    };
  },
};

function stubFetch(handler: typeof fetch) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  return () => {
    globalThis.fetch = original;
  };
}

export const Loading: StoryObj<typeof App> = {
  beforeEach: () => stubFetch(() => new Promise(() => {})),
};
export const Home: StoryObj<typeof App> = {
  beforeEach: () =>
    stubFetch(async (input) =>
      Response.json(
        String(input).endsWith('/notifications')
          ? {
              preferences: {
                new_runs: true,
                closing_reminders: true,
                joined_updates: true,
              },
              public_key: '',
              device_enabled: false,
            }
          : String(input).endsWith('/colleagues') ||
              String(input).endsWith('/menus')
            ? []
            : String(input).endsWith('/runs/active')
              ? null
              : String(input).endsWith('/home')
                ? {
                    active_run: null,
                    history: [],
                  }
                : String(input).endsWith('/runs/history')
                  ? { runs: [], next_cursor: null }
                  : {
                      account: {
                        id: 'synthetic-app',
                        email: 'colleague@example.com',
                        display_name: 'Test colleague',
                        is_administrator: true,
                        is_menu_maintainer: true,
                      },
                      csrf_token: 'synthetic-csrf',
                    },
      ),
    ),
};
export const AccessLost: StoryObj<typeof App> = {
  beforeEach: () =>
    stubFetch(async () =>
      Response.json(
        {
          detail: 'Your office access is no longer available.',
          code: 'office_access_ended',
        },
        { status: 403 },
      ),
    ),
};
export const ConnectionError: StoryObj<typeof App> = {
  beforeEach: () =>
    stubFetch(async () => {
      throw new TypeError('Network unavailable');
    }),
};

export const ExpiredCredential: StoryObj<typeof App> = {
  beforeEach: () =>
    stubFetch(async () =>
      Response.json(
        {
          detail:
            'Temporary password expired. Ask an office administrator for help.',
          code: 'temporary_password_expired',
        },
        { status: 403 },
      ),
    ),
};
