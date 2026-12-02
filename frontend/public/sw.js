/* Original, visible Web Push: foreground clients do not suppress notification display. */
self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(
    Promise.all([
      self.clients.matchAll({ type: 'window' }).then((clients) => {
        for (const client of clients)
          client.postMessage({ ...data, type: 'office-push' });
      }),
      self.registration.showNotification(data.title || 'Office run', {
        body: data.body || 'Open the office for the current run.',
        tag: data.tag || 'office-run',
        icon: '/icon-192.png',
        data: { url: data.url || '/' },
      }),
    ]),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data.url, self.location.origin);
  if (target.origin !== self.location.origin) return;
  // Navigation starts the app afresh and checks the current authenticated session.
  event.waitUntil(self.clients.openWindow(target.href));
});
