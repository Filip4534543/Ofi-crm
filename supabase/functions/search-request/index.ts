import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';
import { corsHeaders, json } from '../_shared/cors.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  const authHeader = req.headers.get('Authorization') || '';
  const userClient = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } },
  );
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json(req, { error: 'Wymagane logowanie' }, 401);

  let body: { keyword?: string; city?: string; has_website?: string; min_reviews?: number };
  try {
    body = await req.json();
  } catch {
    return json(req, { error: 'Niepoprawne dane' }, 400);
  }

  const hasWebsite = body.has_website === 'tak' ? 'tak' : 'nie';
  const parsedReviews = Number(body.min_reviews);
  const minReviews = Number.isFinite(parsedReviews) ? Math.max(0, Math.min(100000, Math.round(parsedReviews))) : 5;

  const { data: search, error: startError } = await userClient.rpc('start_search', {
    p_keyword: body.keyword ?? '',
    p_city: body.city ?? '',
    p_has_website: hasWebsite,
    p_min_reviews: minReviews,
  });
  if (startError) {
    const message = startError.message.includes('search_busy')
      ? 'Masz już uruchomione wyszukiwanie.'
      : 'Podaj słowo kluczowe i miasto (2–80 znaków).';
    return json(req, { error: message }, 400);
  }

  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  const webhook = Deno.env.get('N8N_SEARCH_WEBHOOK_URL')
    || 'https://jingling-karate-giving.ngrok-free.dev/webhook-test/6a4d2cab-b7d7-4267-968b-95018792ff5d';
  const secret = Deno.env.get('N8N_OUTBOUND_SECRET') || '';
  const projectUrl = Deno.env.get('SUPABASE_URL') || '';
  const callback = `${projectUrl}/functions/v1/n8n-leads`;

  if (!webhook) {
    await admin.rpc('complete_search', {
      p_search_id: search.id,
      p_status: 'failed',
      p_error: 'Brak konfiguracji n8n',
    });
    return json(req, { error: 'Nie udało się uruchomić wyszukiwania. Spróbuj ponownie.' }, 502);
  }

  const payload = {
    search_id: search.id,
    keyword: search.keyword,
    city: search.city,
    requested_by: userData.user.email,
    callback_url: callback,
    has_website: hasWebsite,
    min_reviews: minReviews,
  };
  const headers: Record<string, string> = {};
  if (secret) headers['x-webhook-secret'] = secret;
  if (webhook.includes('ngrok')) headers['ngrok-skip-browser-warning'] = '1';

  async function callWebhook(method: 'POST' | 'GET') {
    const target = new URL(webhook);
    if (method === 'GET') {
      for (const [key, value] of Object.entries(payload)) target.searchParams.set(key, String(value ?? ''));
    }
    return await fetch(target, {
      method,
      headers: method === 'POST' ? { ...headers, 'Content-Type': 'application/json' } : headers,
      body: method === 'POST' ? JSON.stringify(payload) : undefined,
    });
  }

  let response: Response;
  try {
    response = await callWebhook('POST');
    if (!response.ok) {
      const detail = await response.clone().text();
      if (detail.includes('not registered for POST') && detail.includes('GET')) {
        response = await callWebhook('GET');
      }
    }
  } catch {
    await admin.rpc('complete_search', {
      p_search_id: search.id,
      p_status: 'failed',
      p_error: 'Brak odpowiedzi n8n',
    });
    return json(req, { error: 'Webhook n8n nie odpowiedział. Sprawdź, czy ngrok działa i czy w n8n włączone jest „Listen for test event”.' }, 502);
  }

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    await admin.rpc('complete_search', {
      p_search_id: search.id,
      p_status: 'failed',
      p_error: detail || `HTTP ${response.status}`,
    });
    const hint = detail.includes('not registered')
      ? 'Webhook testowy nie nasłuchuje. W n8n otwórz workflow i kliknij „Listen for test event”.'
      : 'Nie udało się uruchomić wyszukiwania. Spróbuj ponownie.';
    return json(req, { error: hint }, 502);
  }

  await admin.rpc('complete_search', {
    p_search_id: search.id,
    p_status: 'running',
    p_error: null,
  });

  const { data: fresh } = await admin.from('searches').select('*').eq('id', search.id).single();
  return json(req, { search: fresh });
});
