// Pausing a shop, and the AI's check on items: supabase/migrations/<…>_shop_checks.sql in a real Postgres (shops-db.mjs).
// Run from the app root: node verification/shop-checks.test.mjs /tmp/pg-verification
import assert from 'node:assert/strict';
import { migration, shopsDb } from './shops-db.mjs';
const db = await shopsDb();
let passes = 0; const passed = (name) => { passes += 1; console.log(`PASS ${name}`); };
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
