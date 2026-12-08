/**
 * Service Worker Ikhwan Roudlur Riyaahiin Minal Maqooshidil Qur'aanil Mubiin (Ikhwan - PWA)
 * Mendukung instalasi native web app (Standalone), Push Notification berlogo resmi Ikhwan, & caching offline (Network-First)
 */

// Helper Terpusat Ikon Notifikasi Resmi Ikhwan (URL Absolut untuk Android/Desktop PWA)
function getMq12NotifDefaultIcons() {
  const baseUrl = (typeof self !== 'undefined' && self.location ? self.location.href : '').replace(/[^/]*$/, '');
  return {
    icon: new URL('logo-notif.png', baseUrl).href,
    badge: new URL('badge-notif.png', baseUrl).href
  };
}

function withMq12NotifIcons(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const defaultIcons = getMq12NotifDefaultIcons();
  return Object.assign({}, defaultIcons, opts, {
    icon: (opts.icon && /^https?:\/\//i.test(String(opts.icon)) && String(opts.icon).indexOf('icon-192x192.png') === -1)
      ? String(opts.icon)
      : defaultIcons.icon,
    badge: (opts.badge && /^https?:\/\//i.test(String(opts.badge)))
      ? String(opts.badge)
      : defaultIcons.badge
  });
}

// Bungkus self.registration.showNotification agar SEMUA notifikasi (termasuk SDK pihak ketiga) selalu berlogo resmi Ikhwan
(function wrapRegistrationShowNotification() {
  try {
    if (self.registration && typeof self.registration.showNotification === 'function' && !self.registration.__mq12WrappedShowNotif) {
      const origShowNotification = self.registration.showNotification.bind(self.registration);
      self.registration.showNotification = function(title, options) {
        return origShowNotification(String(title || 'Ikhwan 4'), withMq12NotifIcons(options));
      };
      self.registration.__mq12WrappedShowNotif = true;
    }
  } catch (e) {}
})();

function sendMq12Notification(title, options) {
  return self.registration.showNotification(String(title || 'Ikhwan 4'), withMq12NotifIcons(options));
}
self.sendMq12Notification = sendMq12Notification;

// Import OneSignal jika tersedia di hosting
try {
  importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");
} catch (e) {}

const CACHE_VERSION = 'v2026.12.08.1654';
const CACHE_NAME = 'ikhwan-' + CACHE_VERSION;
// Hanya precache aset ikon statis & manifest — DILARANG precache ./, ./index.html, atau ./version.json agar build terbaru langsung aktif
const ASSETS_TO_CACHE = [
  './manifest.json',
  './logo.png',
  './logo-notif.png',
  './badge-notif.png',
  './apple-touch-icon.png',
  './apple-touch-icon-152x152.png',
  './apple-touch-icon-167x167.png',
  './favicon.ico',
  './favicon-32x32.png',
  './icon-192x192.png',
  './icon-512x512.png',
  './og-preview.jpg'
];

self.addEventListener('message', (event) => {
  if (event && event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (event && event.data && event.data.type === 'SHOW_MQ12_NOTIFICATION') {
    event.waitUntil(
      sendMq12Notification(event.data.title || 'Ikhwan 4', event.data.options || {})
    );
  }
});

self.addEventListener('push', (event) => {
  if (!event || !event.data) return;
  let payload = null;
  try {
    payload = event.data.json();
  } catch (e) {
    try {
      const txt = event.data.text();
      if (txt) payload = { title: 'Ikhwan 4', body: txt };
    } catch (e2) {}
  }
  if (!payload || typeof payload !== 'object') return;
  // Lewatkan payload milik OneSignal SDK agar tidak muncul notifikasi ganda (ikon tetap dibungkus oleh wrapper showNotification)
  if (payload.custom && payload.custom.i) return;

  const title = payload.title || payload.judul || 'Ikhwan 4';
  const body = payload.body || payload.pesan || payload.alert || '';
  const targetUrl = (payload.data && payload.data.url) || payload.url || './index.html';
  event.waitUntil(
    sendMq12Notification(title, {
      body: body,
      icon: payload.icon,
      badge: payload.badge,
      tag: payload.tag || 'mq12-push',
      data: Object.assign({}, payload.data || {}, { url: targetUrl })
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  if (!event || !event.notification) return;
  const notifData = event.notification.data || {};
  // Biarkan OneSignal menangani klik jika payload membawa identitas klik OneSignal
  if (notifData && (notifData.onesignalId || (notifData.custom && notifData.custom.i))) return;
  event.notification.close();
  const baseUrl = (typeof self !== 'undefined' && self.location ? self.location.href : '').replace(/[^/]*$/, '');
  const isOtaNotif = notifData.action === 'ota_update' || notifData.tab === 'akun' || event.notification.tag === 'mq12-ota-update';
  const rawDest = notifData.url || (isOtaNotif ? './?tab=akun#akun' : './');
  const targetUrl = new URL(rawDest, baseUrl).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if (client && client.url && client.url.indexOf(baseUrl) === 0 && 'focus' in client) {
          try {
            if (typeof client.postMessage === 'function') {
              client.postMessage({ type: 'MQ12_DEEP_LINK', tab: isOtaNotif ? 'akun' : (notifData.tab || ''), action: notifData.action || '', url: targetUrl });
            }
          } catch (ePm) {}
          const focusPromise = client.focus();
          if (typeof client.navigate === 'function' && client.url !== targetUrl) {
            return focusPromise.then(() => client.navigate(targetUrl).catch(() => client));
          }
          return focusPromise;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.all(
        ASSETS_TO_CACHE.map((asset) =>
          cache.add(asset).catch((err) => {
            console.warn('[SW Install Cache Warning]', asset, err);
          })
        )
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          // Hapus semua cache lama selain versi aktif (IndexedDB OneSignal tidak tersentuh oleh Cache API)
          if (key !== CACHE_NAME) return caches.delete(key);
          return Promise.resolve();
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  // Hanya intercept request GET
  if (event.request.method !== 'GET') return;

  // Lewatkan panggilan API sensitif & pihak ketiga secara live (DILARANG cache respon API/token!)
  const url = event.request.url || '';
  if (
    url.includes('script.google.com') ||
    url.includes('script.googleusercontent.com') ||
    url.includes('googleapis.com') ||
    url.includes('onesignal.com') ||
    url.includes('/api/') ||
    url.includes('token=') ||
    (event.request.headers && event.request.headers.has('Authorization'))
  ) {
    return;
  }

  // DILARANG cache version.json: selalu ambil langsung dari jaringan tanpa cache
  if (url.includes('version.json')) {
    event.respondWith(fetch(event.request, { cache: 'no-store' }));
    return;
  }

  // Network-First MURNI (tanpa cache stale) untuk navigasi HTML, index.html, manifest.json & sw.js
  const isNavOrHtmlOrJson = event.request.mode === 'navigate' || url.endsWith('/index.html') || url.endsWith('/') || url.includes('sw.js') || url.includes('OneSignalSDKWorker.js') || url.includes('manifest.json');
  if (isNavOrHtmlOrJson) {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' }).catch(() => caches.match(event.request))
    );
    return;
  }

  // Untuk aset ikon/gambar statis saja: network-first dengan fallback cache
  const isStaticAsset = /\.(png|ico|svg|webp)(\?.*)?$/i.test(url);
  if (!isStaticAsset) return;
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(event.request).then((cachedResponse) => {
          if (cachedResponse) return cachedResponse;
          if (event.request.headers.get('accept') && event.request.headers.get('accept').includes('text/html')) {
            return caches.match('./index.html');
          }
          return undefined;
        });
      })
  );
});
