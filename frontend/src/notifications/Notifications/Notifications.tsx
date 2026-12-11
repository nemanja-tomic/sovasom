import { useEffect, useState } from 'react';
import { Postcard } from '@/design-system/Postcard/Postcard';
import { Button } from '@/design-system/Button/Button';

export type Categories = {
  new_runs: boolean;
  closing_reminders: boolean;
  joined_updates: boolean;
};
export type PushStatus = {
  preferences: Categories;
  public_key: string;
  device_enabled: boolean;
};
export type DeviceState =
  'unsupported' | 'denied' | 'available' | 'enabled' | 'expired';

export function Notifications({
  load,
  save,
  enable,
  disable,
  inspect,
}: {
  load: () => Promise<PushStatus>;
  save: (values: Categories) => Promise<unknown>;
  enable: (key: string) => Promise<void>;
  disable: () => Promise<void>;
  inspect: (registered: boolean) => Promise<DeviceState>;
}) {
  const [status, setStatus] = useState<PushStatus>();
  const [device, setDevice] = useState<DeviceState>('unsupported');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loadRevision, setLoadRevision] = useState(0);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const value = await load();
        const state = await inspect(value.device_enabled);
        if (active) {
          setStatus(value);
          setDevice(state);
          setError('');
        }
      } catch {
        if (active) setError('Could not load notification settings.');
      }
    }
    void refresh();
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, [load, inspect, loadRevision]);
  async function change(action: () => Promise<void>) {
    setPending(true);
    setError('');
    setNotice('');
    try {
      await action();
      setNotice('Notification settings saved.');
    } catch {
      setError(
        'Could not update notifications. Check browser settings and try again.',
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <Postcard tone="green">
      <section className="stack notifications" aria-label="Notifications">
        <h2>Notifications</h2>
        <p>
          Optional, best effort notifications. On iPhone (iOS 16.4 or later),
          add this app to your Home Screen, open it there, then enable
          notifications.
        </p>
        <p>
          {device === 'enabled'
            ? 'Enabled for this device and sign-in.'
            : device === 'denied'
              ? 'Permission denied or revoked. Change notification permission in device settings.'
              : device === 'unsupported'
                ? 'Push is unavailable here. You can still use the full app.'
                : device === 'expired'
                  ? 'This device subscription expired. Enable notifications to reconnect.'
                  : 'Notifications are off for this device.'}
        </p>
        {status && (
          <fieldset className="coffee-choice stack" disabled={pending}>
            <legend>Account-wide categories for all enabled devices</legend>
            {(
              [
                ['new_runs', 'New runs'],
                ['closing_reminders', 'Closing reminders'],
                ['joined_updates', 'Updates to runs I joined'],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={status.preferences[key]}
                  onChange={() =>
                    void change(async () => {
                      const preferences = {
                        ...status.preferences,
                        [key]: !status.preferences[key],
                      };
                      setStatus({ ...status, preferences });
                      try {
                        await save(preferences);
                      } catch (error) {
                        setStatus(status);
                        throw error;
                      }
                    })
                  }
                />
                {label}
              </label>
            ))}
            <p>
              Receive new runs, closing reminders and updates to runs you
              joined.
            </p>
          </fieldset>
        )}
        {status && (device === 'available' || device === 'expired') && (
          <Button
            disabled={pending || !status.public_key}
            onClick={() =>
              void change(async () => {
                try {
                  await enable(status.public_key);
                } finally {
                  setDevice(await inspect(true));
                }
              })
            }
          >
            Enable notifications
          </Button>
        )}
        {device === 'enabled' && (
          <Button
            disabled={pending}
            onClick={() =>
              void change(async () => {
                await disable();
                setDevice('available');
              })
            }
          >
            Disable on this device
          </Button>
        )}
        {status && !status.public_key && (
          <p>Device notifications are not configured yet.</p>
        )}
        {!status && !error && (
          <p role="status">Loading notification settings…</p>
        )}
        {pending ? (
          <p role="status">Saving notification settings…</p>
        ) : (
          notice && <p role="status">{notice}</p>
        )}
        {error && <p role="alert">{error}</p>}
        {!status && error && (
          <Button
            variant="secondary"
            onClick={() => {
              setError('');
              setLoadRevision((revision) => revision + 1);
            }}
          >
            Retry notification settings
          </Button>
        )}
      </section>
    </Postcard>
  );
}
