// Reporting an item and blocking a seller: supabase/migrations/<…>_report_and_block.sql in a real Postgres (shops-db.mjs),
// after _shop_checks.sql, with the live functions that show shops, items and chats (report-and-block.stubs.sql).
// Run from the app root: node verification/report-and-block.test.mjs /tmp/pg-verification [the migration, if not yet in supabase/migrations]
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { migration, shopsDb } from './shops-db.mjs';

const db = await shopsDb();
let passes = 0; const passed = (name) => { passes += 1; console.log(`PASS ${name}`); };
const defs = async () => new Map((await db.query("select n.nspname || '.' || p.proname as f, pg_get_functiondef(p.oid) as d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app','public')")).rows.map((r) => [r.f, r.d]));
await db.exec(await readFile('verification/report-and-block.stubs.sql', 'utf8'));
await db.exec(await migration('_shop_checks.sql'));
await db.exec(`
  insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000000a', 'ann@example.com'), ('00000000-0000-4000-8000-00000000000b', 'ben@example.com'), ('00000000-0000-4000-8000-00000000000c', 'cloud@example.com'), ('00000000-0000-4000-8000-00000000000d', 'admin@sellio.example'), ('00000000-0000-4000-8000-00000000000e', 'eve@example.com');
  insert into public.app_users (email, full_name) values ('Ann@example.com', 'Ann Tan');
  insert into public.products (id, tenant_id, name, price, image_url, images, created_date) values ('c1', 'cloud', 'Gucci bag', 90, 'https://img.example/c1.jpg', '["https://img.example/c1.jpg", {"url": "https://img.example/c1b.jpg"}]', '2026-12-02');
`);
const before = await defs();
await db.exec(process.argv[3] ? await readFile(process.argv[3], 'utf8') : await migration('_report_and_block.sql'));
const after = await defs(), changed = [...before].filter(([f, d]) => after.get(f) !== d).map(([f]) => f).sort();
assert.deepEqual(changed, ['app.admin_flag_rows', 'app.chat_presence', 'app.explore_listed', 'app.item_held', 'public.admin_shops_to_check', 'public.chat_list', 'public.chat_send', 'public.chat_thread', 'public.chat_unread', 'public.explore_feed', 'public.explore_item', 'public.explore_merchants', 'public.explore_near', 'public.explore_places', 'public.explore_search', 'public.explore_shops', 'public.explore_similar', 'public.my_liked_listings']);
for (const f of ['public.explore_feed', 'public.explore_search', 'public.explore_places', 'public.chat_list']) assert.equal(after.get(f).length - before.get(f).length < 90, true, f);
passed('it goes in whole; the functions that show shops, items and chats each change in one place, and no others do');

const ID = { 'ann@example.com': 'a', 'ben@example.com': 'b', 'cloud@example.com': 'c', 'admin@sellio.example': 'd', 'eve@example.com': 'e' };
async function as(email, sql, args = []) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(email ? { email, sub: `00000000-0000-4000-8000-00000000000${ID[email]}`, role: 'authenticated' } : { role: 'anon' })]);
    await tx.exec(`set local role ${email ? 'authenticated' : 'anon'}`);
    return (await tx.query(sql, args)).rows;
  });
}
const one = async (email, sql, args) => Object.values((await as(email, sql, args))[0])[0];
const no = (hint) => (e) => { assert.equal(e.hint, hint, `${e.message} (${e.hint})`); return true; };
const ANN = 'ann@example.com', BEN = 'ben@example.com', CLOUD = 'cloud@example.com', ADMIN = 'admin@sellio.example', EVE = 'eve@example.com';
const LISTS = {
  feed: 'select shop_id as s from public.explore_feed()', kinds: "select unnest(public.explore_kinds(null)) as s", merchants: 'select shop_id as s from public.explore_merchants()', near: 'select shop_id as s from public.explore_near(1.4325, 103.7825)', map: 'select id as s from public.explore_places()',
  search: 'select shop_id as s from public.explore_search()', shops: 'select shop_id as s from public.explore_shops()', similar: "select shop_id as s from public.explore_similar('k0')",
};
const sees = async (email) => Object.fromEntries(await Promise.all(Object.entries(LISTS).filter(([k]) => k !== 'kinds').map(async ([k, sql]) => [k, [...new Set((await as(email, sql)).map((r) => r.s))].sort().join()])));

