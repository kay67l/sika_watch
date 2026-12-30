'use strict';
/* Keeps the empty screens on the device so Sika Watch opens at once, and shows alerts. It never keeps an answer from /api/.
   BUILD is written by backend/scripts/stamp.mjs on every deploy: when a file changes, browsers notice and update themselves. */
const BUILD = 'bb669e96fed8';
const SHELL = ['/', '/app.css', '/app.js', '/config.js', '/vendor/qrcode.js', '/fonts/outfit.woff2', '/fonts/dmsans.woff2', '/icons/app-icon.svg', '/icons/icon-192.png', '/manifest.webmanifest'];
const NAME = 'sika-' + BUILD;
self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== NAME).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !SHELL.includes(u.pathname)) return;
  e.respondWith(caches.open(NAME).then(c => c.match(u.pathname)).then(r => r || fetch(e.request)));
});
// The push itself is empty, so nobody in between can read anything
self.addEventListener('push', e => e.waitUntil(self.registration.showNotification('Sika Watch', { body: 'Something happened in your shop. Open Sika Watch to see it.', icon: '/icons/icon-192.png', badge: '/icons/badge.png', tag: 'sika', renotify: true })));
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => l.length ? l[0].focus() : self.clients.openWindow('/'))); });
