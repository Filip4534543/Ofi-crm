import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';
import { corsHeaders, json } from '../_shared/cors.ts';

const ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomPassword(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}-${chars.slice(12, 16).join('')}`;
}

function adminClient() {
  return createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return json(req, { error: 'Method not allowed' }, 405);
  }

  const authHeader = req.headers.get('Authorization') || '';
  const userClient = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } },
  );
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) {
    return json(req, { error: 'Wymagane logowanie' }, 401);
  }

  let body: { action?: string; email?: string; display_name?: string; user_id?: string };
  try {
    body = await req.json();
  } catch {
    return json(req, { error: 'Niepoprawne dane' }, 400);
  }

  const admin = adminClient();
  const callerId = userData.user.id;

  if (body.action === 'create') {
    const email = String(body.email || '').trim().toLowerCase();
    const displayName = String(body.display_name || '').trim() || email.split('@')[0];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json(req, { error: 'Podaj prawidłowy email' }, 400);
    }

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count, error: countError } = await admin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('created_by', callerId)
      .gte('created_at', since);
    if (countError) return json(req, { error: 'Nie udało się sprawdzić limitu' }, 500);
    if ((count || 0) >= 10) {
      return json(req, { error: 'Limit 10 nowych kont na dobę' }, 429);
    }

    const { data: existing } = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
    if (existing) return json(req, { error: 'Użytkownik z tym emailem już istnieje' }, 409);

    const password = randomPassword();
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: displayName, created_by: callerId },
    });
    if (createError || !created.user) {
      return json(req, { error: 'Nie udało się utworzyć konta' }, 500);
    }

    return json(req, {
      user: { id: created.user.id, email, display_name: displayName },
      password,
    });
  }

  if (body.action === 'reset_password') {
    const userId = String(body.user_id || '');
    if (!userId) return json(req, { error: 'Brak użytkownika' }, 400);
    if (userId === callerId) {
      return json(req, { error: 'Własne hasło zmienisz w profilu' }, 400);
    }

    const password = randomPassword();
    const { error: updateError } = await admin.auth.admin.updateUserById(userId, { password });
    if (updateError) return json(req, { error: 'Nie udało się ustawić hasła' }, 500);

    await admin.from('profiles').update({ must_change_password: true }).eq('id', userId);
    await admin.auth.admin.signOut(userId).catch(() => undefined);

    return json(req, { password });
  }

  return json(req, { error: 'Nieznana akcja' }, 400);
});
