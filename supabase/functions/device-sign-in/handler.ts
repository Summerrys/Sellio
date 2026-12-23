// What device-sign-in does (index.ts has the web part). Kept apart, with its outside calls handed
// in, so handler.test.ts can run it.
//
// A sign-in kept on one phone behind its fingerprint or Face ID (Alvin, 20 and 23 Dec 2026). The
// database part: public.device_sign_in_add / _use / _remove (supabase/migrations/*_device_sign_in.sql).

export type Deps = {
  // A database function, called as the server.
  // deno-lint-ignore no-explicit-any
  rpc: (name: string, args: Record<string, unknown>) => Promise<any>;
  // Whose access token this is (Supabase Auth checks it), or null.
  userOf: (accessToken: string) => Promise<{ id: string } | null>;
  // A one-time token for this account, which the app exchanges for its session. No email is sent.
  oneTimeToken: (email: string) => Promise<{ tokenHash: string; userId: string }>;
};

export type Reply = { status: number; body: Record<string, unknown> };
const reply = (body: Record<string, unknown>, status = 200): Reply => ({ status, body });
const refuse = (code: string, more: Record<string, unknown> = {}) => reply({ ok: false, code, ...more });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY_RE = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url
const asId = (value: unknown) => (typeof value === "string" && UUID_RE.test(value) ? value.toLowerCase() : null);
const minutes = (seconds: unknown) => Math.max(1, Math.ceil((Number(seconds) || 60) / 60));

export function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function keyHash(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function handleDeviceSignIn(
  deps: Deps,
  body: Record<string, unknown>,
  { accessToken = "", ip = null }: { accessToken?: string; ip?: string | null } = {},
): Promise<Reply> {
  if (body.action === "sign_in") {
    const id = asId(body.id);
    const key = typeof body.key === "string" && KEY_RE.test(body.key) ? body.key : null;
    if (!id || !key) return refuse("gone");
    const found = await deps.rpc("device_sign_in_use", { p_id: id, p_key_hash: await keyHash(key), p_ip: ip });
    if (!found?.ok) {
      const code = ["gone", "closed", "too_many"].includes(found?.code) ? found.code : "unavailable";
      return refuse(code, code === "too_many" ? { retry_after_minutes: minutes(found?.retry_after) } : {});
    }
    const token = await deps.oneTimeToken(String(found.email));
    // The account Supabase answered for is the one this phone's sign-in belongs to.
    if (!token.tokenHash || token.userId !== found.userId) return refuse("unavailable");
    return reply({ ok: true, token_hash: token.tokenHash });
  }

  if (body.action === "turn_on" || body.action === "turn_off") {
    const user = accessToken ? await deps.userOf(accessToken) : null;
    if (!user) return refuse("signed_out");

    if (body.action === "turn_off") {
      const id = asId(body.id);
      if (id) await deps.rpc("device_sign_in_remove", { p_id: id, p_user_id: user.id });
      return reply({ ok: true });
    }

    const platform = body.platform === "ios" ? "ios" : body.platform === "android" ? "android" : null;
    if (!platform) return refuse("unavailable");
    const key = newKey();
    const added = await deps.rpc("device_sign_in_add", {
      p_user_id: user.id, p_key_hash: await keyHash(key), p_platform: platform, p_replaces: asId(body.replaces),
    });
    if (!added?.ok || !added.id) {
      return refuse(["signed_out", "closed", "staff"].includes(added?.code) ? added.code : "unavailable");
    }
    return reply({ ok: true, id: added.id, key });
  }

  return reply({ ok: false, code: "unavailable" }, 400);
}
