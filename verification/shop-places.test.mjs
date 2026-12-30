// Where shops are, for the map on Sellio's Home: supabase/migrations/<…>_shop_places.sql, in a real Postgres
// (PGlite, in WebAssembly) with stand-ins for Supabase's auth and for the tables it reads. The functions it
// leans on (who may do what, opening hours, the game's streets) are copied from the live database.
// Run from the app root after installing PGlite into a temporary directory:
// npm install --prefix /tmp/pg-verification --no-save --ignore-scripts @electric-sql/pglite@0.3.16
// node verification/shop-places.test.mjs /tmp/pg-verification [_exact_places.sql, if not yet in supabase/migrations]
// Then supabase/migrations/<…>_exact_places.sql over it: a home seller's pin is the exact spot they choose.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { metres } from '../src/home/geo.js';

const require = createRequire(path.join(path.resolve(process.argv[2] || '/tmp/pg-verification'), 'package.json'));
const { PGlite } = require('@electric-sql/pglite');
const migration = async (name) => path.join('supabase/migrations', (await readdir('supabase/migrations')).find((f) => f.endsWith(name)));
const file = await migration('_shop_places.sql'), exact = process.argv[3] || await migration('_exact_places.sql');
const db = new PGlite();
let passes = 0;
const passed = (name) => { passes += 1; console.log(`PASS ${name}`); };

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema app; create schema auth;
  grant usage on schema app, auth, public to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role; -- (as Supabase has it)
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
  create table public.tenants (id text primary key, name text not null, slug text, logo_url text, industry text, status text default 'active', country text default 'Singapore',
    currency text default 'SGD', timezone text default 'Asia/Singapore', seller_type text default 'merchant', is_public boolean default true, owner_email text, address text, created_date timestamptz default now());
  create table public.products (id text primary key, tenant_id text not null, name text not null, price numeric not null, compare_at_price numeric, image_url text, is_active boolean default true, explore_kind text, created_date timestamptz);
  create table public.business_hours (tenant_id text not null, day_of_week text not null, open_time text, close_time text, is_closed boolean default false, updated_date timestamptz default now());
  create table public.roles (id text primary key, tenant_id text, permissions jsonb);
  create table public.tenant_users (tenant_id text not null, user_email text not null, role_id text, status text default 'active', is_owner boolean default false);
  create table app.shop_selling (tenant_id text primary key, settings_saved boolean not null default false, collection_area text, collection_address text);
  create table public.notifications (id text primary key default gen_random_uuid(), created_date timestamptz default now(), tenant_id text, user_email text, type text not null, title text not null, message text not null, data jsonb, link text, priority text default 'normal');
  create table app.alert_recipients (email text primary key); create table public.super_admins (email text, is_active boolean);
  create table app.no_sell (tenant_id text primary key);
  alter table public.tenants enable row level security; alter table public.products enable row level security; alter table app.shop_selling enable row level security;
  create function app.can_sell(p_tenant_id text) returns boolean language sql stable security definer as $$ select not exists (select 1 from app.no_sell n where n.tenant_id = p_tenant_id) $$;
  -- the clock: 'test.now' is what the wall clock in the shop's town says
  create function app.world_local_now(p_tz text) returns timestamp language sql stable as $$ select current_setting('test.now')::timestamp $$;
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
  create function app.sellio_admin_emails() returns setof text language sql stable security definer set search_path to '' as $f$ select r.email from app.alert_recipients r union select lower(sa.email) from public.super_admins sa where coalesce(sa.is_active, true) $f$;
  create function app.is_sellio_admin() returns boolean language sql stable security definer set search_path to '' as $f$ select app.jwt_email() is not null and exists (select 1 from app.sellio_admin_emails() a(email) where lower(btrim(a.email)) = app.jwt_email()) $f$;
  create function app.referral_owner_emails(p_tenant_id text) returns setof text language sql stable security definer set search_path to '' as $f$
    select distinct x.e from (select lower(btrim(t.owner_email)) as e from public.tenants t where t.id = p_tenant_id
      union all select lower(btrim(tu.user_email)) from public.tenant_users tu where tu.tenant_id = p_tenant_id and coalesce(tu.is_owner, false) and coalesce(tu.status, 'active') = 'active') x where x.e is not null and x.e <> '' $f$;
  create function app.listing_kind(p_item_kind text, p_industry text) returns text language sql immutable set search_path to '' as $f$
    select coalesce(p_item_kind, case when coalesce(p_industry, '') = 'f&b' then 'food' when nullif(btrim(coalesce(p_industry, '')), '') is not null then 'goods' end) $f$;
  create function app.world_hhmm(p_text text) returns time language sql immutable set search_path to '' as $f$
    select case when p_text ~ '^\\s*([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?\\s*$' then btrim(p_text)::time end $f$;
  create function app.world_is_fnb_industry(p_industry text) returns boolean language sql immutable set search_path to '' as $f$ select coalesce(lower(p_industry), '') ~ '(f.?b|cafe|restaurant|food|beverage|bar)' $f$;
  create function app.world_live_shops(p_district text) returns table(tenant_id text, created_date timestamptz, owner_email text) language sql stable security definer set search_path to '' as $f$
    select t.id, t.created_date, lower(btrim(t.owner_email)) from public.tenants t
     where t.status = 'active'
       and case p_district when 'popup' then t.seller_type = 'individual' and exists (select 1 from app.shop_selling s where s.tenant_id = t.id and s.settings_saved)
                           when 'fnb' then t.seller_type = 'merchant' and app.world_is_fnb_industry(t.industry) else false end
       and app.can_sell(t.id) and exists (select 1 from public.products p where p.tenant_id = t.id and p.is_active) $f$;
  create function app.shop_text(p_value jsonb, p_max integer, p_label text) returns text language plpgsql immutable set search_path to '' as $f$
  declare v text;
  begin
    if p_value is null or jsonb_typeof(p_value) = 'null' then return null; end if;
    if jsonb_typeof(p_value) <> 'string' then raise exception '% must be text.', p_label using errcode = '22023', hint = 'invalid_settings'; end if;
    v := nullif(btrim(regexp_replace(p_value #>> '{}', '[[:cntrl:]]', ' ', 'g')), '');
    if v is not null and char_length(v) > p_max then raise exception '% can be at most % characters.', p_label, p_max using errcode = '22023', hint = 'invalid_settings'; end if;
    return v;
  end $f$;
`);
const before = (await db.query("select n.nspname || '.' || p.proname as f, md5(pg_get_functiondef(p.oid)) as d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app','public','auth') order by 1")).rows;
await db.exec(await readFile(file, 'utf8'));
const after = new Map((await db.query("select n.nspname || '.' || p.proname as f, md5(pg_get_functiondef(p.oid)) as d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app','public','auth')")).rows.map((r) => [r.f, r.d]));
assert.ok(before.every((r) => after.get(r.f) === r.d));
assert.equal((await db.query('select count(*)::int as n from app.shop_places')).rows[0].n, 0);
passed('it goes in whole, changes no function that was there, and fills in no place for anyone');

const picture = (n) => `https://img.example/${n}.jpg`;
await db.exec(`
  insert into public.tenants (id, name, slug, seller_type, industry, country, currency, is_public, owner_email) values
    ('kopi',   ' Kopi''s Yard ', 'kopi',   'merchant',   'f&b',    'Singapore', 'SGD', true,  'alvin@example.com'),
    ('mart',   'Corner Mart',    'mart',   'merchant',   'retail', 'Singapore', 'SGD', true,  'mart@example.com'),
    ('bake',   'Sunny Bakes',    'bake',   'individual', '',       'Singapore', 'SGD', true,  'bake@example.com'),
    ('crab',   'Xie Lao Ma',     'crab',   'individual', '',       'Malaysia',  'MYR', true,  'crab@example.com'),
    ('lost',   'Nowhere Yet',    'lost',   'individual', '',       'Singapore', null,  true,  'lost@example.com'),
    ('hidden', 'Hidden',         'hidden', 'merchant',   'f&b',    'Singapore', 'SGD', false, 'x@example.com'),
    ('lapsed', 'Lapsed',         'lapsed', 'merchant',   'f&b',    'Singapore', 'SGD', true,  'x@example.com'),
    ('bare',   'No items',       'bare',   'individual', '',       'Singapore', 'SGD', true,  'x@example.com'),
    ('noslug', 'No link',        null,     'individual', '',       'Singapore', 'SGD', true,  'x@example.com');
  insert into app.no_sell values ('lapsed');
  insert into app.shop_selling values ('bake', true, ' Marsiling MRT ', '12 Secret Road'), ('crab', false, 'Not saved yet', null);
  insert into public.products (id, tenant_id, name, price, image_url, is_active, explore_kind, created_date) values
    ('k1', 'kopi', ' Kopi O ', 1.4, ' ${picture('k1')} ', true, null, '2026-12-01'), ('k2', 'kopi', 'Teh', 1.6, '${picture('k2')}', true, null, '2026-12-03'),
    ('k3', 'kopi', 'Toast', 2.8, '${picture('k3')}', null, null, '2026-12-02'), ('k4', 'kopi', 'Eggs', 3, '${picture('k4')}', true, null, '2026-11-20'),
    ('k5', 'kopi', 'Mug', 12, null, true, 'goods', '2026-12-05'), ('k6', 'kopi', 'Gone', 9, '${picture('k6')}', false, null, '2026-12-06'),
    ('m1', 'mart', 'Soap', 2, '${picture('m1')}', true, null, '2026-12-02'), ('b1', 'bake', 'Cookies', 12, '${picture('b1')}', true, 'food', '2026-12-07'),
    ('b2', 'bake', 'Apron', 20, '${picture('b2')}', true, 'goods', '2026-12-04'), ('c1', 'crab', 'Crab', 88, '${picture('c1')}', true, null, '2026-12-08'),
    ('l1', 'lost', 'Candle', 15, '${picture('l1')}', true, 'goods', '2026-12-09'), ('l2', 'lost', 'Soy wax', 9, '  ', true, 'goods', '2026-12-10'),
    ('h1', 'hidden', 'x', 1, '${picture('h1')}', true, null, '2026-12-09'), ('p1', 'lapsed', 'x', 1, '${picture('p1')}', true, null, '2026-12-09'), ('n1', 'noslug', 'x', 1, '${picture('n1')}', true, null, '2026-12-09');
  insert into app.alert_recipients values ('admin@sellio.example');
  insert into public.roles values ('manager', 'kopi', '["orders.view", "settings.edit"]'), ('cashier', 'kopi', '["orders.view", "settings.view"]'), ('elsewhere', 'mart', '["settings.edit"]');
  insert into public.tenant_users values
    ('kopi', 'Alvin@Example.com', null, 'active', true), ('kopi', 'manager@example.com', 'manager', 'active', false), ('kopi', 'cashier@example.com', 'cashier', 'active', false),
    ('kopi', 'left@example.com', 'manager', 'suspended', false), ('mart', 'mart@example.com', null, 'active', true), ('mart', 'cashier@example.com', 'elsewhere', 'active', false),
    ('bake', 'bake@example.com', null, 'active', true), ('bake', 'helper@example.com', null, 'active', false), ('crab', 'crab@example.com', null, 'active', true),
    ('hidden', 'x@example.com', null, 'active', true), ('lapsed', 'x@example.com', null, 'active', true), ('bare', 'x@example.com', null, 'active', true), ('noslug', 'x@example.com', null, 'active', true);
`);
await db.exec("select set_config('test.now', '2026-12-30 12:00', false)"); // a Wednesday

// each question in a transaction of its own, as the database gets it from the app
async function as(email, sql, args = []) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(email ? { role: 'authenticated', email, sub: '11111111-1111-4111-8111-111111111111' } : { role: 'anon' })]);
    await tx.exec(`set local role ${email ? 'authenticated' : 'anon'}`);
    return (await tx.query(sql, args)).rows;
  });
}
const save = async (email, shop, lat, lng, area = null) => (await as(email, 'select public.save_shop_place($1, $2, $3, $4) as r', [shop, lat, lng, area]))[0].r;
const refused = (run, code, hint) => assert.rejects(run, (e) => { assert.equal(e.code, code, e.message); if (hint) assert.equal(e.hint, hint); return true; });
const places = async (who = null) => as(who, 'select * from public.explore_places()');
const near = async (lat, lng, more = '', args = []) => as(null, `select * from public.explore_near($1, $2${more})`, [lat, lng, ...args]);
const row = async (shop) => (await db.query('select * from app.shop_places where tenant_id = $1', [shop])).rows[0];

