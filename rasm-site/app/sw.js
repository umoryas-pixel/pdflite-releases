/* Install a complete app before retiring the last working version. Only Rasm's
   static assets are cached. No user PDFs, checkout pages or API responses. */
const version = '1.0.15-71f6ddbcd94c';
const scope = self.registration.scope;
const C = 'pdflite-' + (version.startsWith('__') ? '1.0.9-dev' : version);
const asset = path => new URL(path, scope).href;
const offlineFiles = [
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
  'pdfjs/pdf.min.mjs', 'pdfjs/pdf.worker.min.mjs', 'pdfjs/jbig2.wasm', 'pdfjs/openjpeg.wasm',
  'pdfjs/qcms_bg.wasm', 'pdfjs/jbig2_nowasm_fallback.js', 'pdfjs/openjpeg_nowasm_fallback.js'
];
async function installShell() {
  const index = await fetch(asset('index.html'), {cache:'reload'});
  if (!index.ok) throw Error('Rasm index missing');
  const html = await index.clone().text();
  const paths = new Set(offlineFiles);
  // Read the same HTML the offline viewer will open. Pick up new modules automatically.
  for (const tag of html.match(/<(?:script|link)\b[^>]*>/gi) || []) {
    const match = tag.match(/\b(?:src|href)\s*=\s*["']([^"']+)["']/i);
    if (match && /\.(?:css|m?js)$/i.test(match[1])) {
      if (!asset(match[1]).startsWith(scope)) throw Error('Unexpected remote shell file');
      paths.add(match[1]);
    }
  }
  if (!paths.has('app.js') || !paths.has('app.css')) throw Error('Incomplete Rasm shell');
  const cache = await caches.open(C);
  await cache.addAll([...paths].map(p => new Request(asset(p), {cache:'reload'})));
  await cache.put(asset('index.html'), index);
  await self.skipWaiting();
}
self.addEventListener('install', event => event.waitUntil(installShell()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => k.startsWith('pdflite-') && k !== C).map(k => caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const r = event.request;
  if (r.method !== 'GET' || !r.url.startsWith(scope)) return;
  const url = new URL(r.url);
  const page = r.mode === 'navigate' && [scope,asset('index.html')].includes(url.origin + url.pathname);
  if (!page && url.search) return;
  event.respondWith((async () => {
    const cache = await caches.open(C);
    const hit = await cache.match(page ? asset('index.html') : r);
    if (hit) return hit;
    const res = await fetch(r);
    // Language models are large. Cache them only once that language has been requested.
    if (res.ok && r.url.startsWith(asset('ocr/')) && /\.(js|wasm|traineddata\.gz)$/.test(url.pathname)) {
      try { await cache.put(r,res.clone()); } catch (_) { /* still return the online response */ }
    }
    return res;
  })());
});
