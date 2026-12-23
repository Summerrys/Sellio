// Who may use a shop's chats (supabase/…/*chat_with_buyers_switch.sql): the owner always; staff
// only with their role's "Chat with Buyers" (chats.view), not with View orders alone. In PGlite,
// with the chat functions of 20261109150000_chat_archive_delete_presence.sql: before and after the
// change, each role reading, counting, answering and being alerted, and what the buyer sees online.
// Order alerts keep going to everyone who can see orders. The app's side:
// verification/staff-chat-switch.dom.mjs.
// Run: node verification/chat-access.test.mjs /tmp/sellio-verification
import { createRequire } from 'node:module';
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
// Who can see orders, as it is on Sellio (the order alerts' list, which must not change).
const ORDER_PEOPLE = `
create function app.chat_seller_emails(p_tenant_id text) returns setof text language sql stable security definer set search_path to '' as $$
  select distinct lower(btrim(tu.user_email)) from public.tenant_users tu
    left join public.roles r on r.id = tu.role_id and r.tenant_id = tu.tenant_id
   where tu.tenant_id = p_tenant_id and tu.status = 'active' and nullif(btrim(coalesce(tu.user_email, '')), '') is not null
     and (coalesce(tu.is_owner, false) or coalesce(r.permissions, '[]'::jsonb) ? 'orders.view' or coalesce(r.permissions, '[]'::jsonb) ? '*') $$;`;
await db.exec(`
  create schema app; create schema auth; create schema storage;
  create role anon; create role authenticated; create role service_role;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  create function app.jwt_email() returns text language sql stable set search_path to '' as $$ select nullif(lower(coalesce(auth.jwt() ->> 'email', '')), '') $$;
  create table storage.objects (bucket_id text, name text, owner_id text);
  create table public.tenants (id text primary key, name text, slug text, is_public boolean default true, logo_url text, currency text, seller_type text);
  create table public.products (id text primary key, tenant_id text, name text, price numeric, compare_at_price numeric, image_url text, is_active boolean default true, track_inventory boolean default false, stock_quantity int);
  create table public.app_users (id text, email text, full_name text, created_date timestamptz default now());
  create table public.roles (id text primary key, tenant_id text not null, name text not null, permissions jsonb default '[]'::jsonb);
  create table public.tenant_users (tenant_id text not null, user_email text not null, role_id text, status text default 'active', is_owner boolean default false);
  create table public.notifications (id text default gen_random_uuid()::text, tenant_id text, user_email text, type text not null, title text not null, message text not null, data jsonb, link text, is_read boolean default false, read_at timestamptz, priority text);
  create table public.chat_conversations (id text primary key default gen_random_uuid()::text, tenant_id text not null, product_id text, buyer_email text not null, buyer_name text, product_name text not null, product_image_url text,
    created_at timestamptz not null default now(), last_message_at timestamptz not null default now(), last_message_preview text, last_sender text, buyer_unread int not null default 0, seller_unread int not null default 0, buyer_read_at timestamptz, seller_read_at timestamptz);
  create unique index on public.chat_conversations (product_id, buyer_email) where product_id is not null;
  create table public.chat_messages (id bigint generated always as identity primary key, conversation_id text not null, sender_role text not null, body text, image_path text, created_at timestamptz not null default now());
  create function app.can_sell(text) returns boolean language sql stable as $$ select true $$;
  create function app.is_member(p_tenant_id text) returns boolean language sql stable security definer set search_path to '' as $$
    select exists (select 1 from public.tenant_users tu where tu.tenant_id = p_tenant_id and lower(tu.user_email) = app.jwt_email() and tu.status = 'active') $$;
  create function app.has_permission(p_tenant_id text, p_permission text) returns boolean language sql stable security definer set search_path to '' as $$
    select exists (select 1 from public.tenant_users tu left join public.roles r on r.id = tu.role_id and r.tenant_id = tu.tenant_id
     where tu.tenant_id = p_tenant_id and lower(tu.user_email) = app.jwt_email() and tu.status = 'active'
       and (coalesce(tu.is_owner, false) or coalesce(r.permissions, '[]'::jsonb) ? p_permission or coalesce(r.permissions, '[]'::jsonb) ? '*')) $$;
  -- As they were before the switch.
  create function app.chat_is_seller(p_tenant_id text) returns boolean language sql stable security definer set search_path to '' as $$ select app.has_permission(p_tenant_id, 'orders.view') $$;
  ${ORDER_PEOPLE}
  -- Live updates (row security on chat_conversations) and the chats' photos (storage).
  create function app.chat_can_read(p_conversation_id text) returns boolean language sql stable security definer set search_path to '' as $$
    select exists (select 1 from public.chat_conversations c where c.id = p_conversation_id and (c.buyer_email = app.jwt_email() or app.chat_is_seller(c.tenant_id))) $$;
  create function app.chat_can_see_image(p_name text) returns boolean language sql stable security definer set search_path to '' as $$
    select exists (select 1 from public.chat_messages m join public.chat_conversations c on c.id = m.conversation_id where m.image_path = p_name and (c.buyer_email = app.jwt_email() or app.chat_is_seller(c.tenant_id))) $$;
  create function app.chat_seller_tenants() returns table(tenant_id text) language sql stable security definer set search_path to '' as $$
    select distinct tu.tenant_id from public.tenant_users tu left join public.roles r on r.id = tu.role_id and r.tenant_id = tu.tenant_id
     where lower(tu.user_email) = app.jwt_email() and tu.status = 'active'
       and (coalesce(tu.is_owner, false) or coalesce(r.permissions, '[]'::jsonb) ? 'orders.view' or coalesce(r.permissions, '[]'::jsonb) ? '*') $$;
`);
await db.exec(await migration('chat_archive_delete_presence'));
await db.exec(`
  insert into public.tenants (id, name, slug, seller_type) values ('kopi', 'Kopi Corner', 'kopi-corner', 'merchant'), ('bake', 'Bake Habit', 'bake-habit', 'merchant');
  insert into public.products (id, tenant_id, name, price) values ('p1', 'kopi', 'Kaya toast set', 4.8), ('p2', 'bake', 'Brownies', 6);
  insert into public.roles (id, tenant_id, name, permissions) values
    ('r-owner', 'kopi', 'Owner', '["orders.view","orders.edit"]'), ('r-cashier', 'kopi', 'Cashier', '["orders.view","orders.create"]'),
    ('r-kitchen', 'kopi', 'Kitchen Staff', '["orders.view","orders.edit"]'), ('r-all', 'kopi', 'Everything', '["*"]'), ('r-stock', 'kopi', 'Inventory Staff', '["inventory.view"]');
  insert into public.tenant_users (tenant_id, user_email, role_id, status, is_owner) values
    ('kopi', 'Owner@kopi.sg', 'r-owner', 'active', true), ('kopi', 'cashier@kopi.sg', 'r-cashier', 'active', false), ('kopi', 'kitchen@kopi.sg', 'r-kitchen', 'active', false),
    ('kopi', 'all@kopi.sg', 'r-all', 'active', false), ('kopi', 'stock@kopi.sg', 'r-stock', 'active', false), ('kopi', 'left@kopi.sg', 'r-cashier', 'suspended', false),
    ('bake', 'owner@bake.sg', null, 'active', true), ('bake', 'cashier@kopi.sg', 'r-cashier', 'active', false);
`);

