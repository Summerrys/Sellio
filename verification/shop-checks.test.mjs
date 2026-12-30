// Pausing a shop, and the AI's check on items: supabase/migrations/<…>_shop_checks.sql in a real Postgres (PGlite), with
// stand-ins for Supabase's auth, Vault, pg_net and pg_cron and for the tables it reads. The functions it leans on are copied
// from the live database. Run from the app root after installing PGlite into a temporary directory:
// npm install --prefix /tmp/pg-verification --no-save --ignore-scripts @electric-sql/pglite@0.3.16
// node verification/shop-checks.test.mjs /tmp/pg-verification
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(path.join(path.resolve(process.argv[2] || '/tmp/pg-verification'), 'package.json'));
const { PGlite } = require('@electric-sql/pglite');
const MIGRATIONS = 'supabase/migrations', migration = async (end) => readFile(path.join(MIGRATIONS, (await readdir(MIGRATIONS)).find((f) => f.endsWith(end))), 'utf8');
const db = new PGlite();
let passes = 0; const passed = (name) => { passes += 1; console.log(`PASS ${name}`); };

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema app; create schema auth; create schema vault; create schema net; create schema cron; create schema extensions;
  grant usage on schema app, auth, public to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role; -- (as Supabase has it)
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
  create table vault.secrets (name text unique, secret text, description text); create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
  create function vault.create_secret(s text, n text, d text) returns uuid language sql as $$ insert into vault.secrets values (n, s, d) returning gen_random_uuid() $$;
  create function extensions.gen_random_bytes(n int) returns bytea language sql as $$ select decode(md5(random()::text) || md5(random()::text), 'hex') $$;
  create table net.calls (id bigserial, url text, body jsonb, headers jsonb, tx bigint default txid_current());
  create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint language sql as $$ insert into net.calls (url, body, headers) values (url, body, headers) returning id $$;
  create table cron.job (jobname text, schedule text, command text);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job values (n, s, c) returning 1::bigint $$;
  create table public.tenants (id text primary key, name text not null, slug text, logo_url text, industry text, status text default 'active', country text default 'Singapore', phone text,
    currency text default 'SGD', timezone text default 'Asia/Singapore', seller_type text default 'merchant', is_public boolean default true, owner_email text, address text, created_date timestamptz default now());
  create table public.products (id text primary key default gen_random_uuid(), tenant_id text not null, category_id text, name text not null, description text, price numeric not null, compare_at_price numeric, stock_quantity int default 0, image_url text, images jsonb default '[]', variants jsonb default '[]', tags jsonb default '[]',
    description_doc jsonb, food_info jsonb, is_active boolean default true, explore_kind text, created_date timestamptz default now());
  create table public.business_hours (tenant_id text not null, day_of_week text not null, open_time text, close_time text, is_closed boolean default false, updated_date timestamptz default now());
  create table public.roles (id text primary key, tenant_id text, permissions jsonb);
  create table public.tenant_users (tenant_id text not null, user_email text not null, role_id text, status text default 'active', is_owner boolean default false);
  create table public.app_users (id text primary key default gen_random_uuid(), email text, full_name text, phone text);
  create table app.shop_selling (tenant_id text primary key, settings_saved boolean not null default false, collection_area text, collection_address text);
  create table public.notifications (id text primary key default gen_random_uuid(), created_date timestamptz default now(), tenant_id text, user_email text, type text not null, title text not null, message text not null, data jsonb, link text, priority text default 'normal' check (priority in ('low','normal','high','critical')));
  create table app.alert_recipients (email text primary key); create table public.super_admins (email text, is_active boolean);
  create table public.tenant_entitlement_overrides (tenant_id text, entitlement text, value jsonb, expires_at timestamptz, primary key (tenant_id, entitlement));
  create table public.plan_entitlements (plan_key text, entitlement text, value jsonb);
  create table public.subscriptions (id text primary key, tenant_id text, tier text, status text, current_period_end timestamptz, grace_period_ends_at timestamptz, orders_this_period int default 0, orders_period_reset_at timestamptz);
  create table app.personal_order_usage (tenant_id text primary key, orders_this_period int default 0, orders_period_reset_at timestamptz default now());
  create table public.orders (id text primary key default gen_random_uuid(), tenant_id text not null, total_amount numeric);
  create table public.order_items (id text primary key default gen_random_uuid(), tenant_id text, order_id text, product_id text, quantity int);
  alter table public.tenants enable row level security; alter table public.products enable row level security; alter table app.shop_selling enable row level security;
  create function app.world_local_now(p_tz text) returns timestamp language sql stable as $$ select '2026-12-30 12:00'::timestamp $$;