/* blocking */
const all = await sees(ANN); assert.equal(all.feed, 'bake,cloud,kopi'); assert.equal(all.map, 'bake,cloud,kopi'); assert.equal(all.similar, 'bake,cloud');
await as(ANN, "insert into public.listing_likes values ('c0', auth.uid())").catch(() => {}); await db.exec("insert into public.listing_likes values ('c0', '00000000-0000-4000-8000-00000000000a'), ('b0', '00000000-0000-4000-8000-00000000000a')");
const chat = (await one(ANN, "select public.chat_send(p_product_id := 'c0', p_body := 'Hi, still there?')")).conversation_id; const chatB = (await one(ANN, "select public.chat_send(p_product_id := 'b0', p_body := 'Hello')")).conversation_id;
assert.equal(await one(ANN, "select public.block_seller('cloud')"), true); assert.equal(await one(ANN, "select public.block_seller('cloud')"), true);
const now = await sees(ANN); for (const [k, v] of Object.entries(now)) { assert.ok(!v.split(',').includes('cloud'), `${k}: ${v}`); assert.equal(v, all[k].split(',').filter((x) => x !== 'cloud').join(), k); }
assert.deepEqual(await sees(BEN), all); assert.deepEqual(await sees(null), all); assert.deepEqual(await sees(CLOUD), all); passed('a blocked seller is gone from Explore, its search, similar items, near you and the map, for that person alone');

assert.deepEqual((await as(ANN, 'select product_id from public.my_liked_listings()')).map((r) => r.product_id), ['b0']); let item = await one(ANN, "select public.explore_item('c0')"); assert.equal(item.viewer.blocked, true); assert.equal((await one(ANN, "select public.explore_item('b0')")).viewer.blocked, false); assert.equal((await one(BEN, "select public.explore_item('c0')")).viewer.blocked, false); assert.equal((await one(null, "select public.explore_item('c0')")).viewer, null);
const mine = await one(ANN, 'select public.my_blocked_sellers()'); assert.deepEqual(mine.map((b) => [b.tenant_id, b.name, b.type]), [['cloud', 'Cloud Corner', 'individual']]); assert.deepEqual(await one(BEN, 'select public.my_blocked_sellers()'), []); passed('and from their likes; opened by its link, the item says that its seller is blocked');

assert.deepEqual((await one(ANN, "select public.chat_list('buying')")).map((c) => c.id), [chatB]); assert.equal((await one(ANN, `select public.chat_thread('${chat}')`)).conversation.blocked, true); assert.equal((await one(ANN, `select public.chat_thread('${chatB}')`)).conversation.blocked, false);
await assert.rejects(as(ANN, `select public.chat_send(p_conversation_id := '${chat}', p_body := 'Hi')`), no('blocked_seller')); await assert.rejects(as(ANN, "select public.chat_send(p_product_id := 'c1', p_body := 'Hi')"), no('blocked_seller'));
const told = async () => (await db.query(`select count(*)::int as n from public.notifications where user_email = '${ANN}'`)).rows[0].n; await db.exec("insert into public.user_presence values ('ann@example.com', true, now())");
assert.equal(await told(), 0); await as(CLOUD, `select public.chat_send(p_conversation_id := '${chat}', p_body := 'Why did you go quiet?')`); assert.equal(await told(), 0); assert.equal((await one(ANN, 'select public.chat_unread()')).buying, 0);
const theirs = (await one(CLOUD, `select public.chat_thread('${chat}')`)).conversation; assert.equal(theirs.blocked, false); assert.equal(theirs.online, false); assert.equal(theirs.last_seen_at, null); assert.equal((await one(CLOUD, "select public.chat_list('selling')")).length, 1); passed('their chat is put away, neither side’s messages get through as news, and the seller isn’t told');

assert.equal(await one(ANN, "select public.unblock_seller('cloud')"), true); assert.deepEqual(await sees(ANN), all); assert.equal((await one(ANN, "select public.chat_list('buying')")).length, 2); assert.equal((await one(ANN, 'select public.chat_unread()')).buying, 1); assert.equal((await one(CLOUD, `select public.chat_thread('${chat}')`)).conversation.online, true); assert.deepEqual(await one(ANN, 'select public.my_blocked_sellers()'), []);
await as(CLOUD, `select public.chat_send(p_conversation_id := '${chatB}', p_body := 'x')`).then(() => assert.fail('another shop’s chat'), no('not_found')); await as(ANN, "select public.block_seller('cloud')"); assert.equal((await one(ANN, 'select public.my_blocked_sellers()')).length, 1); await as(ANN, "select public.unblock_seller('cloud')"); passed('unblocked, everything is back, with what was written meanwhile; and it can be done again');