let passes = 0;
const passed = (name) => { passes += 1; console.log('PASS ' + name); };
const as = (email) => db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ email, sub: '00000000-0000-4000-8000-000000000001', role: 'authenticated' })]);
const val = async (sql, params) => Object.values((await db.query(sql, params)).rows[0] || {})[0];
const list = async (email) => { await as(email); return val("select public.chat_list('selling')"); };
const waiting = async (email) => { await as(email); return val('select public.chat_unread()'); };
const opens = async (email, id) => { await as(email); try { return (await val('select public.chat_thread($1)', [id]))?.conversation?.my_role || 'no answer'; } catch (error) { return error.message; } };
const says = async (email, args) => { await as(email); return val('select public.chat_send(p_conversation_id => $1, p_product_id => $2, p_body => $3)', [args.chat || null, args.product || null, args.body]); };
const alerted = async (id) => (await db.query("select user_email from public.notifications where type = 'chat_message' and tenant_id is not null and data ->> 'conversation_id' = $1 order by 1", [id])).rows.map((r) => r.user_email);
const orderPeople = async () => (await db.query("select e from app.chat_seller_emails('kopi') e order by 1")).rows.map((r) => r.e);
const ORDERS = ['all@kopi.sg', 'cashier@kopi.sg', 'kitchen@kopi.sg', 'owner@kopi.sg'];

// Before the switch: whoever sees orders had the chats.
assert.deepEqual(await orderPeople(), ORDERS);
await as('cashier@kopi.sg');
assert.equal(await val("select app.chat_is_seller('kopi')"), true, 'before: View orders was enough');

await db.exec(await migration('chat_with_buyers_switch'));

