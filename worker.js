// Cloudflare Worker entry: serves the static app from ./public and proxies /api/* to the Vercel API.
// Configured by wrangler.toml ([assets] binding ASSETS, [vars] API_ORIGIN).
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      if (!env.API_ORIGIN) {
        return new Response(JSON.stringify({ error: 'API_ORIGIN is not configured.' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
      }
      const target = new URL(url.pathname + url.search, env.API_ORIGIN);
      return fetch(new Request(target, request));
    }
    return env.ASSETS.fetch(request);
  }
};
