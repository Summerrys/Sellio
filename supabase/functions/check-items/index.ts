// check-items: the AI's look at the items sellers add or change, for things that can't be sold (Alvin, 30 Dec 2026).
//
// Only the database calls it (app.item_check_call, through pg_net) with {"go": true} and the shared secret from Vault in
// the x-sellio-check header; public.item_checks_take checks the secret and hands out the items that wait. It answers at
// once and goes on working. It flags, and never pauses a shop. Deployed with verify_jwt off: the secret is the check.
// {"test": [items]} says what the AI makes of made-up items instead, and saves nothing: for trying a change to the rules.
// It uses the AI that reads menu scans (ANTHROPIC_API_KEY).
import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
import { TAKE, run, tryOut, type Item } from './check.ts';

declare const EdgeRuntime: { waitUntil: (work: Promise<unknown>) => void } | undefined;
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], PHOTO_BYTES = 5_000_000;
const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { autoRefreshToken: false, persistSession: false } });
const deps = {
  rpc: async (name: string, args: Record<string, unknown>) => { const { data, error } = await admin.rpc(name, args); if (error) throw new Error(`${name}: ${error.message}`); return data; },
  ask: async (body: Record<string, unknown>, ms: number) => {
    const res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY') ?? '', 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
    return { status: res.status, data: await res.json().catch(() => null) };
  },
  photo: async (url: string) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) }), type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!res.ok || !res.body || !TYPES.includes(type)) return null;
    // (sellers choose the link, so no more is read than a photo needs)
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of res.body) { size += part.length; if (size > PHOTO_BYTES) return null; parts.push(part); }
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const part of parts) { bytes.set(part, at); at += part.length; }
    return { type, bytes };
  },
  log: (line: string) => console.log(line),
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false }, 405);
  const secret = req.headers.get('x-sellio-check') ?? '';
  const body = await req.json().catch(() => null);
  if (Array.isArray(body?.test)) {
    // (an answer for an item that isn't there: it checks the secret, and changes nothing)
    const may = await deps.rpc('item_check_save', { p_secret: secret, p_product_id: '', p_seen: '', p_verdict: 'clear' }).catch(() => null);
    if (may?.ok !== true) return json({ ok: false }, 401);
    return json({ ok: true, said: await Promise.all(body.test.slice(0, 20).map((item: Item) => tryOut(deps, item))) });
  }
  let first;
  try { first = await deps.rpc('item_checks_take', { p_secret: secret, p_limit: TAKE }); } catch (error) { console.error('check-items:', String((error as Error)?.message ?? error)); return json({ ok: false }, 500); }
  if (first?.ok !== true) return json({ ok: false }, 401);
  const work = run(deps, secret, first.items ?? []).catch((error) => console.error('check-items:', String(error?.message ?? error)));
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(work); else await work;
  return json({ ok: true, items: (first.items ?? []).length }, 202);
});
