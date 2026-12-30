// Retire only the legacy /secretary/ PWA. No application or database access.
const scope = new URL(self.registration.scope);
const offline = '<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>旧タスク受信箱終了</title><h1>旧タスク受信箱は終了しました</h1><p>独立版 AI INBOX をご利用ください。</p></html>';
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key.startsWith('ai-inbox-static-')) await caches.delete(key);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname) || event.request.method !== 'GET') return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(new URL('index.html', scope), {cache:'no-store'}).then(response => {
      if (!response.ok) throw new Error('Retired');
      return response;
    }).catch(() => new Response(offline, {headers:{'Content-Type':'text/html; charset=utf-8'}})));
  } else {
    event.respondWith(new Response('Retired', {status:410}));
  }
});
