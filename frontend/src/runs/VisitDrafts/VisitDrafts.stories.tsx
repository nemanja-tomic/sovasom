import type { Meta, StoryObj } from '@storybook/react-vite';
import { VisitDrafts } from '@/runs/VisitDrafts/VisitDrafts';
import { OfficeHome } from '@/office/OfficeHome/OfficeHome';
import { Menus } from '@/menus/Menus/Menus';
import { sampleMenus } from '@/menus/Menus/Menus.stories';

export default {
  title: 'Office/Visit drafts',
  component: VisitDrafts,
  decorators: [
    (Story) => {
      window.history.replaceState({}, '', '/menus');
      return <Story />;
    },
  ],
  args: {
    children: (
      <OfficeHome
        account={{
          id: 'synthetic',
          display_name: 'Menu maintainer',
          email: 'maintainer@example.com',
          is_administrator: false,
          is_menu_maintainer: true,
        }}
        onSignOut={async () => {}}
        runs={<p>No active run.</p>}
        menus={
          <Menus
            load={async () => sampleMenus}
            save={async (_shop, id, values) => ({
              ...values,
              id: id || 'created',
              position: 0,
            })}
          />
        }
      />
    ),
  },
} satisfies Meta<typeof VisitDrafts>;
export const MenuDraft: StoryObj<typeof VisitDrafts> = {};
