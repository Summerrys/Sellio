// Sellio's shops in a real Postgres (PGlite), with stand-ins for Supabase's auth, Vault, pg_net and pg_cron and for the
// tables that are read; the functions it leans on are copied from the live database (30 Dec 2026). For
// shop-checks.test.mjs and report-and-block.test.mjs. Install PGlite into a temporary directory first:
// npm install --prefix /tmp/pg-verification --no-save --ignore-scripts @electric-sql/pglite@0.3.16
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const MIGRATIONS = 'supabase/migrations';
/** A migration by the end of its name. */
export const migration = async (end) => readFile(path.join(MIGRATIONS, (await readdir(MIGRATIONS)).find((f) => f.endsWith(end))), 'utf8');

/** The database with four shops: Cloud Corner and Sunny Bakes (home sellers), Kopi's Yard, and one whose plan has ended. */
export async function shopsDb(where = process.argv[2]) {
  const { PGlite } = createRequire(path.join(path.resolve(where || '/tmp/pg-verification'), 'package.json'))('@electric-sql/pglite');
  const db = new PGlite();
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
  create table public.app_users (id text primary key default gen_random_uuid(), email text, full_name text, phone text, created_date timestamptz default now());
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
  return db;
}
