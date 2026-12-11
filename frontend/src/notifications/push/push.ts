import type { DeviceState } from '@/notifications/Notifications/Notifications';

export async function inspectPush(registered: boolean): Promise<DeviceState> {
  if (
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  )
    return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const registration = await navigator.serviceWorker.getRegistration('/');
  const subscription = await registration?.pushManager.getSubscription();
  return subscription && registered && Notification.permission === 'granted'
    ? 'enabled'
    : registered
      ? 'expired'
      : 'available';
}

export async function enablePush(
  key: string,
  register: (value: PushSubscriptionJSON) => Promise<unknown>,
) {
  // Called directly from the Enable button; never prompt on mount or focus.
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Permission not granted');
  const registration = await navigator.serviceWorker.register('/sw.js', {
    scope: '/',
  });
  await navigator.serviceWorker.ready;
  // A new sign-in must get a new endpoint, rather than taking ownership of an old session.
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  const decoded = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: Uint8Array.from(decoded, (char) =>
      char.charCodeAt(0),
    ),
  });
  try {
    await register(subscription.toJSON());
  } catch (error) {
    await subscription.unsubscribe();
    throw error;
  }
}
export async function disablePush(remove: () => Promise<unknown>) {
  await remove();
  const registration = await navigator.serviceWorker.getRegistration('/');
  await (await registration?.pushManager.getSubscription())?.unsubscribe();
}
