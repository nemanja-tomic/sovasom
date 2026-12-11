import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import {
  Notifications,
  type DeviceState,
} from '@/notifications/Notifications/Notifications';

const preferences = {
  new_runs: true,
  closing_reminders: true,
  joined_updates: true,
};
function setup(state: DeviceState = 'available') {
  const props = {
    load: async () => ({
      preferences,
      public_key: 'synthetic',
      device_enabled: false,
    }),
    save: vi.fn(async () => {}),
    enable: vi.fn(async () => {}),
    disable: vi.fn(async () => {}),
    inspect: async () => state,
  };
  render(<Notifications {...props} />);
  return props;
}
test('enables only after a gesture and saves independent account categories', async () => {
  const props = setup();
  const button = await screen.findByRole('button', {
    name: 'Enable notifications',
  });
  expect(props.enable).not.toHaveBeenCalled();
  await userEvent.click(screen.getByLabelText('New runs'));
  await waitFor(() =>
    expect(props.save).toHaveBeenCalledWith({
      ...preferences,
      new_runs: false,
    }),
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'Notification settings saved.',
  );
  await userEvent.click(button);
  expect(props.enable).toHaveBeenCalledWith('synthetic');
});
test.each(['unsupported', 'denied'] as const)(
  '%s preserves settings without a prompt',
  async (state) => {
    const props = setup(state);
    expect(await screen.findByLabelText('New runs')).toBeChecked();
    expect(
      screen.queryByRole('button', { name: 'Enable notifications' }),
    ).not.toBeInTheDocument();
    expect(props.enable).not.toHaveBeenCalled();
  },
);

test('notification loading failures offer a retry', async () => {
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({
      preferences,
      public_key: 'synthetic',
      device_enabled: false,
    });
  render(
    <Notifications
      load={load}
      inspect={async () => 'unsupported'}
      save={async () => {}}
      enable={async () => {}}
      disable={async () => {}}
    />,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not load notification settings.',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Retry notification settings' }),
  );
  expect(await screen.findByLabelText('New runs')).toBeChecked();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
