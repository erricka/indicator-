/*
 * KHCOLO Atten: shows notifications that arrive while the page is closed (Firebase
 * Web Push), and opens the app when one is tapped. The same file is served by the
 * website (web/public) and the phone app's web version (mobile/public).
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { notification: { body: event.data ? event.data.text() : '' } };
  }
  const note = message.notification || {};
  const data = message.data || {};
  const tag = data.notification_id || undefined;
  const icon = new URL('/app/apple-touch-icon.png', self.registration.scope).href;
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(note.title || data.title || 'KHCOLO Atten', {
        body: note.body || data.body || '',
        icon,
        badge: icon,
        // Android shows a pop-up (not only an entry in the shade) for notifications that vibrate.
        vibrate: [200, 100, 200],
        timestamp: Date.now(),
        // One entry per notification: a repeat of the same one replaces it, and still alerts.
        tag,
        renotify: Boolean(tag),
        data,
      });
      // Open pages refresh their notification list straight away.
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      windows.forEach((w) => w.postMessage({ type: 'khatt-push-received', data }));
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const scope = self.registration.scope;
  // The website's scope (/) also covers the phone app's pages under /app/: leave those alone.
  const otherApp = scope.endsWith('/app/') ? null : new URL('app/', scope).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((w) => w.url.startsWith(scope) && !(otherApp && w.url.startsWith(otherApp)));
      if (open) {
        await open.focus();
        open.postMessage({ type: 'khatt-push-open', data });
        return;
      }
      const url = new URL(scope);
      if (data.notification_id) url.searchParams.set('notification', data.notification_id);
      await self.clients.openWindow(url.href);
    })(),
  );
});
