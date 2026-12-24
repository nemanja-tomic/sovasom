import type { Meta, StoryObj } from '@storybook/react-vite';
import { RequestGrid } from '@/requests/RequestGrid/RequestGrid';
import { ApiError, type RequestSummary, type ShopMenu } from '@/shared/api/api';

const menus: ShopMenu[] = [
  {
    id: 'coffee',
    name: 'Coffee shop',
    items: ['Espresso', 'Flat white', 'Cappuccino'].map((name, position) => ({
      name,
      id: name,
      position,
      kind: 'coffee',
      available: true,
      retired: false,
      price: null,
      blend_price: '120.00',
      specialty_price: '180.00',
    })),
  },
  {
    id: 'bakery',
    name: 'Bakery',
    items: ['Croissant', 'Roll', 'Baguette'].map((name, position) => ({
      name,
      id: name,
      position,
      kind: 'other',
      available: true,
      retired: false,
      price: '150.00',
      blend_price: null,
      specialty_price: null,
    })),
  },
];
const saved: RequestSummary = {
  id: 'sample',
  revision: 1,
  estimated_total: '300.00',
  lines: (['specialty', 'blend'] as const).map((choice) => ({
    id: choice,
    item_id: 'Espresso',
    name: 'Espresso',
    coffee_choice: choice,
    note: '',
    quantity: 1,
    unit_price: choice === 'specialty' ? '180.00' : '120.00',
    unavailable: false,
    unavailable_quantity: 0,
    shop: 'coffee',
  })),
};
const actions = {
  menus: async () => menus,
  load: async () => null,
  submit: () => new Promise<RequestSummary>(() => {}),
  edit: () => new Promise<RequestSummary>(() => {}),
  withdraw: async () => {},
};
const meta = {
  title: 'Office/Request grid',
  component: RequestGrid,
  args: {
    actions,
    locked: false,
    runId: 'story',
    deadline: Date.parse('2099-01-01'),
  },
} satisfies Meta<typeof RequestGrid>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Empty: Story = {
  args: { actions: { ...actions, menus: async () => [] } },
};
export const Partial: Story = {
  args: { actions: { ...actions, menus: async () => menus.slice(0, 1) } },
};
export const Full: Story = {
  args: { actions: { ...actions, load: async () => saved } },
};
export const Saving: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Add Espresso Specialty' }),
    );
  },
};
const extraItems = (shop: ShopMenu) => ({
  ...shop,
  items: [
    ...shop.items,
    ...shop.items.map((item) => ({
      ...item,
      id: `${item.id} 2`,
      name: `${item.name} 2`,
      position: item.position + 3,
    })),
  ],
});
const large = menus.map(extraItems);
export const Expanded: Story = {
  args: { actions: { ...actions, menus: async () => large } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Load more' }),
    );
  },
};
export const Filtered: Story = {
  args: { actions: { ...actions, menus: async () => large } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Bakery' }),
    );
  },
};
export const UnavailableSaved: Story = {
  args: {
    actions: {
      ...actions,
      menus: async () => [
        {
          ...menus[0],
          items: menus[0].items.map((item) => ({
            ...item,
            available: item.name !== 'Espresso',
          })),
        },
        menus[1],
      ],
      load: async () => saved,
    },
  },
};
/** The first load returns the saved request, then the check uses `confirm`. */
function failingSave(
  confirm: () => Promise<RequestSummary | null>,
  problem = new Error('Network error'),
) {
  let loads = 0;
  return {
    ...actions,
    load: () => (loads++ ? confirm() : Promise.resolve(saved)),
    edit: () => Promise.reject(problem),
  };
}
const addSpecialty: Story['play'] = async ({ canvas, userEvent }) => {
  await userEvent.click(
    await canvas.findByRole('button', { name: 'Add Espresso Specialty' }),
  );
};
export const Checking: Story = {
  args: {
    actions: failingSave(() => Promise.reject(new Error('Offline'))),
  },
  play: addSpecialty,
};
export const Mismatch: Story = {
  args: { actions: failingSave(async () => ({ ...saved, revision: 2 })) },
  play: addSpecialty,
};
export const MissedClosing: Story = {
  args: {
    actions: failingSave(
      async () => saved,
      new ApiError(409, 'Requests are closed for this run.', 'requests_closed'),
    ),
  },
  play: addSpecialty,
};
