import type { Meta, StoryObj } from '@storybook/react-vite';
import { ShopList } from '@/runs/ShopList/ShopList';
import type { ShoppingGroup } from '@/shared/api/api';

const contribution = (
  request_id: string,
  name: string,
  quantity: number,
  line: string,
) => ({
  request_id,
  name,
  quantity,
  unavailable_quantity: 0,
  collect_quantity: quantity,
  lines: [
    {
      id: `${request_id}-line`,
      name: line,
      quantity,
      unavailable_quantity: 0,
      collect_quantity: quantity,
    },
  ],
  submitted_names: { [line]: quantity },
});

const lines: ShoppingGroup[] = [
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
      contribution('request-1', 'Sample colleague', 2, 'Espresso'),
      contribution('request-2', 'Another colleague', 1, 'House espresso'),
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
      contribution('request-1', 'Sample colleague', 2, 'Croissant'),
    ],
  },
];

const meta = {
  title: 'Office/Shop list',
  component: ShopList,
  args: {
    lines,
    notice: 'Requests still open — list may change until 08:45',
  },
} satisfies Meta<typeof ShopList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ReadOnly: Story = {};
export const Empty: Story = { args: { lines: [] } };
