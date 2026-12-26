// What every function does before its own work: CORS, "POST only", a small JSON body, and who is asking.
// Requests run as the signed-in student (their token is passed on), so the database's own rules apply.

import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2.121.0';

// Any origin is fine: requests carry a bearer token the caller must already have, never cookies.
const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};
const MAX_BODY = 16 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (x: unknown): x is string => typeof x === 'string' && UUID.test(x);

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...HEADERS, 'Content-Type': 'application/json' } });

/** Logs the real reason and tells the caller only that it failed: database messages name tables and columns. */
export function oops(where: string, e: unknown) {
  console.error(where, e);
  return json({ error: 'Something went wrong on our side. Try again in a moment.' }, 500);
}

export interface Call {
  supabase: SupabaseClient;
  user: User;
  body: Record<string, unknown>;
}

/** Serves one signed-in, POST-only JSON function. */
export function serve(name: string, handler: (call: Call) => Promise<Response>) {
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: HEADERS });
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
    try {
      const authorization = req.headers.get('Authorization');
      if (!authorization) return json({ error: 'Not signed in' }, 401);
      const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
        global: { headers: { Authorization: authorization } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data } = await supabase.auth.getUser(authorization.replace(/^Bearer\s+/i, ''));
      if (!data.user) return json({ error: 'Not signed in' }, 401);

      const raw = await req.text();
      if (raw.length > MAX_BODY) return json({ error: 'Request too large' }, 413);
      let body: unknown = {};
      try {
        if (raw) body = JSON.parse(raw);
      } catch {
        return json({ error: 'Body must be JSON' }, 400);
      }
      const isObject = !!body && typeof body === 'object' && !Array.isArray(body);
      return await handler({ supabase, user: data.user, body: isObject ? (body as Record<string, unknown>) : {} });
    } catch (e) {
      return oops(name, e);
    }
  });
}
