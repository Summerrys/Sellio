// Each listing's own ways and delivery charge (Alvin, 1 Jan 2027): the migration on a local Postgres
// (PGlite, in WebAssembly), with stand-ins for Supabase's tables and helpers and the live order
// functions (item-delivery.stubs.sql), then verification/item-delivery.sql, which also runs as it is on the
// live database: it ends by raising its results, so nothing stays.
// Then the checkout's own rules (src/lib/shopSelling.js: which ways it offers, what it says delivery
// costs) against the database's, on hundreds of carts: what a buyer is shown is what they're charged.
// And what an item's page says about getting it (itemDeals: Explore's page and the store page's item
// screen): it's how one of it can be ordered and what its delivery costs, in the same words on both.
// Run: node verification/item-delivery.test.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const app = process.cwd();
const require = createRequire(path.join(process.argv[2] || app, 'package.json'));
const { PGlite } = require('@electric-sql/pglite');
const read = (file) => readFileSync(path.join(app, file), 'utf8');
const migration = process.env.MIGRATION
  || path.join('supabase/migrations', readdirSync(path.join(app, 'supabase/migrations')).find((f) => f.endsWith('_item_delivery.sql')));

const db = new PGlite();
await db.exec(read('verification/item-delivery.stubs.sql'));
await db.exec(readFileSync(path.resolve(app, migration), 'utf8'));
let results;
try {
  await db.exec('begin;');
  await db.exec(read('verification/item-delivery.sql'));
} catch (error) {
  const found = /TEST RESULTS (\{.*\})/s.exec(String(error.message));
  if (!found) throw error;
  results = JSON.parse(found[1]);
} finally {
  await db.exec('rollback;');
}
for (const failure of results.failures) console.log(`FAIL ${failure.name}\n     got: ${failure.got}`);
assert.equal(results.failed, 0, `${results.failed} of ${results.passed + results.failed} checks failed`);
assert.ok(results.passed >= 40, `only ${results.passed} checks ran`);
const { rows } = await db.query('select count(*)::int as n from public.orders');
assert.equal(rows[0].n, 0, 'nothing stays');
console.log(`PASS ${results.passed} checks: the item page, search, orders and their delivery charge follow each listing`);

