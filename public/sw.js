/**
 * CamPass v6.0 — Zero-PII Web Push PWA Service Worker
 * - Chỉ xử lý thông báo đẩy Web Push (VAPID) và mở trang đích an toàn nội bộ.
 * - TUYỆT ĐỐI không cache HTML trang tài khoản / tin nhắn / lịch hẹn để chống lộ dữ liệu khi đổi tài khoản.
 */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'CamPass',
    body: 'Bạn có cập nhật mới trên CamPass.',
    url: '/messages',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.title === 'string') payload.title = parsed.title;
        if (typeof parsed.body === 'string') payload.body = parsed.body;
        if (typeof parsed.url === 'string' && parsed.url.startsWith('/')) {
          payload.url = parsed.url;
        }
      }
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/favicon.ico',
      badge: '/favicon.ico',
      data: { url: payload.url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawTarget = event.notification.data?.url;
  const safePath =
    typeof rawTarget === 'string' && rawTarget.startsWith('/') && !rawTarget.startsWith('//')
      ? rawTarget
      : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.navigate(safePath);
          return client.focus();
        }
      }
      return self.clients.openWindow(safePath);
    })
  );
});
