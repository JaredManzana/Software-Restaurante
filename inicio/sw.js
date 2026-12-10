// Hace que la web funcione como app. Siempre pide primero a internet, así las actualizaciones
// llegan solas; la copia guardada solo se usa si no hay señal.
const CAJA = 'ohlala-v1';
const BASICO = ['./', 'nube.js', 'logo/negativo.svg?v=5', 'logo/titulos.otf', 'logo/app-192.png'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CAJA).then(c => c.addAll(BASICO)).catch(() => {}));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CAJA).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const pide = e.request;
  // Los datos (Supabase) y todo lo de otros sitios pasan directo, sin guardarse
  if (pide.method !== 'GET' || new URL(pide.url).origin !== location.origin) return;
  e.respondWith(fetch(pide.url, {cache:'no-cache', credentials:'same-origin'}).then(r => {
    if (r.ok) { const copia = r.clone(); caches.open(CAJA).then(c => c.put(pide.url, copia)); }
    return r;
  }).catch(async () => (await caches.match(pide.url)) || (await caches.match(pide.url, {ignoreSearch:true})) || Response.error()));
});