for (const [who, sql, hint] of [[CLOUD, "select public.block_seller('cloud')", 'own_shop'], [ANN, "select public.block_seller('gone')", 'not_found']]) await assert.rejects(as(who, sql), no(hint));
for (const sql of ["select public.block_seller('cloud')", 'select public.my_blocked_sellers()', "select public.report_item('c0', 'fake')", "select public.unblock_seller('cloud')"]) await assert.rejects(as(null, sql), /permission denied/);
for (const t of ['seller_blocks', 'item_reports']) await assert.rejects(as(ANN, `select * from app.${t}`), /permission denied/); passed('not one’s own shop, not without an account, and never through the tables');

/* reporting */
const list = async () => one(ADMIN, 'select public.admin_shops_to_check()'), alerts = async () => (await db.query("select title, message, link from public.notifications where type = 'item_reported' and user_email = 'admin@sellio.example' order by created_date")).rows;
assert.deepEqual(await one(ANN, "select public.report_item('c1', 'fake', '  It says 1:1.\n Same photo as on another site ')"), { ok: true });
let shop = (await list()).to_check[0], flag = shop.items[0]; assert.deepEqual([shop.tenant_id, flag.level, flag.name, flag.price, flag.hidden, flag.photo, flag.photos.length], ['cloud', 'reported', 'Gucci bag', 90, false, 'https://img.example/c1.jpg', 2]);
assert.deepEqual(flag.reports.map((r) => [r.reason, r.details, r.by, r.email]), [['fake', 'It says 1:1. Same photo as on another site', 'Ann Tan', ANN]]); assert.deepEqual(await alerts(), [{ title: "An item was reported: it's a fake", message: '“Gucci bag” at Cloud Corner. Still on sale.', link: '/admin/shops' }]);
assert.equal((await db.query("select count(*)::int as n from public.notifications where user_email = 'cloud@example.com' and type like 'item%'")).rows[0].n, 0); assert.ok((await sees(BEN)).feed.includes('cloud')); passed('a report reaches the admins with the item as it was; it stays on sale and the seller isn’t told');

await one(ANN, "select public.report_item('c1', 'scam')"); flag = (await list()).to_check[0].items[0]; assert.deepEqual(flag.reports.map((r) => [r.reason, r.details]), [['scam', 'It says 1:1. Same photo as on another site']]); assert.equal((await alerts()).length, 1);
await one(BEN, "select public.report_item('c1', 'fake')"); assert.equal((await alerts()).length, 1); await one(EVE, "select public.report_item('c1', 'other', 'Stolen photo')"); assert.equal((await alerts()).at(-1).title, '3 people reported this item'); assert.equal((await list()).to_check[0].items[0].reports.length, 3); passed('one report a person, which they can change; the admins hear again at the third');

for (const [who, sql, hint] of [[ANN, "select public.report_item('c1', 'nonsense')", 'no_reason'], [ANN, "select public.report_item('c1', 'other', '  ')", 'no_details'], [ANN, "select public.report_item('zz', 'fake')", 'not_found'], [CLOUD, "select public.report_item('c1', 'fake')", 'own_listing']]) await assert.rejects(as(who, sql), no(hint)); passed('it wants a reason, and words for “something else”; nobody reports their own item');

const secret = (await db.query("select secret from vault.secrets")).rows[0].secret; await db.exec("insert into app.item_checks (product_id, tenant_id, seen) select id, tenant_id, app.item_seen(p) from public.products p where id = 'c1' on conflict (product_id) do update set state = 'waiting'");
await db.query("select public.item_check_save($1, 'c1', (select app.item_seen(p) from public.products p where id = 'c1'), 'banned', 'fake', 'The listing says 1:1.', false, '{\"name\":\"Gucci bag\"}'::jsonb)", [secret]); flag = (await list()).to_check[0].items; assert.deepEqual([flag.length, flag[0].level, flag[0].kind, flag[0].reports.length], [1, 'banned', 'fake', 3]); passed('what the AI finds later joins the same line, and what people said stays');