// ── The checkout and the database agree ──
const folder = mkdtempSync(path.join(os.tmpdir(), 'item-delivery-'));
const bundled = path.join(folder, 'shopSelling.mjs');
await build({ entryPoints: [path.join(app, 'src/lib/shopSelling.js')], outfile: bundled, bundle: true, format: 'esm', platform: 'node', logLevel: 'error',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
const { availableMethods, itemDeals, itemDealText, itemSelling, itemWays, orderDelivery, orderWays, ownCharge, shopT } = await import(pathToFileURL(bundled));
rmSync(folder, { recursive: true, force: true });

// Numbers that come out the same every run.
let seed = 20270101;
const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const buyer = { sub: '00000000-0000-4000-8000-000000000001', email: 'zz-agree@example.com', role: 'authenticated' };
await db.exec('begin;');
await db.query("insert into auth.users (id, email) values ($1, $2)", [buyer.sub, buyer.email]);
await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(buyer)]);
await db.exec(`
  insert into public.tenants (id, name, slug, owner_email, seller_type, status, is_public, currency) values ('shop', 'zz Home Shop', 'zz-agree', 'zz-other@example.com', 'individual', 'active', true, 'SGD');
  insert into app.shop_selling (tenant_id, settings_saved, collection_address) values ('shop', true, 'zz 2 Test Road');
  insert into public.products (id, tenant_id, name, price, deal_methods, delivery_charge)
  select 'i' || row_number() over (), 'shop', 'zz item ' || row_number() over (), p.price, w.ways::text[], c.charge
    from (values (9.9), (33.35), (80)) p(price), (values (null), ('{collection}'), ('{delivery}'), ('{delivery,collection}')) w(ways), (values (null), (12.5), (50)) c(charge);
`);
const products = (await db.query('select id, name, price::float8 as price, deal_methods, delivery_charge::float8 as delivery_charge from public.products')).rows;
assert.equal(products.length, 36);
// The shop: both ways or one, delivery in its prices or S$5, free from S$80 or never.
const SHOPS = [];
for (const [collection, delivery] of [[true, true], [true, false], [false, true]]) {
  for (const [mode, fee, free] of [['included', 0, null], ['extra', 5, null], ['extra', 5, 80]]) SHOPS.push({ collection, delivery, mode, fee, free });
}
// An order as the store page sends it, undone again: { placed } or the database's { error }.
async function order(lines, way) {
  const items = JSON.stringify(lines.map((line) => ({ product_id: line.item.id, quantity: line.quantity, options: [], notes: null })));
  await db.exec('savepoint cart;');
  try {
    return { placed: (await db.query("select public.place_shop_order('shop', $1::jsonb, gen_random_uuid(), $2, 'zz Buyer Bea', '91234567', $3) as o",
      [items, way, way === 'delivery' ? 'zz 1 Test Road, #01-01' : null])).rows[0].o };
  } catch (error) {
    return { error };
  } finally {
    await db.exec('rollback to savepoint cart;');
  }
}
let orders = 0;
let refused = 0;
let pages = 0;
for (const shop of SHOPS) {
  await db.query(`update app.shop_selling set collection_enabled = $1, delivery_enabled = $2, delivery_fee_mode = $3, delivery_fee = $4, delivery_free_above = $5`,
    [shop.collection, shop.delivery, shop.mode, shop.fee, shop.free]);
  const selling = (await db.query("select public.get_shop_selling('shop') as s")).rows[0].s;
  const about = JSON.stringify(shop);
  // Each item's page offers what the checkout does.
  for (const item of products) {
    const page = (await db.query('select public.explore_item($1) as i', [item.id])).rows[0].i.selling;
    assert.deepEqual(['collection', 'delivery'].filter((way) => page[way].enabled), itemWays(item, selling), `${item.name}'s ways, ${about}`);
    if (page.delivery.enabled) assert.equal(Number(page.delivery.fee), ownCharge(item) ?? Number(selling.delivery.fee), `${item.name}'s charge, ${about}`);
    // The store page works out for itself what explore_item gives Explore's page.
    assert.deepEqual(itemSelling(item, selling), page, `${item.name}, ${about}`);
  }
  // What the page says about getting an item is what happens when one is ordered.
  for (const item of products) {
    const deals = itemDeals(item, itemSelling(item, selling));
    for (const way of ['collection', 'delivery']) {
      const deal = deals.find((d) => d.way === way);
      const one = `one ${item.name} by ${way} (S$${item.price}, ${item.deal_methods ?? 'as shop'}, ${item.delivery_charge ?? 'usual'}), ${about}`;
      const { placed, error } = await order([{ item, quantity: 1 }], way);
      if (!deal) { assert.ok(error, `the page doesn't offer it, the database took it: ${one}`); continue; }
      assert.ok(placed, `the page offers it, the database refused it (${error?.message}): ${one}`);
      assert.equal(deal.only, deals.length === 1, one);
      if (way === 'collection') { assert.equal(Number(placed.fulfilment.fee), 0, one); continue; }
      assert.equal(Number(placed.fulfilment.fee), deal.free ? 0 : deal.fee, `what the page says delivery costs: ${one}`);
      if (deal.freeFrom === null) continue;
      // "Free from S$80.00": so many of it come to that, and one fewer doesn't.
      const enough = Math.ceil(deal.freeFrom / item.price);
      assert.equal(Number((await order([{ item, quantity: enough }], way)).placed.fulfilment.fee), 0, `${enough} of ${one}`);
      if (enough > 1) assert.equal(Number((await order([{ item, quantity: enough - 1 }], way)).placed.fulfilment.fee), deal.fee, `${enough - 1} of ${one}`);
      assert.equal(deal.free, enough === 1, `it says free when one is enough: ${one}`);
    }
    pages += 1;
  }
  for (let n = 0; n < 60; n += 1) {
    // One to four lines; an item can be in two of them (another option of it).
    const lines = Array.from({ length: 1 + random(4) }, () => products[random(products.length)]).map((item) => {
      const quantity = 1 + random(3);
      return { item, name: item.name, quantity, amount: item.price * quantity };
    });
    if (random(4) === 0) lines.push({ ...lines[0], quantity: 1, amount: lines[0].item.price });
    const { ways, why } = orderWays(lines, selling);
    assert.ok(ways.every((way) => availableMethods(selling).includes(way)));
    assert.equal(ways.length === 0, why?.kind === 'off' || why?.kind === 'split', `why it can't be ordered, ${about}`);
    for (const way of ['collection', 'delivery']) {
      const { placed, error } = await order(lines, way);
      const cart = `${way} of ${lines.map((l) => `${l.quantity} × ${l.item.name} (${l.item.deal_methods ?? 'as shop'}, ${l.item.delivery_charge ?? 'usual'})`).join(' + ')}, ${about}`;
      if (!ways.includes(way)) {
        assert.ok(error, `the checkout doesn't offer it, the database took it: ${cart}`);
        assert.ok(['method_unavailable', 'item_method_unavailable'].includes(error.hint), `${error.message} (${error.hint}): ${cart}`);
        refused += 1;
      } else {
        assert.ok(placed, `the checkout offers it, the database refused it (${error?.message}): ${cart}`);
        const shown = way === 'delivery' ? orderDelivery(lines, selling).fee : 0;
        assert.equal(Number(placed.fulfilment.fee), shown, `the delivery charge of ${cart}`);
        const goods = Math.round(lines.reduce((sum, l) => sum + l.amount, 0) * 100) / 100;
        assert.equal(Number(placed.total_amount), Math.round((goods + shown) * 100) / 100, `the total of ${cart}`);
        orders += 1;
      }
    }
  }
}
await db.exec('rollback;');
assert.ok(orders > 200 && refused > 200, `${orders} orders and ${refused} refusals is too few to tell`);
console.log(`PASS the checkout shows what the database does: ${orders} orders at the charge it showed, ${refused} it doesn't offer, all refused`);
console.log(`PASS an item's page says how it can be ordered and what its delivery costs: ${pages} pages, each way of each ordered`);

