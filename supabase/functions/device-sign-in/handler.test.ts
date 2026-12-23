// deno test supabase/functions/device-sign-in/handler.test.ts
// (from the app root: DENO_NO_PACKAGE_JSON=1 deno test --no-config --node-modules-dir=none …)
import { deepStrictEqual as assertEquals, ok as assert } from "node:assert/strict";
import { type Deps, handleDeviceSignIn, keyHash, newKey } from "./handler.ts";

const USER = "11111111-2222-4333-8444-555555555555";
const ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const KEY = "k".repeat(43);

// deno-lint-ignore no-explicit-any
function world(answers: { use?: any; add?: any; user?: { id: string } | null; token?: any } = {}) {
  const calls: [string, unknown][] = [];
  const deps: Deps = {
    rpc: (name, args) => {
      calls.push([name, args]);
      if (name === "device_sign_in_use") return Promise.resolve(answers.use ?? { ok: true, email: "owner@example.com", userId: USER });
      if (name === "device_sign_in_add") return Promise.resolve(answers.add ?? { ok: true, id: ID });
      return Promise.resolve(null);
    },
    userOf: (token) => { calls.push(["userOf", token]); return Promise.resolve(answers.user === undefined ? { id: USER } : answers.user); },
    oneTimeToken: (email) => { calls.push(["oneTimeToken", email]); return Promise.resolve(answers.token ?? { tokenHash: "one-use", userId: USER }); },
  };
  return { deps, calls };
}

Deno.test("signing in: the key's hash goes to the database, a one-use token comes back", async () => {
  const w = world();
  assertEquals(await handleDeviceSignIn(w.deps, { action: "sign_in", id: ID, key: KEY }, { ip: "1.2.3.4" }), { status: 200, body: { ok: true, token_hash: "one-use" } });
  assertEquals(w.calls, [
    ["device_sign_in_use", { p_id: ID, p_key_hash: await keyHash(KEY), p_ip: "1.2.3.4" }],
    ["oneTimeToken", "owner@example.com"],
  ]);
  assert(!JSON.stringify(w.calls).includes(KEY), "never the key itself");
});

Deno.test("signing in: ended, closed and too many tries say so; anything else is unavailable", async () => {
  for (const [use, body] of [
    [{ ok: false, code: "gone" }, { ok: false, code: "gone" }],
    [{ ok: false, code: "closed" }, { ok: false, code: "closed" }],
    [{ ok: false, code: "too_many", retry_after: 610 }, { ok: false, code: "too_many", retry_after_minutes: 11 }],
    [{ ok: false, code: "surprise" }, { ok: false, code: "unavailable" }],
  ] as const) {
    const w = world({ use });
    assertEquals((await handleDeviceSignIn(w.deps, { action: "sign_in", id: ID, key: KEY })).body, body);
    assert(!w.calls.some(([name]) => name === "oneTimeToken"), "no token is made");
  }
});

Deno.test("signing in: a malformed id or key never reaches the database", async () => {
  const w = world();
  for (const body of [{ id: "x", key: KEY }, { id: ID, key: "short" }, { id: ID, key: `${KEY}!` }, { id: ID }, { id: [ID], key: [KEY] }]) {
    assertEquals((await handleDeviceSignIn(w.deps, { action: "sign_in", ...body })).body, { ok: false, code: "gone" });
  }
  assertEquals(w.calls, []);
});

Deno.test("signing in: a token for any other account is not handed out", async () => {
  const other = world({ token: { tokenHash: "one-use", userId: "99999999-2222-4333-8444-555555555555" } });
  assertEquals((await handleDeviceSignIn(other.deps, { action: "sign_in", id: ID, key: KEY })).body, { ok: false, code: "unavailable" });
  const none = world({ token: { tokenHash: "", userId: USER } });
  assertEquals((await handleDeviceSignIn(none.deps, { action: "sign_in", id: ID, key: KEY })).body, { ok: false, code: "unavailable" });
});

Deno.test("turning it on: for the signed-in person only, with a new key each time", async () => {
  const w = world();
  const first = await handleDeviceSignIn(w.deps, { action: "turn_on", platform: "ios", replaces: ID }, { accessToken: "t" });
  assertEquals(first.status, 200);
  const { ok, id, key } = first.body as { ok: boolean; id: string; key: string };
  assert(ok && id === ID && /^[A-Za-z0-9_-]{43}$/.test(key));
  assertEquals(w.calls, [
    ["userOf", "t"],
    ["device_sign_in_add", { p_user_id: USER, p_key_hash: await keyHash(key), p_platform: "ios", p_replaces: ID }],
  ]);
  const again = await handleDeviceSignIn(world().deps, { action: "turn_on", platform: "android" }, { accessToken: "t" });
  assert(again.body.key !== key, "a new key");
  assert(newKey() !== newKey());
});

Deno.test("turning it on: signed out, a staff login, a closed account, an unknown phone", async () => {
  const out = world({ user: null });
  assertEquals((await handleDeviceSignIn(out.deps, { action: "turn_on", platform: "ios" }, { accessToken: "old" })).body, { ok: false, code: "signed_out" });
  assertEquals((await handleDeviceSignIn(world().deps, { action: "turn_on", platform: "ios" })).body, { ok: false, code: "signed_out" });
  for (const code of ["staff", "closed", "signed_out"]) {
    assertEquals((await handleDeviceSignIn(world({ add: { ok: false, code } }).deps, { action: "turn_on", platform: "ios" }, { accessToken: "t" })).body, { ok: false, code });
  }
  const odd = world();
  assertEquals((await handleDeviceSignIn(odd.deps, { action: "turn_on", platform: "windows" }, { accessToken: "t" })).body, { ok: false, code: "unavailable" });
  assert(!odd.calls.some(([name]) => name === "device_sign_in_add"));
});

Deno.test("turning it off: the signed-in person's own", async () => {
  const w = world();
  assertEquals((await handleDeviceSignIn(w.deps, { action: "turn_off", id: ID.toUpperCase() }, { accessToken: "t" })).body, { ok: true });
  assertEquals(w.calls.at(-1), ["device_sign_in_remove", { p_id: ID, p_user_id: USER }]);
  assertEquals((await handleDeviceSignIn(world({ user: null }).deps, { action: "turn_off", id: ID }, { accessToken: "t" })).body, { ok: false, code: "signed_out" });
});

Deno.test("anything else is refused", async () => {
  assertEquals(await handleDeviceSignIn(world().deps, { action: "list" }, { accessToken: "t" }), { status: 400, body: { ok: false, code: "unavailable" } });
});