// 1. Off until the owner switches it on.
const { conversation_id: chat } = await says('buyer@x.sg', { product: 'p1', body: 'Do you deliver?' });
await db.query("update public.chat_messages set image_path = 'u/photo.jpg' where conversation_id = $1", [chat]);
const sees = async (email) => { await as(email); return [await val('select app.chat_can_read($1)', [chat]), await val("select app.chat_can_see_image('u/photo.jpg')")]; };
assert.deepEqual(await alerted(chat), ['all@kopi.sg', 'owner@kopi.sg'], 'the owner is alerted, not the staff');
for (const email of ['owner@kopi.sg', 'all@kopi.sg']) {
  assert.equal((await list(email)).length, 1, email);
  assert.equal((await waiting(email)).selling, 1, email);
  assert.equal(await opens(email, chat), 'seller', email);
  assert.deepEqual(await sees(email), [true, true], email);
}
for (const email of ['cashier@kopi.sg', 'kitchen@kopi.sg', 'stock@kopi.sg', 'left@kopi.sg', 'owner@bake.sg']) {
  assert.equal((await list(email)).length, 0, `${email}: an empty list`);
  assert.equal((await waiting(email)).selling, 0, `${email}: nothing waiting`);
  assert.match(await opens(email, chat), /isn't available/, `${email}: can't open it`);
  await assert.rejects(says(email, { chat, body: 'Hi' }), /isn't available/, `${email}: can't answer`);
  assert.deepEqual(await sees(email), [false, false], `${email}: no live updates, no photos`);
  await assert.rejects(db.query('select public.chat_archive($1)', [chat]), `${email}: can't archive`);
  await assert.rejects(db.query('select public.chat_delete($1)', [chat]), `${email}: can't delete`);
}
passed('off: staff who see orders have no chats (list, count, opening, answering, live updates, photos, archiving, alerts); the owner does');

// 2. Order alerts don't change.
assert.deepEqual(await orderPeople(), ORDERS, 'new orders still alert the cashier and the kitchen');
passed('alerts about orders still go to everyone who can see orders');

// 3. On for the cashier's role only.
await db.query(`update public.roles set permissions = permissions || '["chats.view"]' where id = 'r-cashier'`);
assert.equal((await list('cashier@kopi.sg')).length, 1);
assert.deepEqual((await waiting('cashier@kopi.sg')).by_tenant, { kopi: 1 });
assert.equal(await opens('cashier@kopi.sg', chat), 'seller');
assert.deepEqual(await sees('cashier@kopi.sg'), [true, true]);
assert.equal((await says('cashier@kopi.sg', { chat, body: 'Yes, within 3 km.' })).message.sender_role, 'seller');
await db.query("update public.chat_conversations set seller_unread = 0");
await db.query("delete from public.notifications");
await says('buyer@x.sg', { chat, body: 'Great!' });
assert.deepEqual(await alerted(chat), ['all@kopi.sg', 'cashier@kopi.sg', 'owner@kopi.sg'], 'alerted now');
assert.equal((await list('kitchen@kopi.sg')).length, 0, 'the kitchen still has none');
assert.equal((await list('left@kopi.sg')).length, 0, 'nor a suspended login with that role');
// The cashier also works at another shop, whose membership names this shop's role: it doesn't count there.
const { conversation_id: other } = await says('buyer@x.sg', { product: 'p2', body: 'Still have some?' });
assert.match(await opens('cashier@kopi.sg', other), /isn't available/, "another shop's chats");
assert.deepEqual(await alerted(other), ['owner@bake.sg']);
await db.query(`update public.roles set permissions = permissions - 'chats.view' where id = 'r-cashier'`);
assert.equal((await list('cashier@kopi.sg')).length, 0, 'and off again');
passed('on for a role: its staff read, answer and are alerted; other roles, suspended logins and other shops are not; off again takes it away');

// 4. The buyer: their own chats as before; the shop is online when someone who answers is.
assert.equal(await opens('buyer@x.sg', chat), 'buyer');
await db.query("insert into public.user_presence (email, last_seen_at, online) values ('cashier@kopi.sg', now(), true)");
const online = () => val("select (app.chat_presence('kopi', 'buyer@x.sg', 'buyer') ->> 'online')::boolean");
assert.equal(await online(), false, 'a cashier without chats is not someone to wait for');
await db.query(`update public.roles set permissions = permissions || '["chats.view"]' where id = 'r-cashier'`);
assert.equal(await online(), true);
passed('the buyer keeps their chats, and sees the shop online when someone who may answer is');

// 5. The new list of people is for the server's own functions.
for (const role of ['anon', 'authenticated']) assert.equal(await val("select has_function_privilege($1, 'app.chat_team_emails(text)', 'execute')", [role]), false, role);
passed('nobody can read who is on the list from the app');

console.log(`${passes} chat access checks passed`);
