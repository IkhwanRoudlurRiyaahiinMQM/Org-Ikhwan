/**
 * Service Worker OneSignal & PWA Ikhwan Roudlur Riyaahiin Minal Maqooshidil Qur'aanil Mubiin (Ikhwan)
 * Mendukung Push Notification OneSignal v16 berlogo resmi Ikhwan & instalasi Standalone (Network-First)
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

try {
  importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");
} catch (e) {}

const CACHE_VERSION = 'v2026.12.08.1654';
const CACHE_NAME = 'ikhwan-onesignal-static-' + CACHE_VERSION;
// Hanya cache aset ikon statis — DILARANG cache ./, ./index.html, atau respons API GAS agar UI & data selalu real-time
const STATIC_ICON_ASSETS = [
  './manifest.json',
  './logo.png',
  './logo-notif.png',
  './badge-notif.png',
  './apple-touch-icon.png',
  './favicon.ico',
  './favicon-32x32.png',
  './icon-192x192.png',
  './icon-512x512.png'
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

self.addEventListener('notificationclick', (event) => {
  if (!event || !event.notification) return;
  const notifData = event.notification.data || {};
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
        STATIC_ICON_ASSETS.map((asset) => cache.add(asset).catch(() => {}))
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME && (key.startsWith('ikhwan-onesignal-') || key.startsWith('mq12-onesignal-') || key.startsWith('mq12-pwa-'))) return caches.delete(key);
          return Promise.resolve();
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = event.request.url || '';
  // Bypass mutlak untuk API GAS, OneSignal, navigasi HTML, dan index.html
  if (
    url.includes('script.google.com') ||
    url.includes('googleusercontent.com') ||
    url.includes('onesignal.com') ||
    event.request.mode === 'navigate' ||
    url.endsWith('/') ||
    url.includes('index.html') ||
    url.includes('version.json')
  ) {
    return;
  }
  const isStaticIcon = /\.(png|ico|svg|webp)(\?.*)?$/i.test(url);
  if (!isStaticIcon) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      });
    })
  );
});
