const PROXY_PATHS = ['/api', '/outputs'];

function isProxyPath(pathname) {
  return PROXY_PATHS.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (isProxyPath(url.pathname)) {
      const origin = String(env.API_ORIGIN || '').trim().replace(/\/+$/, '');
      if (!origin) {
        return Response.json(
          { error: { code: 'api_not_configured', message: 'The studio API is not connected yet.' } },
          { status: 503 },
        );
      }

      const target = new URL(`${url.pathname}${url.search}`, origin);
      const headers = new Headers(request.headers);
      headers.delete('host');

      const init = {
        method: request.method,
        headers,
        redirect: 'manual',
      };
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        init.body = request.body;
      }

      const upstream = await fetch(target.toString(), init);
      const responseHeaders = new Headers(upstream.headers);
      responseHeaders.set('Access-Control-Allow-Origin', '*');
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    }

    return env.ASSETS.fetch(request);
  },
};
