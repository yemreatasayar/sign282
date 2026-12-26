'use strict';

const CACHE = 'sign282-live-2026-12-26-v1';
const ASSETS = [
  './', './index.html', './app.js', './audio-worklet.js', './spectrum.js',
  './stage-renderer.js', './projection.html', './projection.js',
  './assets/base-detailed-dark.png', './assets/tube-1.png', './assets/tube-2.png',
  './assets/tube-3.png', './assets/tube-4.png', './assets/tube-5.png'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('sign282-live-') && key !== CACHE).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(caches.match(request, {ignoreSearch: true}).then(cached => cached || fetch(request)));
});
