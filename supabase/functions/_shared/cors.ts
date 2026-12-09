const LOCAL_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

function httpsHost(origin: string): string {
  try {
    const url = new URL(origin);
    return url.protocol === 'https:' ? url.hostname : '';
  } catch {
    return '';
  }
}

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const site = Deno.env.get('SITE_URL') || '';
  const host = httpsHost(origin);
  const allowed =
    LOCAL_ORIGINS.has(origin) ||
    (site !== '' && origin === site) ||
    origin.endsWith('.netlify.app') ||
    host === 'ofi-app.pl' ||
    host.endsWith('.ofi-app.pl');

  return {
    'Access-Control-Allow-Origin': allowed ? origin : 'http://localhost:5173',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(req),
      'Content-Type': 'application/json',
    },
  });
}