/* who may */
await refused(() => as(null, "select public.my_shop_place('kopi')"), '42501');
await refused(() => as(null, "select public.save_shop_place('kopi', 1.4, 103.7)"), '42501');
for (const call of ["hide_shop_place('kopi')", "show_shop_place('kopi')", 'admin_hidden_places()', "admin_show_place('kopi')"]) await refused(() => as(null, `select public.${call}`), '42501');
passed('a visitor can’t ask about, set, hide or put back a shop’s place');
for (const who of ['stranger@example.com', 'cashier@example.com', 'left@example.com', 'mart@example.com']) {
  await refused(() => save(who, 'kopi', 1.4, 103.7), '42501', 'not_allowed');
  await refused(() => as(who, "select public.my_shop_place('kopi')"), '42501', 'not_allowed');
  for (const what of ['hide', 'show']) await refused(() => as(who, `select public.${what}_shop_place('kopi')`), '42501', 'not_allowed');
}
for (const who of ['stranger@example.com', 'helper@example.com', 'alvin@example.com']) { await refused(() => save(who, 'bake', 1.4, 103.7), '42501', 'not_owner'); await refused(() => as(who, "select public.my_shop_place('bake')"), '42501', 'not_owner'); }
await refused(() => save('alvin@example.com', 'no-such-shop', 1.4, 103.7), '22023', 'not_a_shop');
assert.equal((await db.query('select count(*)::int as n from app.shop_places')).rows[0].n, 0);
passed('nor can anyone from outside the shop, staff who may not change its settings, or staff who have left; only the owner for a home seller');
await refused(() => as('alvin@example.com', 'select * from app.shop_places'), '42501');
await refused(() => as('alvin@example.com', "insert into app.shop_places (tenant_id, lat, lng, exact) values ('kopi', 1, 1, true)"), '42501');
await refused(() => as('alvin@example.com', 'select app.place_editor($1)', ['kopi']), '42501');
passed('the table itself is out of reach, for its owner too');

