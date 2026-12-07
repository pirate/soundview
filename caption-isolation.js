const app = new URL(self.registration.scope);

// Do not take over the open page or reload it. The headers only matter on
// the next navigation and when that page creates its transcription worker.
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== app.origin || !url.pathname.startsWith(app.pathname)) return;
  const path = url.pathname.slice(app.pathname.length);
  const page = request.mode === 'navigate' && (path === '' || path === 'index.html');
  // Both transcription engines start their own workers. Each worker
  // entry, including the nested WASM workers, needs the page's embedder policy.
  const worker = request.destination === 'worker'
    && /^(src\/transcription\/|assets\/).+\.js$/.test(path);
  if (!page && !worker) return;

  event.respondWith(fetch(request).then(response => {
    if (response.status !== 200) return response;
    const headers = new Headers(response.headers);
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }));
});