await db.exec("update public.products set description = 'New words' where id = 'c1'"); assert.equal(await one(ADMIN, `select public.admin_hide_items(array['${flag[0].id}']::uuid[])`), 1); assert.equal((await db.query("select is_active from public.products where id = 'c1'")).rows[0].is_active, false); assert.deepEqual((await list()).to_check, []);
assert.match((await db.query("select title || ': ' || message as m from public.notifications where user_email = 'cloud@example.com' and type = 'item_off'")).rows[0].m, /^Sellio took an item off sale: “Gucci bag” can't be sold on Sellio as it's listed now\. The rest of your shop is open/);
await assert.rejects(db.exec("update public.products set is_active = true where id = 'c1'"), (e) => /Sellio took this item off sale/.test(e.message) && e.hint === 'item_held'); await db.exec("update public.products set is_active = true, name = 'Unbranded bag' where id = 'c1'"); assert.equal((await one(null, 'select count(*)::int from public.explore_feed()')), 4); passed('an admin takes the one item off sale, even changed since; as it was it can’t come back, changed it can');

await one(ANN, "select public.report_item('b0', 'misleading')"); flag = (await list()).to_check.find((s) => s.tenant_id === 'bake').items[0]; await one(ADMIN, `select public.admin_items_fine(array['${flag.id}']::uuid[])`); const n = (await alerts()).length; assert.deepEqual(await one(ANN, "select public.report_item('b0', 'misleading')"), { ok: true }); assert.equal((await list()).to_check.length, 0); assert.equal((await alerts()).length, n); await one(BEN, "select public.report_item('b0', 'fake')"); assert.equal((await list()).to_check.length, 1); passed('found fine, the same person can’t put it back on the list as it is; somebody else can');
flag = (await list()).to_check[0].items[0]; assert.deepEqual((await list()).off_sale, []); await one(ADMIN, `select public.admin_hide_items(array['${flag.id}']::uuid[])`); let off = (await list()).off_sale; assert.deepEqual(off.map((o) => [o.id, o.tenant_id, o.shop, o.currency]), [[flag.id, 'bake', 'Sunny Bakes', 'MYR']]); assert.ok(!(await sees(BEN)).feed.includes('bake'));
assert.equal(await one(ADMIN, `select public.admin_item_back('${flag.id}')`), true); assert.equal((await db.query("select is_active from public.products where id = 'b0'")).rows[0].is_active, true); assert.deepEqual((await list()).off_sale, []); assert.equal(await one(ADMIN, `select public.admin_item_back('${flag.id}')`), false); assert.ok((await sees(BEN)).feed.includes('bake')); await db.exec("update public.products set is_active = false where id = 'b0'"); await db.exec("update public.products set is_active = true where id = 'b0'");
assert.match((await db.query("select message as m from public.notifications where user_email = 'bake@example.com' and type = 'item_back' order by created_date desc limit 1")).rows[0].m, /We've looked at “.+” again, and it's fine\./); await assert.rejects(as(ANN, `select public.admin_item_back('${flag.id}')`), no('not_admin')); passed('what an admin took off sale is listed, and can be put back when it was a mistake'); await one(EVE, "select public.report_item('b0', 'fake')");
await db.exec("insert into app.item_flags (tenant_id, product_id, level, kind, reason, seen, item) values ('kopi', 'x1', 'licence', 'alcohol', 'Wine.', 'x', '{}'), ('cloud', 'x2', 'banned', 'vape', 'Vape.', 'x', '{}')"); assert.deepEqual((await list()).to_check.map((s) => s.items[0].level), ['banned', 'reported', 'licence']); passed('what can’t be sold comes first, then what was reported, then licences');
await db.exec("insert into app.item_reports (flag_id, user_id, reason) select g.id, '00000000-0000-4000-8000-00000000000e', 'fake' from (select f.id from app.item_flags f limit 1) g on conflict do nothing"); for (let i = 0; i < 20; i += 1) await db.exec(`insert into app.item_flags (id, tenant_id, product_id, level, kind, reason, seen, item) values ('10000000-0000-4000-8000-0000000000${10 + i}', 'kopi', 'y${i}', 'reported', 'other', 'x', 'x', '{}'); insert into app.item_reports (flag_id, user_id, reason) values ('10000000-0000-4000-8000-0000000000${10 + i}', '00000000-0000-4000-8000-00000000000e', 'fake')`); await assert.rejects(as(EVE, "select public.report_item('k0', 'fake')"), no('rate_limited')); passed('twenty reports a day at most');
await assert.rejects(as(ANN, "select public.admin_hide_items('{}'::uuid[])"), no('not_admin')); await db.exec("delete from auth.users where email = 'ann@example.com'"); assert.equal((await db.query('select count(*)::int as n from app.seller_blocks')).rows[0].n, 0); assert.ok((await db.query('select count(*)::int as n from app.item_reports where user_id is null')).rows[0].n > 0); passed('admins only; an account that is deleted takes its blocks along, and its reports stay without a name');
console.log(`${passes} passed`);
