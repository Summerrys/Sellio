// Fingerprint / Face ID sign-in, the database part (supabase/…/*device_sign_in.sql) in PGlite, with
// stand-in tables: turning it on (who may, what is kept), signing in with it, what ends it (turned
// off, turned on again, a new password, an eleventh phone), a closed account, the limit on refused
// tries, and who may call the functions. The live check: verification/device-sign-in.sql.
// Run: node verification/device-sign-in.test.mjs /tmp/sellio-verification
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
// The migration file: supabase/migrations/<applied version>_NAME.sql (supabase/pending/ before).
async function migration(name) {
  for (const dir of ['supabase/migrations', 'supabase/pending']) {
    const files = (await readdir(path.join(process.cwd(), dir)).catch(() => [])).filter((f) => f === `${name}.sql` || f.endsWith(`_${name}.sql`)).sort();
    if (files.length) return readFile(path.join(process.cwd(), dir, files.at(-1)), 'utf8');
  }
  throw new Error('no migration ' + name);
}

const { PGlite } = require('@electric-sql/pglite');
const db = new PGlite();
await db.exec(`
  create schema app; create schema auth;
  create role anon; create role authenticated; create role service_role;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, encrypted_password text, banned_until timestamptz, deleted_at timestamptz);
  create table public.app_users (id text, email text, role text);
  create table app.phone_auth_attempts (key text primary key, hits integer not null default 0, window_started_at timestamptz not null default now(), locked_until timestamptz, updated_at timestamptz not null default now());
`);
await db.exec(await migration('device_sign_in'));

let passes = 0;
const passed = (name) => { passes += 1; console.log('PASS ' + name); };
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const user = async (email, { password = '$2a$10$secret', role = 'admin' } = {}) => {
  const { id } = await one('insert into auth.users (email, encrypted_password) values ($1, $2) returning id', [email, password]);
  if (role !== undefined) await db.query('insert into public.app_users values ($1, $2, $3)', [`a-${email}`, email, role]);
  return id;
};
const hash = (key) => createHash('sha256').update(key).digest('hex');
const add = async (id, key, { platform = 'android', replaces = null } = {}) => (await one('select public.device_sign_in_add($1, $2, $3, $4) as r', [id, hash(key), platform, replaces])).r;
const use = async (id, key, ip = null) => (await one('select public.device_sign_in_use($1, $2, $3) as r', [id, hash(key), ip])).r;
const row = (id) => one('select * from app.device_sign_ins where id = $1', [id]);

// 1. On, then signing in with it.
const owner = await user('Owner@kopi.sg');
const first = await add(owner, 'key-1');
assert.equal(first.ok, true);
const kept = await row(first.id);
assert.equal(kept.key_hash, hash('key-1'), "the key's hash");
assert.ok(!JSON.stringify(kept).includes('key-1') && !JSON.stringify(kept).includes('$2a$10$secret'), 'never the key or the password hash itself');
assert.equal(kept.last_used_at, null);
assert.deepEqual(await use(first.id, 'key-1'), { ok: true, email: 'Owner@kopi.sg', userId: owner });
assert.ok((await row(first.id)).last_used_at, 'when it was last used');
assert.deepEqual(await use(first.id, 'key-1'), { ok: true, email: 'Owner@kopi.sg', userId: owner }, 'and again: it stays until something ends it');
assert.deepEqual(await use(first.id, 'another-key'), { ok: false, code: 'gone' }, 'the wrong key');
assert.deepEqual(await use('00000000-0000-4000-8000-000000000000', 'key-1'), { ok: false, code: 'gone' }, 'no such sign-in');
passed('on: the server keeps only a hash of the key; the right key signs in, a wrong one does not');

// 2. Who may turn it on.
for (const role of ['owner', 'user', 'buyer', 'Admin ', null, '']) assert.equal((await add(await user(`r-${role}@x.sg`, { role }), 'k')).ok, true, `role ${role}`);
for (const role of ['staff', 'cashier', 'Kitchen Staff', 'manager']) assert.deepEqual(await add(await user(`s-${role}@x.sg`, { role }), 'k'), { ok: false, code: 'staff' }, `role ${role}`);
assert.equal((await add(await user('google@x.sg', { password: null }), 'k')).ok, true, 'an account without a password (Google, an email code)');
assert.deepEqual(await add('00000000-0000-4000-8000-000000000000', 'k'), { ok: false, code: 'signed_out' });
await assert.rejects(db.query("select public.device_sign_in_add($1, 'not-a-hash', 'android')", [owner]), /Bad request/);
await assert.rejects(db.query("select public.device_sign_in_add($1, $2, 'windows')", [owner, hash('k')]), /Bad request/);
passed('owners, home sellers and buyers may turn it on, with or without a password; staff logins may not');