/* a merchant's door */
assert.deepEqual(await as('alvin@example.com', "select public.my_shop_place('kopi') as r").then(([x]) => x.r), { type: 'merchant', set: false, off: false, lat: null, lng: null, exact: false, area: null, updated_at: null, kinds: ['food', 'goods'], on_sale: true });
assert.deepEqual(await as('x@example.com', "select public.my_shop_place('bare') as r").then(([x]) => [x.r.kinds, x.r.on_sale]), [[], false]);
const DOOR = [1.4356789123, 103.7791234567];
let r = await save('Alvin@example.com', 'kopi', ...DOOR, '  Marsiling\n');
assert.deepEqual([r.set, r.lat, r.lng, r.exact, r.area, r.on_sale], [true, 1.43568, 103.77912, true, 'Marsiling', true]);
r = await save('manager@example.com', 'kopi', 1.436, 103.78);
assert.deepEqual([r.lat, r.lng, r.exact, r.area], [1.436, 103.78, true, null]);
assert.equal((await row('kopi')).set_by, '11111111-1111-4111-8111-111111111111');
await save('alvin@example.com', 'kopi', ...DOOR, 'Marsiling');
passed('a merchant’s place is its door, to the metre, set by the owner or staff who may change the settings, and moved the same way');
for (const [lat, lng] of [[null, 103.7], [1.4, null], [0, 0], [91, 103], [1.4, 181], ['NaN', 103.7], [1.4, 'NaN'], ['Infinity', 103.7], [1.4, '-Infinity']]) await refused(() => save('alvin@example.com', 'kopi', lat, lng), '22023', 'no_place');
await refused(() => save('alvin@example.com', 'kopi', 1.4, 103.7, 'x'.repeat(61)), '22023', 'invalid_settings');
assert.equal((await row('kopi')).lat, 1.43568);
passed('no place, half a place, the middle of the ocean and what isn’t a number are refused, and the old place stays');

