// Network-only service worker. The fallback is embedded generic UI, not a
// cached app page. Never intercept API, auth, files, or query-string URLs.
// Do not use Cache Storage, IndexedDB, background sync, or clients.claim().
const offlinePage = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#153e30"><title>PayFence — Connection unavailable</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f6f1;color:#173d30;font:16px/1.55 system-ui,sans-serif}main{min-height:100vh;min-height:100dvh;display:grid;place-content:center;justify-items:center;padding:max(24px,env(safe-area-inset-top)) max(24px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left));gap:24px}header{font-size:24px;font-weight:750;letter-spacing:-.6px}section{width:min(100%,360px);padding:28px 22px;background:#fff;border:1px solid #dce6d9;border-radius:20px;text-align:center}h1{font-size:24px;line-height:1.2;margin:0 0 12px}p{color:#53665b;margin:0 0 20px}a{display:grid;place-items:center;min-height:48px;color:#fff;background:#174b38;text-decoration:none;border-radius:10px;font-weight:650}a:focus-visible{outline:3px solid #789541;outline-offset:4px}small{display:block;margin-top:14px;color:#53665b}
</style></head><body><main><header>PayFence</header><section><h1>You're not connected</h1><p>Connect to the internet and try again to securely open your renewal tracker.</p><a href="/">Try again</a><small>Your account records are not stored for offline access.</small></section></main></body></html>`;

// Only the exact home-page navigation is eligible. A normal HTTP response
// (including redirects, Access challenges, 401/403 and 5xx) is returned as-is.
// This fallback cannot establish a session, show data, or replace auth links.
self.addEventListener('fetch', event => {
 const request = event.request;
 if (request.method !== 'GET' || request.mode !== 'navigate' || request.url !== self.location.origin + '/') return;
 // Preserve the original navigation request, including its redirect and
 // cookie handling. The home response has an explicit no-store header.
 event.respondWith(fetch(request).catch(() => new Response(offlinePage, {
  status:503,
  headers:{
   'Content-Type':'text/html; charset=utf-8',
   'Cache-Control':'no-store',
   'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
   'Referrer-Policy':'no-referrer',
   'X-Content-Type-Options':'nosniff',
   'X-Frame-Options':'DENY'
  }
 })));
});