// ── The same words on the store page and on Explore, in every language ──
{
  const PHRASES = {
    dealCollection: 'Collection', dealCollectionOnly: 'Collection only', dealArrange: 'Arrange with the seller', delivery: 'Delivery', dealDeliveryOnly: 'Delivery only',
    dealIncluded: 'Delivery included', dealFee: '{fee} delivery fee', dealFeeFreeFrom: '{fee} delivery fee · free from {amount}', dealFree: 'Free for orders from {amount}',
  };
  for (const lang of ['en', 'zh', 'ms', 'id']) {
    const explore = lang === 'en' ? null : JSON.parse(read(`src/locales/${lang}/explore.json`));
    for (const [key, phrase] of Object.entries(PHRASES)) assert.equal(shopT(lang, key), explore ? explore[phrase] : phrase, `${lang} ${key}`);
  }
  const says = (deal, lang, currency) => Object.values(itemDealText(deal, lang, currency)).join(' | ');
  const charged = { way: 'delivery', only: false, fee: 5, freeFrom: 80, free: false };
  assert.equal(says(charged, 'en', 'SGD'), 'Delivery | S$5.00 delivery fee · free from S$80.00');
  assert.equal(says({ ...charged, free: true }, 'en', 'MYR'), 'Delivery | Free for orders from RM80.00');
  assert.equal(says({ ...charged, only: true, fee: 15000, freeFrom: null }, 'id', 'IDR'), 'Hanya pengiriman | Ongkir Rp15.000');
  assert.equal(says({ ...charged, fee: 0, freeFrom: null }, 'en', 'SGD'), 'Delivery | Delivery included');
  assert.equal(says({ way: 'collection', only: true, area: 'Woodlands' }, 'en', 'SGD'), 'Collection only | Woodlands', 'the area the seller wrote');
  assert.deepEqual([itemDeals({ price: 5 }, null), itemSelling({ price: 5 }, null)], [[], null], 'a business has none');
  console.log('PASS the store page and Explore say it in the same words, in English, 中文, Malay and Indonesian');
}