/* a home seller's area */
const HOME = [1.4371234, 103.7863219];
r = await save('bake@example.com', 'bake', ...HOME, 'Woodlands');
assert.deepEqual([r.lat, r.lng, r.exact], [1.4375, 103.7875, false]);
const kept = await row('bake');
assert.deepEqual([kept.lat, kept.lng, kept.exact], [1.4375, 103.7875, false]);
assert.ok(!JSON.stringify(kept).includes('1.4371') && !JSON.stringify(kept).includes('103.7863'));
passed('a home seller’s own spot is never kept: only the middle of its square');
let furthest = 0;
for (let i = 0; i < 400; i += 1) {
  const at = [1.2 + Math.random() * 5, 100 + Math.random() * 5];
  const { rows: [g] } = await db.query('select app.place_square($1) as lat, app.place_square($2) as lng, app.place_square(app.place_square($1)) as again, app.metres_between($1, $2, app.place_square($1), app.place_square($2)) as away', at);
  assert.equal(g.lat, g.again); furthest = Math.max(furthest, g.away);
  assert.ok(Math.abs(g.away - metres([at[1], at[0]], [g.lng, g.lat])) < 0.01);
}
assert.ok(furthest > 330 && furthest < 395, String(furthest));
passed(`which is up to ${Math.round(furthest)} m from them; rounding twice changes nothing; and the sum is the app’s own`);