// 3. Turned on again on the same phone; turned off.
const second = await add(owner, 'key-2', { platform: 'ios', replaces: first.id });
assert.equal((await row(first.id)).ended_why, 'replaced');
assert.deepEqual(await use(first.id, 'key-1'), { ok: false, code: 'gone' });
assert.equal((await use(second.id, 'key-2')).ok, true);
const stranger = await user('other@x.sg');
await add(stranger, 'k', { replaces: second.id });
assert.equal((await use(second.id, 'key-2')).ok, true, "someone else's sign-in can't be replaced");
await db.query('select public.device_sign_in_remove($1, $2)', [second.id, stranger]);
assert.equal((await use(second.id, 'key-2')).ok, true, "nor turned off by someone else");
await db.query('select public.device_sign_in_remove($1, $2)', [second.id, owner]);
assert.equal((await row(second.id)).ended_why, 'turned_off');
assert.deepEqual(await use(second.id, 'key-2'), { ok: false, code: 'gone' });
passed('turning it on again replaces the old one; turning it off ends it, only for its own account');

// 4. A new password ends every phone's; a closed account is refused while it is closed.
const third = await add(owner, 'key-3');
await db.query("update auth.users set banned_until = now() + interval '100 years' where id = $1", [owner]);
assert.deepEqual(await use(third.id, 'key-3'), { ok: false, code: 'closed' });
assert.deepEqual(await add(owner, 'key-x'), { ok: false, code: 'closed' });
await db.query('update auth.users set banned_until = null where id = $1', [owner]);
assert.equal((await use(third.id, 'key-3')).ok, true, 'open again: it works again');
await db.query("update auth.users set encrypted_password = '$2a$10$changed' where id = $1", [owner]);
assert.deepEqual(await use(third.id, 'key-3'), { ok: false, code: 'gone' });
assert.equal((await row(third.id)).ended_why, 'password_changed');
passed("a closed account's is refused while it is closed; a changed password ends it");

// 5. Ten phones per account: the one unused the longest goes.
const busy = await user('busy@x.sg');
const phones = [];
for (let i = 1; i <= 10; i += 1) {
  phones.push(await add(busy, `p-${i}`));
  await db.query("update app.device_sign_ins set created_at = now() - make_interval(days => $2) where id = $1", [phones.at(-1).id, 100 - i]);
}
assert.equal((await use(phones[0].id, 'p-1')).ok, true, 'the oldest phone, used just now');
const eleventh = await add(busy, 'p-11');
assert.equal((await row(phones[1].id)).ended_why, 'too_many_phones', 'the one unused the longest');
for (const [i, key] of [[0, 'p-1'], [2, 'p-3'], [9, 'p-10']]) assert.equal((await use(phones[i].id, key)).ok, true, key);
assert.equal((await use(eleventh.id, 'p-11')).ok, true);
passed('an eleventh phone ends the one unused the longest');

// 6. Refused tries: 20 per network per 15 minutes; right ones don't count.
for (let i = 0; i < 30; i += 1) assert.equal((await use(eleventh.id, 'p-11', '1.2.3.4')).ok, true);
for (let i = 0; i < 20; i += 1) assert.deepEqual(await use(eleventh.id, 'wrong', '1.2.3.4'), { ok: false, code: 'gone' });
const limited = await use(eleventh.id, 'p-11', '1.2.3.4');
assert.equal(limited.code, 'too_many');
assert.ok(limited.retry_after >= 60 && limited.retry_after <= 900, `wait ${limited.retry_after}s`);
assert.equal((await use(eleventh.id, 'p-11', '5.6.7.8')).ok, true, 'another network is not held up');
await db.query("update app.phone_auth_attempts set window_started_at = now() - interval '16 minutes' where key = 'device:ip:1.2.3.4'");
assert.equal((await use(eleventh.id, 'p-11', '1.2.3.4')).ok, true, '15 minutes later');
assert.deepEqual(await use(eleventh.id, 'wrong', '1.2.3.4'), { ok: false, code: 'gone' });
assert.equal((await one("select hits from app.phone_auth_attempts where key = 'device:ip:1.2.3.4'")).hits, 1, 'counting starts again');
passed('20 refused tries from a network, then a wait; other networks and right keys are not held up');

// 7. A deleted account's go with it; only the server may call the functions or see the table.
await db.query('delete from auth.users where id = $1', [busy]);
assert.equal((await one('select count(*)::int as n from app.device_sign_ins where user_id = $1', [busy])).n, 0);
const fns = ['public.device_sign_in_add(uuid,text,text,uuid)', 'public.device_sign_in_use(uuid,text,text)', 'public.device_sign_in_remove(uuid,uuid)'];
for (const fn of fns) {
  for (const role of ['anon', 'authenticated']) assert.equal((await one('select has_function_privilege($1, $2, $3) as ok', [role, fn, 'execute'])).ok, false, `${role} ${fn}`);
  assert.equal((await one('select has_function_privilege($1, $2, $3) as ok', ['service_role', fn, 'execute'])).ok, true, `service_role ${fn}`);
}
for (const role of ['anon', 'authenticated']) assert.equal((await one("select has_table_privilege($1, 'app.device_sign_ins', 'select') as ok", [role])).ok, false, role);
assert.equal((await one("select relrowsecurity as on from pg_class where oid = 'app.device_sign_ins'::regclass")).on, true);
passed("a deleted account's go with it; the app itself can't read the table or call the functions");

console.log(`${passes} device-sign-in database checks passed`);