`);
// as they are in the live database (30 Dec 2026)
await db.exec(`
  create function app.jwt_email() returns text language sql stable set search_path to '' as $f$ select nullif(lower(coalesce(auth.jwt() ->> 'email', '')), '') $f$;
  create function app.has_permission(p_tenant_id text, p_permission text) returns boolean language sql stable security definer set search_path to '' as $f$
    select exists (select 1 from public.tenant_users tu left join public.roles r on r.id = tu.role_id and r.tenant_id = tu.tenant_id
      where tu.tenant_id = p_tenant_id and lower(tu.user_email) = app.jwt_email() and tu.status = 'active'
        and (coalesce(tu.is_owner, false) or coalesce(r.permissions, '[]'::jsonb) ? p_permission or coalesce(r.permissions, '[]'::jsonb) ? '*')) $f$;
  create function app.is_owner(p_tenant_id text) returns boolean language sql stable security definer set search_path to '' as $f$
    select exists (select 1 from public.tenant_users tu where tu.tenant_id = p_tenant_id and lower(tu.user_email) = app.jwt_email() and tu.status = 'active' and coalesce(tu.is_owner, false)) $f$;
  create function app.is_member(p_tenant_id text) returns boolean language sql stable security definer set search_path to '' as $f$
    select exists (select 1 from public.tenant_users tu where tu.tenant_id = p_tenant_id and lower(tu.user_email) = app.jwt_email() and tu.status = 'active') $f$;
  create function app.sellio_admin_emails() returns setof text language sql stable security definer set search_path to '' as $f$ select r.email from app.alert_recipients r union select lower(sa.email) from public.super_admins sa where coalesce(sa.is_active, true) $f$;
  create function app.is_sellio_admin() returns boolean language sql stable security definer set search_path to '' as $f$ select app.jwt_email() is not null and exists (select 1 from app.sellio_admin_emails() a(email) where lower(btrim(a.email)) = app.jwt_email()) $f$;
  create function app.referral_owner_emails(p_tenant_id text) returns setof text language sql stable security definer set search_path to '' as $f$
    select distinct x.e from (select lower(btrim(t.owner_email)) as e from public.tenants t where t.id = p_tenant_id
      union all select lower(btrim(tu.user_email)) from public.tenant_users tu where tu.tenant_id = p_tenant_id and coalesce(tu.is_owner, false) and coalesce(tu.status, 'active') = 'active') x where x.e is not null and x.e <> '' $f$;
  create function app.listing_kind(p_item_kind text, p_industry text) returns text language sql immutable set search_path to '' as $f$
    select coalesce(p_item_kind, case when coalesce(p_industry, '') = 'f&b' then 'food' when nullif(btrim(coalesce(p_industry, '')), '') is not null then 'goods' end) $f$;
  create function app.world_hhmm(p_text text) returns time language sql immutable set search_path to '' as $f$ select case when p_text ~ '^\\s*([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?\\s*$' then btrim(p_text)::time end $f$;
  create function app.world_is_fnb_industry(p_industry text) returns boolean language sql immutable set search_path to '' as $f$ select coalesce(lower(p_industry), '') ~ '(f.?b|cafe|restaurant|food|beverage|bar)' $f$;
  create function app.shop_text(p_value jsonb, p_max integer, p_label text) returns text language sql immutable set search_path to '' as $f$ select nullif(btrim(p_value #>> '{}'), '') $f$;
  create function app.tier_to_plan(p text) returns text language sql immutable as $f$ select p $f$;
  create function app.tenant_plan(p_tenant_id text) returns text language sql stable security definer set search_path to '' as $f$
    select case when t.seller_type = 'individual' then 'personal' when s.status = 'active' then app.tier_to_plan(s.tier) else 'lapsed' end from public.tenants t left join public.subscriptions s on s.tenant_id = t.id where t.id = p_tenant_id $f$;
  create function app.plan_entitlement(p_plan text, p_key text, p_tenant_id text) returns jsonb language sql stable security definer set search_path to '' as $f$
    select coalesce((select o.value from public.tenant_entitlement_overrides o where o.tenant_id = p_tenant_id and o.entitlement = p_key and (o.expires_at is null or o.expires_at > now())),
                    (select pe.value from public.plan_entitlements pe where pe.plan_key = p_plan and pe.entitlement = p_key)) $f$;
  create function app.entitlement(p_tenant_id text, p_key text) returns jsonb language sql stable security definer set search_path to '' as $f$ select app.plan_entitlement(app.tenant_plan(p_tenant_id), p_key, p_tenant_id) $f$;
  create function app.entitlement_limit(p_tenant_id text, p_key text) returns integer language sql stable as $f$ select null::integer $f$;
  create function app.can_sell(p_tenant_id text) returns boolean language sql stable security definer set search_path to '' as $f$ select coalesce(app.entitlement(p_tenant_id, 'can_sell'), 'true'::jsonb) <> 'false'::jsonb $f$;
  create function app.world_live_shops(p_district text) returns table(tenant_id text, created_date timestamptz, owner_email text) language sql stable security definer set search_path to '' as $f$
    select t.id, t.created_date, lower(btrim(t.owner_email)) from public.tenants t where t.status = 'active'
       and case p_district when 'popup' then t.seller_type = 'individual' and exists (select 1 from app.shop_selling s where s.tenant_id = t.id and s.settings_saved) when 'fnb' then t.seller_type = 'merchant' and app.world_is_fnb_industry(t.industry) else false end
       and app.can_sell(t.id) and exists (select 1 from public.products p where p.tenant_id = t.id and p.is_active) $f$;
  create function public.check_order_limit() returns trigger language plpgsql as $f$ begin return new; end $f$;
  create trigger enforce_order_limit before insert on public.orders for each row execute function public.check_order_limit();
`);
await db.exec(await migration('_shop_places.sql')); // where shops are

await db.exec(`
  insert into public.plan_entitlements values ('lapsed', 'can_sell', 'false');
  insert into public.tenants (id, name, slug, seller_type, industry, country, currency, is_public, owner_email, phone) values
    ('cloud', ' Cloud Corner ', 'cloud', 'individual', '', 'Singapore', 'SGD', true, 'Cloud@Example.com', null),
    ('kopi', 'Kopi''s Yard', 'kopi', 'merchant', 'f&b', 'Singapore', 'SGD', true, 'kopi@example.com', '+65 8000 0000'),
    ('late', 'Lapsed Cafe', 'late', 'merchant', 'f&b', 'Singapore', 'SGD', true, 'late@example.com', null),
    ('bake', 'Sunny Bakes', 'bake', 'individual', '', 'Malaysia', 'MYR', true, 'bake@example.com', null);
  insert into public.subscriptions (id, tenant_id, tier, status) values ('s1', 'kopi', 'pro', 'active');
  insert into app.shop_selling values ('cloud', true), ('bake', true);
  insert into app.alert_recipients values ('admin@sellio.example'), ('second@sellio.example');
  insert into public.app_users (email, full_name, phone) values ('cloud@example.com', 'Jay', '+65 8111 1111');
  insert into public.roles values ('cashier', 'kopi', '["orders.create"]');
  insert into public.tenant_users values ('cloud', 'cloud@example.com', null, 'active', true), ('kopi', 'kopi@example.com', null, 'active', true), ('kopi', 'cashier@example.com', 'cashier', 'active', false), ('bake', 'bake@example.com', null, 'active', true);
  insert into public.products (id, tenant_id, name, price, image_url, created_date) values ('c0', 'cloud', 'Knitted pouch', 12, 'https://img.example/c0.jpg', '2026-12-01'), ('k0', 'kopi', 'Kopi O', 1.4, 'https://img.example/k0.jpg', '2026-12-01'), ('l0', 'late', 'Tea', 1, null, '2026-12-01'), ('b0', 'bake', 'Cookies', 9, 'https://img.example/b0.jpg', '2026-12-01');
  insert into app.shop_places (tenant_id, lat, lng, exact, area) values ('cloud', 1.4325, 103.7825, false, 'Woodlands'), ('kopi', 1.4361, 103.7812, true, null), ('bake', 1.5325, 103.7625, false, 'Johor Bahru');
`);
const defs = async () => new Map((await db.query("select n.nspname || '.' || p.proname as f, md5(pg_get_functiondef(p.oid)) as d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app','public','auth')")).rows.map((r) => [r.f, r.d]));
const before = await defs();
await db.exec(await migration('_shop_checks.sql'));
const after = await defs(), changed = [...before].filter(([f, d]) => after.get(f) !== d).map(([f]) => f).sort();
assert.deepEqual(changed, ['app.can_sell', 'public.check_order_limit']);
passed('it goes in whole, and only app.can_sell and check_order_limit change');

async function as(email, sql, args = [], role = email ? 'authenticated' : 'anon') {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(email ? { role, email, sub: '11111111-1111-4111-8111-111111111111' } : { role })]);
    await tx.exec(`set local role ${role}`);
    return (await tx.query(sql, args)).rows;
  });
}
const one = async (email, sql, args) => (await as(email, `select ${sql} as r`, args))[0].r;
const refused = (run, code, hint) => assert.rejects(run, (e) => { assert.equal(e.code, code, e.message); if (hint) assert.equal(e.hint, hint); return true; });
const rows = async (sql, args) => (await db.query(sql, args)).rows;
const ADMIN = 'admin@sellio.example', secret = (await rows("select secret from vault.secrets where name = 'sellio_check_hook'"))[0].secret;
const service = async (sql, args) => (await as(null, `select ${sql} as r`, args, 'service_role'))[0].r;
const take = (n = 10) => service('public.item_checks_take($1, $2)', [secret, n]);
const save = (i, verdict, more = {}) => service('public.item_check_save($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [secret, i.product_id, i.seen, verdict, more.kind || null, more.reason || null, more.sure ?? false, more.item ? JSON.stringify(more.item) : null, more.photo || null, more.type || null]);
const told = async (type) => rows('select user_email, title, message, link, priority from public.notifications where type = $1 order by user_email', [type]);
const onMap = async () => (await as(null, 'select id from public.explore_places()')).map((r) => r.id).sort();
const calls = async () => (await rows('select count(*)::int as n from net.calls'))[0].n;

/* who may */
for (const who of ['cloud@example.com', 'kopi@example.com']) {
  await refused(() => one(who, "public.admin_pause_shop('kopi', 'x')"), '42501', 'not_admin'); await refused(() => one(who, "public.admin_resume_shop('kopi')"), '42501', 'not_admin');
  await refused(() => one(who, 'public.admin_shops_to_check()'), '42501', 'not_admin'); await refused(() => one(who, "public.admin_find_shops('kopi')"), '42501', 'not_admin'); await refused(() => one(who, "public.admin_items_fine('{}')"), '42501', 'not_admin');
}
for (const f of ["admin_pause_shop('kopi', 'x')", "admin_resume_shop('kopi')", 'admin_shops_to_check()', "admin_find_shops('kopi')", "admin_items_fine('{}')", "my_shop_notice('kopi')"]) await refused(() => one(null, `public.${f}`), '42501');
for (const who of [null, 'cloud@example.com', ADMIN]) { await refused(() => one(who, "public.item_checks_take('x')"), '42501'); await refused(() => one(who, "public.item_check_save('x', 'c0', 'x', 'clear')"), '42501'); await refused(() => one(who, "public.item_flags_tell('x')"), '42501'); }
for (const t of ['shop_pauses', 'item_checks', 'item_flags']) for (const who of [null, 'cloud@example.com', ADMIN]) await refused(() => as(who, `select * from app.${t}`), '42501');
assert.deepEqual(await service('public.item_checks_take($1)', ['wrong']), { ok: false });
assert.deepEqual(await service('public.item_flags_tell($1)', [null]), { ok: false });
passed('only Sellio’s admins pause, put back and read the lists; only the function, with its secret, takes and answers');

/* pausing */
const can = async (id) => (await rows('select app.can_sell($1) as r', [id]))[0].r;
assert.deepEqual([await can('cloud'), await can('kopi'), await can('late'), await can('bake')], [true, true, false, true]);
assert.deepEqual(await onMap(), ['bake', 'cloud', 'kopi']);
assert.equal(await one(ADMIN, "public.admin_pause_shop('cloud', '  We’re checking an item.\n ')"), true);
assert.equal(await one(ADMIN, "public.admin_pause_shop('cloud', 'again')"), false);
await refused(() => one(ADMIN, "public.admin_pause_shop('nobody', 'x')"), '22023', 'not_a_shop');
assert.deepEqual([await can('cloud'), await can('kopi')], [false, true]);
assert.deepEqual(await onMap(), ['bake', 'kopi']);
assert.deepEqual((await rows("select tenant_id from app.world_live_shops('popup') order by 1")).map((r) => r.tenant_id), ['bake']);
assert.deepEqual(await told('shop_paused'), [{ user_email: 'cloud@example.com', title: 'Sellio has paused your shop', message: 'We’re checking an item. Shoppers can\'t see your shop or order from it for now. Questions? hello@sellio.sg', link: '/explore/listings', priority: 'high' }]);
passed('a paused shop is off the map and out of the game at once, others stay, and its owner is told once');

const notice = await one('cloud@example.com', "public.my_shop_notice('cloud')");
assert.equal(notice.paused.note, 'We’re checking an item.'); assert.deepEqual(notice.items, []);
assert.equal(await one('kopi@example.com', "public.my_shop_notice('cloud')"), null);
assert.deepEqual(await one('kopi@example.com', "public.my_shop_notice('kopi')"), { paused: null, items: [] });
await one('cloud@example.com', "public.show_shop_place('cloud')"); await one('cloud@example.com', "public.save_shop_place('cloud', 1.43, 103.78, 'Here')");
assert.deepEqual(await onMap(), ['bake', 'kopi']);
passed('its people see the pause, nobody else does, and they can’t put themselves back on the map');

const order = (shop, who) => as(who, 'select app.jwt_email()').then(() => db.transaction(async (tx) => { await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(who ? { role: 'authenticated', email: who } : { role: 'anon' })]); return (await tx.query('insert into public.orders (tenant_id, total_amount) values ($1, 5) returning id', [shop])).rows[0].id; }));
const closed = (run) => assert.rejects(run, (e) => { assert.match(e.message, /^Store unavailable/); assert.equal(e.hint, 'store_unavailable'); return true; });
await order('kopi', null); await order('kopi', 'cashier@example.com'); await order('bake', 'someone@example.com');
await closed(() => order('cloud', 'someone@example.com')); await closed(() => order('late', null)); await closed(() => order('late', 'late@example.com'));
await one(ADMIN, "public.admin_pause_shop('kopi', '')");
await closed(() => order('kopi', null)); await closed(() => order('kopi', 'someone@example.com')); await order('kopi', 'cashier@example.com'); await order('kopi', 'kopi@example.com');
passed('a paused shop takes no orders from shoppers; a café’s own counter goes on; a lapsed shop stays closed to all');

let lists = await one(ADMIN, 'public.admin_shops_to_check()');
assert.deepEqual(lists.paused.map((s) => [s.tenant_id, s.name, s.type, s.paused]), [['kopi', "Kopi's Yard", 'merchant', true], ['cloud', 'Cloud Corner', 'individual', true]]);
assert.deepEqual(lists.paused[1].owner, { name: 'Jay', email: 'cloud@example.com', phone: '+65 8111 1111' }); assert.deepEqual(lists.paused[0].owner, { name: "Kopi's Yard", email: 'kopi@example.com', phone: '+65 8000 0000' });
assert.equal(lists.paused[0].note, 'We’re checking your shop.'); assert.equal(lists.paused[0].paused_by, ADMIN);
assert.deepEqual((await one(ADMIN, "public.admin_find_shops('k')")).map((s) => [s.tenant_id, s.paused]), [['kopi', true], ['bake', false]]);
assert.deepEqual((await one(ADMIN, "public.admin_find_shops('cloud')")).map((s) => s.tenant_id), ['cloud']); assert.deepEqual(await one(ADMIN, "public.admin_find_shops('  ')"), []); assert.deepEqual(await one(ADMIN, "public.admin_find_shops('%')"), []);
assert.equal(await one(ADMIN, "public.admin_resume_shop('kopi')"), true); assert.equal(await one(ADMIN, "public.admin_resume_shop('kopi')"), false); assert.equal(await one(ADMIN, "public.admin_resume_shop('cloud')"), true);
assert.deepEqual(await onMap(), ['bake', 'cloud', 'kopi']); await order('cloud', 'someone@example.com');
assert.equal((await told('shop_back')).length, 2);
assert.deepEqual((await rows('select tenant_id, ended_at is not null as ended, ended_by from app.shop_pauses order by 1')).map((r) => [r.tenant_id, r.ended, r.ended_by]), [['cloud', true, ADMIN], ['kopi', true, ADMIN]]);
passed('the admin finds shops, sees who owns a paused one, and puts it back; the shop is told, and the pause stays on record');

/* the list of items to look at */
// (the items on sale on the day it went in were put on the list by hand, once the AI had been tried on them)
await db.exec("insert into app.item_checks (product_id, tenant_id, seen) select p.id, p.tenant_id, app.item_seen(p) from public.products p where coalesce(p.is_active, true) and app.can_sell(p.tenant_id)");
assert.deepEqual((await rows("select product_id from app.item_checks where state = 'waiting' order by 1")).map((r) => r.product_id), ['b0', 'c0', 'k0']);
let got = await take(); assert.equal(got.ok, true); assert.deepEqual(got.items.map((i) => i.product_id).sort(), ['b0', 'c0', 'k0']);
const b0 = got.items.find((i) => i.product_id === 'b0'); assert.deepEqual([b0.shop, b0.seller, b0.country, b0.currency, b0.name], ['Sunny Bakes', 'individual', 'Malaysia', 'MYR', 'Cookies']);
assert.deepEqual((await take()).items, []); // (taken already)
for (const i of got.items) assert.deepEqual(await save(i, 'clear'), { ok: true, saved: true });
assert.equal((await rows("select count(*)::int as n from app.item_checks where state = 'clear'"))[0].n, 3);
passed('the items on sale today are looked at once, a lapsed shop’s aren’t, and none is given out twice');

let n0 = await calls();
await db.exec("update public.products set price = 13, stock_quantity = 4 where id = 'c0'"); assert.equal(await calls(), n0);
await db.exec("update public.products set name = name, is_active = true where id = 'c0'"); assert.equal(await calls(), n0); assert.deepEqual((await take()).items, []);
await db.exec("insert into public.products (id, tenant_id, name, price, image_url) values ('d1', 'cloud', 'Draft', 1, null), ('d2', 'cloud', 'Second', 1, null)"); assert.equal(await calls(), n0 + 1);
await db.exec("begin; insert into public.products (id, tenant_id, name, price) values ('d3', 'cloud', 'Third', 1); insert into public.products (id, tenant_id, name, price) values ('d4', 'cloud', 'Fourth', 1); commit"); assert.equal(await calls(), n0 + 2);
const call = (await rows('select url, headers from net.calls order by id desc limit 1'))[0]; assert.equal(call.url, 'https://gzktuteedbtnaxfdylyu.supabase.co/functions/v1/check-items'); assert.equal(call.headers['x-sellio-check'], secret);
got = await take(); assert.deepEqual(got.items.map((i) => i.product_id).sort(), ['d1', 'd2', 'd3', 'd4']); for (const i of got.items) await save(i, 'clear');
await db.exec("insert into public.products (id, tenant_id, name, price, is_active) values ('d5', 'cloud', 'Not on sale', 1, false)"); assert.equal(await calls(), n0 + 2);
await db.exec("update public.products set is_active = true where id = 'd5'"); assert.deepEqual((await take()).items.map((i) => i.product_id), ['d5']);
passed('new words, photos and options are looked at, prices and stock aren’t; one call for a whole save; an item off sale waits until it is put on');

const d5 = (await rows("select seen from app.item_checks where product_id = 'd5'"))[0];
await db.exec("update public.products set description = 'changed meanwhile' where id = 'd5'");
assert.deepEqual(await save({ product_id: 'd5', seen: d5.seen }, 'banned', { kind: 'vape', reason: 'x', sure: true }), { ok: true, saved: false });
got = await take(); assert.equal(got.items[0].description, 'changed meanwhile'); await save(got.items[0], 'clear');
passed('an answer about an item that has changed since is dropped, and the item is looked at again as it is now');

/* flags */
await db.exec("insert into public.products (id, tenant_id, name, description, price, image_url) values ('v1', 'cloud', 'Mango Ice 10,000 puffs', '5% nic', 25, 'https://img.example/v1.jpg'), ('w1', 'bake', 'Plum wine', 'home-made', 18, 'https://img.example/w1.jpg')");
got = await take(); const v1 = got.items.find((i) => i.product_id === 'v1'), w1 = got.items.find((i) => i.product_id === 'w1');
const snap = (i) => ({ name: i.name, description: i.description, price: i.price, photos: [i.image_url], listed_at: i.listed_at });
const flag = await save(v1, 'banned', { kind: 'vape', reason: 'A disposable vape.', sure: true, item: snap(v1), photo: Buffer.from('a picture').toString('base64'), type: 'image/jpeg' });
assert.ok(flag.saved && flag.flag_id); await save(w1, 'licence', { kind: 'alcohol', reason: 'Home-made alcohol.', item: snap(w1), photo: 'not base64!!', type: 'image/jpeg' });
assert.deepEqual((await rows("select id, is_active from public.products where id in ('v1','w1') order by 1")).map((r) => r.is_active), [false, true]);
assert.deepEqual(await service('public.item_flags_tell($1)', [secret]), { ok: true, shops: 1 }); assert.deepEqual(await service('public.item_flags_tell($1)', [secret]), { ok: true, shops: 0 });
assert.deepEqual(await told('item_flagged'), [ADMIN, 'second@sellio.example'].map((user_email) => ({ user_email, title: 'Check this item: looks like a vape', message: '“Mango Ice 10,000 puffs” at Cloud Corner. Hidden until you decide.', link: '/admin/shops', priority: 'high' })));
assert.deepEqual((await told('item_hidden')).map((r) => [r.user_email, r.message]), [['cloud@example.com', '“Mango Ice 10,000 puffs” is hidden from shoppers until we\'ve looked at it. The rest of your shop is open. Questions? hello@sellio.sg']]);
passed('an item the AI is sure of is hidden and alerts the admins and its owner once; one that may need a licence only goes on the list');

lists = await one(ADMIN, 'public.admin_shops_to_check()');
assert.deepEqual(lists.to_check.map((s) => [s.tenant_id, s.items.map((i) => [i.name, i.level, i.kind, i.hidden, i.gone, i.changed])]), [['cloud', [['Mango Ice 10,000 puffs', 'banned', 'vape', true, false, false]]], ['bake', [['Plum wine', 'licence', 'alcohol', false, false, false]]]]);
assert.equal(lists.to_check[0].items[0].photo, `data:image/jpeg;base64,${Buffer.from('a picture').toString('base64')}`); assert.equal(lists.to_check[1].items[0].photo, 'https://img.example/w1.jpg'); assert.equal(lists.unchecked, 0);
assert.deepEqual((await one('cloud@example.com', "public.my_shop_notice('cloud')")).items, [{ id: 'v1', name: 'Mango Ice 10,000 puffs' }]);
passed('the admin’s list has the banned one first, with the copy of its photo');

await refused(() => db.query("update public.products set is_active = true where id = 'v1'"), '42501', 'item_held');
await db.exec("update public.products set price = 20 where id = 'v1'");
await db.exec("update public.products set name = 'Phone stand', is_active = true where id = 'v1'");
lists = await one(ADMIN, 'public.admin_shops_to_check()'); assert.deepEqual([lists.to_check[0].items[0].name, lists.to_check[0].items[0].changed, lists.to_check[0].items[0].hidden], ['Mango Ice 10,000 puffs', true, false]);
got = await take(); assert.equal(got.items[0].name, 'Phone stand'); await save(got.items[0], 'banned', { kind: 'vape', reason: 'Still a vape in the photo.', sure: true, item: snap(got.items[0]) });
assert.equal((await rows("select is_active from public.products where id = 'v1'"))[0].is_active, false); assert.equal((await rows("select count(*)::int as n from app.item_flags where product_id = 'v1'"))[0].n, 1);
await db.exec("delete from public.products where id = 'v1'"); lists = await one(ADMIN, 'public.admin_shops_to_check()'); assert.deepEqual([lists.to_check[0].items[0].gone, lists.to_check[0].items[0].photo.slice(0, 15)], [true, 'data:image/jpeg']);
passed('the seller can’t just switch it back on; renamed, it is looked at again and hidden again; deleted, the proof stays');

/* pause with flags, and put back */
await db.exec("insert into public.products (id, tenant_id, name, price, image_url) values ('v2', 'cloud', 'Grape puffs', 25, 'https://img.example/v2.jpg')"); got = await take(); await save(got.items[0], 'banned', { kind: 'vape', reason: 'A vape.', sure: false, item: snap(got.items[0]) });
await service('public.item_flags_tell($1)', [secret]); assert.deepEqual((await told('item_flagged')).filter((r) => r.user_email === ADMIN).map((r) => [r.title, r.message]).slice(1), [['Check 2 items at Cloud Corner', 'The AI thinks they can\'t be sold. 1 hidden until you decide.']]);
const o = await order('cloud', 'someone@example.com'); await db.query("insert into public.order_items (tenant_id, order_id, product_id, quantity) values ('cloud', $1, 'v2', 1), ('cloud', $1, 'c0', 1)", [o]);
await one(ADMIN, "public.admin_pause_shop('cloud', 'Checking.')"); lists = await one(ADMIN, 'public.admin_shops_to_check()');
assert.deepEqual(lists.to_check.map((s) => s.tenant_id), ['bake']); assert.equal(lists.paused[0].orders, 1); assert.equal(lists.paused[0].items.length, 2);
await one(ADMIN, "public.admin_resume_shop('cloud', true)"); assert.equal(await can('cloud'), true); assert.equal((await rows("select is_active from public.products where id = 'v2'"))[0].is_active, false);
await refused(() => db.query("update public.products set is_active = true where id = 'v2'"), '42501', 'item_held'); lists = await one(ADMIN, 'public.admin_shops_to_check()'); assert.deepEqual(lists.to_check.map((s) => s.tenant_id), ['bake']); assert.deepEqual(lists.paused, []);
passed('paused, the shop moves lists with its orders counted; put back, its flagged items stay off sale and stay decided');

await db.exec("insert into public.products (id, tenant_id, name, price, image_url) values ('v3', 'cloud', 'Mango puffs (pastry)', 5, 'https://img.example/v3.jpg')"); got = await take(); const f3 = await save(got.items[0], 'banned', { kind: 'vape', reason: 'Puffs.', sure: true, item: snap(got.items[0]), photo: 'YQ==', type: 'image/png' });
assert.equal(await one(ADMIN, 'public.admin_items_fine($1)', [[f3.flag_id]]), 1); assert.equal(await one(ADMIN, 'public.admin_items_fine($1)', [[f3.flag_id]]), 0);
assert.equal((await rows("select is_active from public.products where id = 'v3'"))[0].is_active, true); assert.deepEqual((await take()).items, []);
assert.deepEqual((await rows('select decided, photo is null as gone, item from app.item_flags where id = $1', [f3.flag_id])).map((r) => [r.decided, r.gone, 'photos' in r.item]), [['fine', true, false]]);
assert.deepEqual((await told('item_back')).map((r) => [r.user_email, r.message]), [['cloud@example.com', 'We\'ve looked at “Mango puffs (pastry)”, and it\'s fine.']]);
await db.exec("update public.products set is_active = false where id = 'v3'; update public.products set is_active = true where id = 'v3'"); assert.deepEqual((await take()).items, []);
passed('“It’s fine” puts the item back, tells the seller, lets go of the photo, and the AI doesn’t flag it again unless it changes');

/* when the check itself fails */
await db.exec("insert into public.products (id, tenant_id, name, price) values ('x1', 'kopi', 'Stuck', 1)");
for (let i = 0; i < 5; i += 1) { assert.deepEqual((await take()).items.map((x) => x.product_id), ['x1']); await db.exec("update app.item_checks set taken_at = now() - interval '4 minutes' where product_id = 'x1'"); }
assert.deepEqual((await take()).items, []); assert.equal((await rows("select state from app.item_checks where product_id = 'x1'"))[0].state, 'failed');
await db.exec('select app.item_check_sweep(); select app.item_check_sweep()'); const down = await told('item_check_down'); assert.equal(down.length, 2); assert.equal(down[0].message, '1 item hasn\'t been checked. Look at them yourself, and check the AI account.');
assert.equal((await one(ADMIN, 'public.admin_shops_to_check()')).unchecked, 1);
n0 = await calls(); await db.exec("insert into public.products (id, tenant_id, name, price) values ('x2', 'kopi', 'Waits', 1); update app.item_checks set asked_at = now() - interval '5 minutes' where product_id = 'x2'; select app.item_check_sweep()"); assert.equal(await calls(), n0 + 2);
await db.exec("update public.products set description = 'again' where id = 'x1'"); assert.ok((await take()).items.some((x) => x.product_id === 'x1'));
assert.deepEqual(await rows('select jobname, schedule, command from cron.job'), [{ jobname: 'sellio-item-checks', schedule: '*/10 * * * *', command: 'select app.item_check_sweep()' }]);
passed('an item that can’t be checked is tried 5 times, then the admins hear of it once a day');

await db.exec("delete from vault.secrets; insert into public.products (id, tenant_id, name, price) values ('y1', 'kopi', 'No secret', 1)"); assert.equal((await rows("select count(*)::int as n from public.products where id = 'y1'"))[0].n, 1);
await db.exec("alter table app.item_checks rename to item_checks_gone; insert into public.products (id, tenant_id, name, price) values ('y2', 'kopi', 'Broken', 1); alter table app.item_checks_gone rename to item_checks"); assert.equal((await rows("select count(*)::int as n from public.products where id = 'y2'"))[0].n, 1);
passed('saving an item never fails because of the check');
await db.exec("delete from public.products where tenant_id = 'cloud'; delete from public.tenants where id = 'cloud'"); assert.equal((await rows("select (select count(*) from app.item_flags where tenant_id = 'cloud') + (select count(*) from app.shop_pauses where tenant_id = 'cloud') as n"))[0].n, 0);
passed('a deleted shop takes its flags and pauses with it');
console.log(`${passes} passed`);
