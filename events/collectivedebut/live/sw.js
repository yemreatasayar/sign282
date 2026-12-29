'use strict';

const CACHE = 'sign282-live-2026-12-27-v25';
const ASSETS = [
  './', './index.html', './app.js', './phone-panel.js', './qrcode.js', './remote.html', './remote-online.js', './audio-worklet.js', './spectrum.js',
  './stage-renderer.js', './distorted-tv.js',
  './assets/stage-tubes-off.jpg', './assets/stage-light-1.png', './assets/stage-light-2.png',
  './assets/stage-light-3.png', './assets/stage-light-4.png', './assets/stage-light-5.png',
  ...Array.from({length:5}, (_, i) => './assets/stage-v2-light-'+(i+1)+'.png')
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS.map(url => new Request(url, {cache: 'reload'})))).then(() => self.skipWaiting()));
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