/* the map, for anyone */
await save('mart@example.com', 'mart', 1.4401, 103.7801, 'Woodlands');
await save('crab@example.com', 'crab', 1.5559, 103.7801, 'Austin');
for (const shop of ['hidden', 'lapsed', 'bare', 'noslug']) await save('x@example.com', shop, 1.43, 103.77);
const list = await places();
assert.deepEqual(list.map((x) => x.id), ['crab', 'bake', 'kopi', 'mart']);
assert.deepEqual(await places('stranger@example.com'), list);
passed('the map has the shops Explore has, when they have said where they are: not a hidden one, one that can’t sell, one without items or one without a link');
const by = Object.fromEntries(list.map((x) => [x.id, x]));
assert.deepEqual(Object.keys(by.kopi).sort(), ['area', 'closes', 'country', 'currency', 'exact', 'id', 'in_world', 'industry', 'kinds', 'lat', 'lng', 'logo_url', 'name', 'open_now', 'opens', 'picks', 'slug', 'type'].sort());
assert.deepEqual([by.kopi.name, by.kopi.type, by.kopi.lat, by.kopi.lng, by.kopi.exact, by.kopi.area, by.kopi.kinds, by.kopi.in_world], ["Kopi's Yard", 'merchant', 1.43568, 103.77912, true, 'Marsiling', ['food', 'goods'], true]);
assert.deepEqual([by.bake.type, by.bake.lat, by.bake.lng, by.bake.exact, by.bake.area, by.bake.kinds, by.bake.in_world], ['individual', 1.4375, 103.7875, false, 'Marsiling MRT', ['food', 'goods'], true]);
assert.deepEqual([by.crab.area, by.crab.in_world, by.crab.kinds, by.mart.in_world, by.mart.kinds], ['Austin', false, [], false, ['goods']]);
assert.deepEqual(by.kopi.picks.map((p) => [p.id, p.name, p.image_url]), [['k2', 'Teh', picture('k2')], ['k3', 'Toast', picture('k3')], ['k1', 'Kopi O', picture('k1')]]);
assert.ok(!/Secret|example\.com"|owner|address|set_by|updated_at/.test(JSON.stringify(list)));
passed('with what the map shows of each, three pictures at most, the home seller’s own words for the area, and no address, email or who set it');

/* opening hours */
const hours = async (rows) => { await db.exec("delete from public.business_hours where tenant_id = 'kopi'"); for (const [day, open, close, shut = false] of rows) await db.query("insert into public.business_hours values ('kopi', $1, $2, $3, $4)", [day, open, close, shut]); };
const at = async (now) => { await db.query("select set_config('test.now', $1, false)", [now]); const k = (await places()).find((x) => x.id === 'kopi'); return [k.open_now, k.opens, k.closes]; };
assert.deepEqual(await at('2026-12-30 12:00'), [null, null, null]);
await hours([['wednesday', '09:00', '21:00'], ['Thursday', '10:30', '21:00'], ['friday', null, null, true], ['saturday', '18:00', '02:00'], ['sunday', 'soon', 'later']]);
assert.deepEqual(await at('2026-12-30 12:00'), [true, null, '21:00']);
assert.deepEqual(await at('2026-12-30 08:59'), [false, '09:00', null]);
assert.deepEqual(await at('2026-12-30 21:00'), [false, '10:30', null]);
assert.deepEqual(await at('2026-12-31 22:00'), [false, null, null]);
assert.deepEqual(await at('2027-01-01 12:00'), [false, '18:00', null]);
assert.deepEqual(await at('2027-01-02 23:30'), [true, null, '02:00']);
assert.deepEqual(await at('2027-01-02 12:00'), [false, '18:00', null]);
assert.deepEqual(await at('2027-01-03 12:00'), [null, null, null]);
await db.exec("insert into public.business_hours values ('bake', 'sunday', '09:00', '21:00', false)");
assert.equal((await places()).find((x) => x.id === 'bake').open_now, null);
passed('opening hours: open until, when it opens next (today or tomorrow), closed, past midnight, and nothing said when there are none');

/* a shop that changes kind */
await db.exec("update public.tenants set seller_type = 'individual' where id = 'mart'; update public.tenants set seller_type = 'merchant' where id = 'bake'");
const turned = Object.fromEntries((await places()).map((x) => [x.id, x]));
assert.deepEqual([turned.mart.lat, turned.mart.lng, turned.mart.exact], [1.4425, 103.7825, false]);
assert.deepEqual([turned.bake.lat, turned.bake.exact], [1.4375, false]);
await db.exec("insert into public.tenant_users values ('mart', 'mart2@example.com', null, 'active', true)");
r = (await as('mart2@example.com', "select public.my_shop_place('mart') as r"))[0].r;
assert.deepEqual([r.lat, r.lng, r.exact], [1.4425, 103.7825, false]);
passed('a business that becomes a home seller shows its area only from then on; a home seller who becomes a business shows the area until they set the door');
const [first] = (await near(1.4425, 103.7825)); assert.equal(first.shop_id, 'mart');
await db.exec("update public.tenants set seller_type = 'merchant' where id = 'mart'; update public.tenants set seller_type = 'individual' where id = 'bake'");

/* near */
let items = await near(1.4357, 103.7791);
assert.deepEqual(Object.keys(items[0]), ['product_id', 'product_name', 'price', 'compare_at_price', 'image_url', 'listed_at', 'shop_id', 'shop_name', 'shop_slug', 'shop_logo_url', 'shop_type', 'currency', 'total_count']);
assert.deepEqual(items.map((x) => x.product_id), ['k2', 'k3', 'm1', 'k1', 'b1', 'k4', 'b2', 'c1', 'l1']);
assert.equal(Number(items[0].total_count), 9);
assert.deepEqual([items[0].product_name, items[0].shop_name, items[0].shop_type, items.at(-1).currency], ['Teh', "Kopi's Yard", 'merchant', 'SGD']);
passed('what is near: the nearest shop first, a further item of one shop counting as further away, and shops without a place last');
assert.deepEqual((await near(1.4357, 103.7791, ", p_kind => 'food'")).map((x) => x.product_id), ['k2', 'k3', 'k1', 'b1', 'k4']);
assert.deepEqual((await near(1.4357, 103.7791, ", p_kind => 'home'")).map((x) => x.product_id), ['b1', 'b2', 'c1', 'l1']);
assert.deepEqual((await near(1.4357, 103.7791, ", p_kind => 'merchants'")).map((x) => x.shop_id).filter((x, i, a) => a.indexOf(x) === i), ['kopi', 'mart']);
assert.deepEqual((await near(1.4357, 103.7791, ', p_country => $3', ['Malaysia'])).map((x) => x.product_id), ['c1']);
assert.equal((await near(1.4357, 103.7791, ', p_limit => 3')).length, 3);
assert.equal((await near(1.4357, 103.7791, ', p_limit => 0')).length, 1);
assert.equal((await near(1.5559, 103.7801))[0].shop_id, 'crab');
passed('by category and country, as many as asked for');

/* off the map, and back */
const mine = async (what, who = 'alvin@example.com', shop = 'kopi') => (await as(who, `select public.${what}($1) as r`, [shop]))[0].r;
r = await mine('hide_shop_place');
assert.deepEqual([r.set, r.off, r.lat, r.lng, r.area], [false, true, 1.43568, 103.77912, 'Marsiling']);
assert.ok(!(await places()).some((x) => x.id === 'kopi'));
items = await near(1.4357, 103.7791); assert.equal(items[0].shop_id, 'mart'); assert.ok(items.findIndex((x) => x.shop_id === 'kopi') > items.findIndex((x) => x.shop_id === 'crab'));
let k = await row('kopi'); assert.ok(k.off_at && k.off_by === '11111111-1111-4111-8111-111111111111' && k.lat === 1.43568);
const when = k.off_at; await mine('hide_shop_place'); assert.deepEqual((await row('kopi')).off_at, when);
passed('taken off the map, a shop’s pin is gone at once, its items count as without a place, and the place itself is kept');
r = await mine('show_shop_place', 'manager@example.com'); assert.deepEqual([r.set, r.off, r.lat], [true, false, 1.43568]); k = await row('kopi'); assert.deepEqual([k.off_at, k.off_by], [null, null]);
assert.ok((await places()).some((x) => x.id === 'kopi'));
await mine('hide_shop_place'); r = await save('alvin@example.com', 'kopi', 1.436, 103.78, 'Marsiling'); assert.deepEqual([r.set, r.off, r.lat], [true, false, 1.436]);
assert.deepEqual([(await mine('hide_shop_place', 'x@example.com', 'lapsed')).off, (await mine('show_shop_place', 'x@example.com', 'lapsed')).set], [true, true]);
await db.exec("delete from app.shop_places where tenant_id = 'bare'"); r = await mine('hide_shop_place', 'x@example.com', 'bare'); assert.deepEqual([r.set, r.off], [false, false]); r = await mine('show_shop_place', 'x@example.com', 'bare'); assert.deepEqual([r.set, r.off], [false, false]);
passed('its own people put it back with one call, or by choosing a new place; a shop that never had one has nothing to hide');

/* Sellio's admins */
const ADMIN = 'Admin@Sellio.example';
for (const who of ['alvin@example.com', 'stranger@example.com']) { await refused(() => as(who, 'select public.admin_hidden_places()'), '42501', 'not_admin'); await refused(() => as(who, "select public.admin_show_place('kopi')"), '42501', 'not_admin'); }
assert.deepEqual((await as(ADMIN, 'select public.admin_hidden_places() as r'))[0].r, []);
await mine('hide_shop_place', 'bake@example.com', 'bake'); await new Promise((ok) => setTimeout(ok, 5)); await mine('hide_shop_place');
const hidden = (await as(ADMIN, 'select public.admin_hidden_places() as r'))[0].r;
assert.deepEqual(hidden.map((x) => [x.tenant_id, x.name, x.type, x.area]), [['kopi', "Kopi's Yard", 'merchant', 'Marsiling'], ['bake', 'Sunny Bakes', 'individual', 'Woodlands']]);
assert.ok(hidden.every((x) => x.off_at) && !/1\.4|103\.|example\.com|Secret|lat|lng/.test(JSON.stringify(hidden)));
passed('Sellio’s admins, and nobody else, see which shops have come off, and not where they are');
assert.equal((await as(ADMIN, "select public.admin_show_place('bake') as r"))[0].r, true);
assert.deepEqual((await places()).filter((x) => ['bake', 'kopi'].includes(x.id)).map((x) => x.id), ['bake']);
const told = (await db.query('select * from public.notifications')).rows;
assert.deepEqual(told.map((x) => [x.user_email, x.type, x.title, x.link, x.data.shop_id]), [['bake@example.com', 'shop_place', 'Your shop is back on the map', '/TenantSettings', 'bake']]);
assert.match(told[0].message, /Sellio put Sunny Bakes back on its map/);
assert.equal((await as(ADMIN, "select public.admin_show_place('bake') as r"))[0].r, false); assert.equal((await as(ADMIN, "select public.admin_show_place('no-such-shop') as r"))[0].r, false);
assert.equal((await db.query('select count(*)::int as n from public.notifications')).rows[0].n, 1);
await db.exec('alter table public.notifications add constraint broken check (false) not valid'); assert.equal((await as(ADMIN, "select public.admin_show_place('kopi') as r"))[0].r, true); assert.ok((await places()).some((x) => x.id === 'kopi')); await db.exec('alter table public.notifications drop constraint broken');
passed('an admin can put a pin back; the owner is told, once; and a message that can’t be sent doesn’t stop it');
await db.exec("delete from public.tenants where id = 'crab'"); assert.equal(await row('crab'), undefined);
passed('a deleted shop takes its place with it');

/* exact spots, a home seller's too */
{
  const defs = async () => new Map((await db.query("select n.nspname || '.' || p.proname as f, pg_get_functiondef(p.oid) as d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app','public')")).rows.map((x) => [x.f, x.d]));
  const was = await defs(), area = await row('bake'), shown = async (id) => (await places()).find((x) => x.id === id);
  await db.exec(await readFile(exact, 'utf8'));
  const now = await defs(); assert.deepEqual([...was].filter(([f, d]) => now.get(f) !== d).map(([f]) => f).sort(), ['public.explore_near', 'public.explore_places', 'public.my_shop_place', 'public.save_shop_place']);
  await assert.rejects(readFile(exact, 'utf8').then((sql) => db.exec(sql)), /Not as expected, so nothing was changed/);
  let b = await shown('bake'); assert.deepEqual([b.lat, b.lng, b.exact], [area.lat, area.lng, false]); assert.equal((await as('bake@example.com', "select public.my_shop_place('bake') as r"))[0].r.exact, false);
  passed('exact spots: four functions change, once; a home seller’s place from before stays an area');
  b = await save('bake@example.com', 'bake', ...HOME, 'Woodlands'); assert.deepEqual([b.lat, b.lng, b.exact], [1.43712, 103.78632, true]);
  b = await shown('bake'); assert.deepEqual([b.lat, b.lng, b.exact, b.type], [1.43712, 103.78632, true, 'individual']); assert.equal((await near(1.43712, 103.78632))[0].shop_id, 'bake');
  passed('set again, it is the spot they chose, as a shop’s door is, on the map and for “near you”');
  b = await save('bake@example.com', 'bake', 1.4375, 103.7875, 'Woodlands'); assert.deepEqual([b.lat, b.lng, b.exact], [1.4375, 103.7875, false]);
  b = await save('mart@example.com', 'mart', 1.4425, 103.7825); assert.equal(b.exact, true); // (a shop, at the very middle of a square)
  for (const [lat, lng] of [[null, 103.7], [0, 0], ['NaN', 103.7], [1.4, 'NaN'], ['Infinity', 103.7]]) await refused(() => save('bake@example.com', 'bake', lat, lng), '22023', 'no_place');
  passed('an app that hasn’t been updated sends the middle of a square, which is kept as an area; a shop’s door is always a door; what isn’t a place is still refused');
}

/* rights, as Supabase's own checks look at them */
const rights = (await db.query(`select p.proname as f, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as signed_in, p.prosecdef as definer, p.proconfig::text as config
  from pg_proc p where p.proname in ('explore_places','explore_near','my_shop_place','save_shop_place','hide_shop_place','show_shop_place','admin_hidden_places','admin_show_place','place_editor','place_square','metres_between') order by 1`)).rows;
assert.deepEqual(rights.map((x) => [x.f, x.anon, x.signed_in]), [['admin_hidden_places', false, true], ['admin_show_place', false, true], ['explore_near', true, true], ['explore_places', true, true], ['hide_shop_place', false, true], ['metres_between', false, false], ['my_shop_place', false, true], ['place_editor', false, false], ['place_square', false, false], ['save_shop_place', false, true], ['show_shop_place', false, true]]);
assert.ok(rights.every((x) => /search_path=/.test(x.config)));
assert.equal((await db.query("select relrowsecurity as on from pg_class where oid = 'app.shop_places'::regclass")).rows[0].on, true);
passed('who may call what, and the table locked to everyone');

console.log(`${passes} checks passed`);
