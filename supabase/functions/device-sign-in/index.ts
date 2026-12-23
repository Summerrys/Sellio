// device-sign-in: signing in to Sellio's app with the phone's fingerprint or Face ID (Alvin, 20 and
// 23 Dec 2026). The phone checks the finger or face itself; Sellio never sees it. What the phone
// keeps behind that check is a sign-in of its own: an id and a random key.
//
//   { action: 'turn_on', platform: 'android' | 'ios', replaces?: id }   (the person's access token
//     in Authorization)
//     -> { ok: true, id, key }
//     -> { ok: false, code: 'signed_out' | 'closed' | 'staff' | 'unavailable' }
//   { action: 'sign_in', id, key }
//     -> { ok: true, token_hash }   (one use: the app gives it to supabase.auth.verifyOtp,
//        type 'magiclink', for its session)
//     -> { ok: false, code: 'gone' | 'closed' | 'too_many' | 'unavailable', retry_after_minutes? }
//   { action: 'turn_off', id }   (the person's access token in Authorization)
//     -> { ok: true }
//
// Like phone-auth it talks to the database and Supabase Auth directly over HTTP rather than loading
// the Supabase library, so a fresh copy starts quickly, and the app asks for it to run in
// ap-southeast-2 (Sydney), next to both. Deployed with verify_jwt off: nobody is signed in yet when
// they sign in, and turn_on / turn_off check the access token themselves.
import { handleDeviceSignIn } from "./handler.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-region",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "7200",
  "Content-Type": "application/json",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const asServer = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" };

// The visitor's network address, used only to count refused tries per network (as in phone-auth).
function clientIp(req: Request): string | null {
  const first = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = first || req.headers.get("x-real-ip")?.trim() || "";
  return /^[0-9a-fA-F:.]{3,45}$/.test(ip) ? ip : null;
}

const deps = {
  async rpc(name: string, args: Record<string, unknown>) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: asServer, body: JSON.stringify(args) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${name} failed (${res.status})`);
    return text ? JSON.parse(text) : null;
  },
  async userOf(accessToken: string) {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) { await res.body?.cancel(); return null; }
    const user = await res.json();
    return typeof user?.id === "string" ? { id: user.id } : null;
  },
  // Supabase Auth makes the account's one-time sign-in token; asked for this way it sends no email.
  async oneTimeToken(email: string) {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate_link`, {
      method: "POST", headers: asServer, body: JSON.stringify({ type: "magiclink", email }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`generate_link failed (${res.status} ${String(data?.error_code ?? data?.code ?? "")})`);
    return { tokenHash: String(data?.hashed_token ?? ""), userId: String(data?.id ?? "") };
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const respond = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: corsHeaders });
  if (req.method !== "POST") return respond({ ok: false, code: "unavailable" }, 405);
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return respond({ ok: false, code: "unavailable" }, 400);
    const accessToken = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    const answer = await handleDeviceSignIn(deps, body, { accessToken, ip: clientIp(req) });
    return respond(answer.body, answer.status);
  } catch (err) {
    console.error("device-sign-in error", (err as Error)?.message);
    return respond({ ok: false, code: "unavailable" }, 500);
  }
});
