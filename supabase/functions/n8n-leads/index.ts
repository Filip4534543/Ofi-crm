import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';
import { json } from '../_shared/cors.ts';
import { leadsFromBody } from '../_shared/normalizeLead.ts';

function safeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  const expected = Deno.env.get('N8N_INBOUND_SECRET') || '7709c24f56e5672047cc5c8afe1a345489ebebb7683ab8a0708c428d70b0ff1a';
  const provided = req.headers.get('x-webhook-secret') || '';
  if (!expected || !safeEqual(provided, expected)) {
    return json(req, { error: 'Unauthorized' }, 401);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(req, { error: 'Niepoprawne dane' }, 400);
  }

  const parsed = leadsFromBody(body);
  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  const payload: Record<string, unknown> = {
    leads: parsed.leads,
  };
  if (parsed.searchId !== null) payload.search_id = parsed.searchId;
  if (parsed.done !== null) payload.done = parsed.done;
  if (parsed.error) payload.error = parsed.error;

  const { data, error } = await admin.rpc('ingest_n8n_batch', { p_payload: payload });
  if (error) return json(req, { error: 'Nie udało się zapisać leadów' }, 500);
  return json(req, data);
});
