// Rich item descriptions in the database (supabase/migrations/20261129100000_rich_item_descriptions.sql),
// in PGlite on stand-in tables shaped like the real ones: the checks on save, the plain words kept
// in products.description (the same as src/lib/richDescription.js gives), food details,
// explore_item and explore_similar.
// Run: node verification/rich-description.test.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { descriptionText, descriptionTexts, isPlainDoc, fromPlainText, cleanFoodInfo, photoUrlAllowed } from '../src/lib/richDescription.js';

const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { PGlite } = require('@electric-sql/pglite');
const db = new PGlite();

await db.exec(`
  create schema app; create schema auth;
  create role anon; create role authenticated; create role service_role;
  create table public.tenants (id text primary key, name text not null, slug text, is_public boolean default true,
    seller_type text default 'merchant', industry text, currency text default 'SGD', country text default 'SG',
    logo_url text, created_date timestamptz default now(), open boolean default true);
  create table public.categories (id text primary key, tenant_id text, name text, is_active boolean default true);
  create table public.products (id text primary key, tenant_id text not null, name text, description text,
    price numeric default 10, compare_at_price numeric, image_url text default 'https://x/p.jpg', images jsonb,
    image_credits jsonb, created_date timestamptz default now(), variants jsonb, track_inventory boolean,
    stock_quantity integer, is_active boolean default true, category_id text);
  create table public.listing_likes (product_id text, user_id uuid);
  create table public.chat_conversations (id text, product_id text, buyer_email text);
  create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
  create function app.jwt_email() returns text language sql stable as $$ select nullif(current_setting('test.email', true), '') $$;
  create function app.is_member(p text) returns boolean language sql stable as $$ select p = nullif(current_setting('test.member', true), '') $$;
  create function app.can_sell(p text) returns boolean language sql stable as $$ select coalesce((select open from public.tenants where id = p), false) $$;
  create function public.get_shop_selling(p text) returns jsonb language sql stable as $$ select '{}'::jsonb $$;
`);
const here = path.dirname(new URL(import.meta.url).pathname);
await db.exec(await readFile(path.join(here, '../supabase/migrations/20261129100000_rich_item_descriptions.sql'), 'utf8'));
await db.exec(`create table public.storefront_configs (tenant_id text, featured_section_title text);`);
await db.exec(await readFile(path.join(here, '../supabase/migrations/20261129120000_translate_rich_descriptions.sql'), 'utf8'));

const PREFIX = 'https://gzktuteedbtnaxfdylyu.supabase.co/storage/v1/object/public/product-images/';
const SUPABASE = 'https://gzktuteedbtnaxfdylyu.supabase.co';
const photo = (tenant, name = 'a.jpg', extra = {}) => ({ type: 'photo', url: `${PREFIX}${tenant}/descriptions/${name}`, width: 80, ratio: 1.5, ...extra });
const para = (...runs) => ({ type: 'paragraph', text: runs.map((r) => (typeof r === 'string' ? { text: r } : r)) });
const doc = (...blocks) => ({ version: 1, blocks });

const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const row = (id) => one('select description, description_doc, food_info from public.products where id = $1', [id]);
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log('ok -', name); };
const rejects = async (sql, args, pattern) => {
  await assert.rejects(db.query(sql, args), (err) => {
    assert.match(err.message, pattern);
    assert.equal(err.code, '22023');
    return true;
  });
};

await db.query(`insert into public.tenants (id, name, slug, seller_type, industry) values
  ('t1', 'Lumiy', 'lumiy', 'individual', null), ('t2', 'Cafe Ana', 'cafe-ana', 'merchant', 'f&b'),
  ('t3', 'Bakes', 'bakes', 'individual', null), ('t4', 'Hidden', 'hidden', 'individual', null),
  ('t5', 'Kopi', 'kopi', 'merchant', 'f&b')`);
await db.query(`update public.tenants set is_public = false where id = 't4'`);

// The same words in both places (the app shows them while saving; the database keeps them).
const samples = [
  doc(),
  doc(para()),
  doc(para('   ')),
  doc({ type: 'heading', align: 'center', text: [{ text: 'Hand-made ' }, { text: 'tote', bold: true }] },
    para('Canvas, ', { text: 'lined', italic: true }, ', with a zip.'),
    para(),
    { type: 'bullets', items: [[{ text: '40 × 35 cm' }], [{ text: 'Washable', underline: true }]] },
    { type: 'numbers', items: [[{ text: 'Order' }], [{ text: 'Collect  ' }]] },
    photo('t1', 'a.jpg', { labels: [{ x: 10, y: 20, text: '  Zip  ' }, { x: 50, y: 50, text: 'Strap' }] }),
    para('Line one\nLine two\n')),
  doc(photo('t1')),
  doc(para('\n\n  Starts later'), para('ends early  \n')),
  doc({ type: 'paragraph', text: [{ text: 'a' }, { text: '' }, { text: 'b', bold: false }] }),
];

await check('the plain words and the pieces to translate are the same in the app and the database', async () => {
  for (const sample of samples) {
    const { text } = await one('select app.description_doc_text($1::jsonb) as text', [JSON.stringify(sample)]);
    assert.equal(descriptionText(sample), text, JSON.stringify(sample));
    const { rows } = await db.query('select app.description_doc_texts($1::jsonb) as t', [JSON.stringify(sample)]);
    assert.deepEqual(descriptionTexts(sample), rows.map((r) => r.t), JSON.stringify(sample));
  }
  assert.equal(descriptionText(samples[3]), 'Hand-made tote\nCanvas, lined, with a zip.\n\n• 40 × 35 cm\n• Washable\n1. Order\n2. Collect  \nLine one\nLine two');
  assert.deepEqual(descriptionTexts(samples[3]), ['Hand-made tote', 'Canvas, lined, with a zip.', '40 × 35 cm', 'Washable', 'Order', 'Collect', 'Zip', 'Strap', 'Line one\nLine two']);
});

await check('saving a rich description writes its plain words to description', async () => {
  const d = doc({ type: 'heading', text: [{ text: 'Tote' }] }, para('Canvas'), photo('t1'));
  await db.query(`insert into public.products (id, tenant_id, name, description, description_doc) values ('p1', 't1', 'Canvas tote', 'ignored', $1)`, [d]);
  assert.deepEqual(await row('p1'), { description: 'Tote\nCanvas', description_doc: d, food_info: null });
  const d2 = doc(para('Canvas, ', { text: 'lined', bold: true }));
  await db.query(`update public.products set description = 'also ignored', description_doc = $1 where id = 'p1'`, [d2]);
  assert.deepEqual(await row('p1'), { description: 'Canvas, lined', description_doc: d2, food_info: null });
});

await check('other edits leave both alone; the same words alone keep the rich description', async () => {
  const before = await row('p1');
  await db.query(`update public.products set price = 12, name = 'Tote bag' where id = 'p1'`);
  assert.deepEqual(await row('p1'), before);
  await db.query(`update public.products set description = 'Canvas, lined' where id = 'p1'`);
  assert.deepEqual(await row('p1'), before);
  await db.query(`update public.products set description = description, description_doc = description_doc where id = 'p1'`);
  assert.deepEqual(await row('p1'), before);
});

await check('new words without the rich description (an older app, an import) replace it', async () => {
  await db.query(`update public.products set description = 'Plain words now' where id = 'p1'`);
  assert.deepEqual(await row('p1'), { description: 'Plain words now', description_doc: null, food_info: null });
});

await check('an empty rich description saves as none; photos alone stay, with no words', async () => {
  await db.query(`update public.products set description_doc = $1 where id = 'p1'`, [doc(para(), para('  '))]);
  assert.deepEqual(await row('p1'), { description: null, description_doc: null, food_info: null });
  const d = doc(photo('t1', 'b.webp', { labels: [{ x: 0, y: 100, text: 'Corner' }] }));
  await db.query(`update public.products set description_doc = $1 where id = 'p1'`, [d]);
  assert.deepEqual(await row('p1'), { description: null, description_doc: d, food_info: null });
  // Photo-only, then words typed in an older app: the words win.
  await db.query(`update public.products set description = 'Typed' where id = 'p1'`);
  assert.deepEqual(await row('p1'), { description: 'Typed', description_doc: null, food_info: null });
});

await check('ten photos are fine; an eleventh, or a photo from anywhere but the shop\'s own folder, is refused', async () => {
  const ten = doc(...Array.from({ length: 10 }, (_, i) => photo('t1', `${i}.jpg`)));
  await db.query(`update public.products set description_doc = $1 where id = 'p1'`, [ten]);
  assert.equal((await row('p1')).description_doc.blocks.length, 10);
  const upd = `update public.products set description_doc = $1 where id = 'p1'`;
  await rejects(upd, [doc(...Array.from({ length: 11 }, (_, i) => photo('t1', `${i}.jpg`)))], /Description: too_many_photos/);
  await rejects(upd, [doc(photo('t2'))], /photo_url/);
  await rejects(upd, [doc({ ...photo('t1'), url: 'https://evil.example/x.jpg' })], /photo_url/);
  await rejects(upd, [doc({ ...photo('t1'), url: `${PREFIX}t1/../t2/x.jpg` })], /photo_url/);
  await rejects(upd, [doc({ ...photo('t1'), url: `${PREFIX}t1/x.jpg"onerror="x` })], /photo_url/);
  await rejects(upd, [doc({ ...photo('t1'), url: `${PREFIX}t10/x.jpg` })], /photo_url/);
  assert.equal(photoUrlAllowed(`${PREFIX}t1/descriptions/a.jpg`, SUPABASE, 't1'), true);
  assert.equal(photoUrlAllowed(`${PREFIX}t10/x.jpg`, SUPABASE, 't1'), false);
  assert.equal(photoUrlAllowed(`${PREFIX}t1/x.jpg"onerror="x`, SUPABASE, 't1'), false);
});

await check('every other broken description is refused with what\'s wrong', async () => {
  const upd = `update public.products set description_doc = $1 where id = 'p1'`;
  const cases = [
    [{ version: 2, blocks: [] }, /version/],
    [{ version: 1, blocks: [], extra: 1 }, /unknown_key:extra/],
    [doc({ type: 'quote', text: [] }), /block_type/],
    [doc({ type: 'paragraph', align: 'right', text: [] }), /align/],
    [doc({ type: 'paragraph', text: [{ text: 'x', bold: 'yes' }] }), /mark/],
    [doc({ type: 'paragraph', text: [{ text: 'x', link: 'https://x' }] }), /unknown_key:link/],
    [doc({ type: 'paragraph', text: 'plain' }), /Description: text/],
    [doc({ type: 'bullets', items: [] }), /items/],
    [doc({ type: 'photo', url: `${PREFIX}t1/a.jpg`, width: 10, ratio: 1 }), /photo_width/],
    [doc({ type: 'photo', url: `${PREFIX}t1/a.jpg`, width: 50, ratio: 0 }), /photo_ratio/],
    [doc(photo('t1', 'a.jpg', { labels: Array.from({ length: 7 }, () => ({ x: 1, y: 1, text: 'x' })) })), /labels/],
    [doc(photo('t1', 'a.jpg', { labels: [{ x: 1, y: 1, text: '  ' }] })), /label_text/],
    [doc(photo('t1', 'a.jpg', { labels: [{ x: 120, y: 1, text: 'x' }] })), /label_place/],
    [doc(photo('t1', 'a.jpg', { caption: 'no' })), /unknown_key:caption/],
    [doc(para('x'.repeat(20001))), /too_long/],
  ];
  for (const [bad, pattern] of cases) await rejects(upd, [bad], pattern);
  await rejects(`insert into public.products (id, tenant_id, description_doc) values ('px', 't1', $1)`, [doc({ type: 'h1', text: [] })], /block_type/);
});

await check('food details: kept when filled in, none when empty, refused when wrong', async () => {
  const info = { allergens: ['egg', 'peanuts'], spice: 2, suits: ['halal_certified'], portion: 'Serves 2', keeps: '3 days chilled', ingredients: 'Flour, egg' };
  await db.query(`insert into public.products (id, tenant_id, name, food_info) values ('f1', 't2', 'Laksa', $1)`, [info]);
  assert.deepEqual((await row('f1')).food_info, info);
  await db.query(`update public.products set food_info = $1 where id = 'f1'`, [{ allergens: [], suits: [], portion: ' ' }]);
  assert.equal((await row('f1')).food_info, null);
  const upd = `update public.products set food_info = $1 where id = 'f1'`;
  await rejects(upd, [{ allergens: ['pork'] }], /Food details: allergens/);
  await rejects(upd, [{ spice: 4 }], /spice/);
  await rejects(upd, [{ spice: '2' }], /spice/);
  await rejects(upd, [{ suits: ['halal'] }], /suits/);
  await rejects(upd, [{ calories: 300 }], /unknown_key:calories/);
  await rejects(upd, [{ ingredients: 'x'.repeat(1001) }], /ingredients/);
  assert.deepEqual(cleanFoodInfo({ allergens: ['peanuts', 'pork', 'egg'], spice: 0, suits: ['vegan'], portion: '  ', keeps: 'A week' }),
    { allergens: ['egg', 'peanuts'], spice: 0, suits: ['vegan'], keeps: 'A week' });
  assert.equal(cleanFoodInfo({ allergens: [], portion: '' }), null);
});

await check('the app keeps plain paragraphs as plain words', async () => {
  assert.equal(isPlainDoc(fromPlainText('One\n\nTwo')), true);
  assert.deepEqual(fromPlainText('\nOne\n\nTwo\n\n'), doc(para('One'), { type: 'paragraph', text: [] }, para('Two')));
  assert.equal(descriptionText(fromPlainText('One\n\nTwo')), 'One\n\nTwo');
  assert.equal(isPlainDoc(doc(para({ text: 'x', bold: true }))), false);
  assert.equal(isPlainDoc(doc({ type: 'paragraph', align: 'center', text: [] })), false);
  assert.equal(isPlainDoc(doc(photo('t1'))), false);
});

await check('explore_item gives the listing page the rich description and food details', async () => {
  const d = doc(para('Soft ', { text: 'and warm', bold: true }), photo('t3', 'c.jpg'));
  await db.query(`insert into public.products (id, tenant_id, name, description_doc, food_info) values ('b1', 't3', 'Pandan chiffon cake', $1, $2)`,
    [d, { allergens: ['egg'], spice: 0 }]);
  const { item } = await one(`select public.explore_item('b1') as item`);
  assert.deepEqual(item.product.description_doc, d);
  assert.deepEqual(item.product.food_info, { allergens: ['egg'], spice: 0 });
  assert.equal(item.product.description, 'Soft and warm');
});

await check('explore_similar: most alike first, two a shop before the rest, only what Explore shows', async () => {
  await db.query(`insert into public.categories (id, tenant_id, name) values ('c1', 't3', 'Cakes'), ('c2', 't1', 'cakes'), ('c3', 't2', 'Drinks')`);
  await db.query(`update public.products set category_id = 'c1' where id = 'b1'`);
  await db.query(`insert into public.products (id, tenant_id, name, price, category_id, created_date, is_active, image_url) values
    ('s1', 't1', 'Pandan cake slice', 9, 'c2', now() - interval '3 day', true, 'https://x/1.jpg'),
    ('s2', 't1', 'Chiffon cake', 11, 'c2', now() - interval '2 day', true, 'https://x/2.jpg'),
    ('s3', 't1', 'Cake tin', 8, null, now() - interval '1 day', true, 'https://x/3.jpg'),
    ('s4', 't2', 'Iced kopi', 4, 'c3', now(), true, 'https://x/4.jpg'),
    ('s5', 't3', 'Pandan kaya', 10, 'c1', now() - interval '5 day', true, 'https://x/5.jpg'),
    ('h1', 't4', 'Pandan chiffon cake', 10, null, now(), true, 'https://x/6.jpg'),
    ('n1', 't1', 'Pandan chiffon', 10, 'c2', now(), false, 'https://x/7.jpg'),
    ('n2', 't1', 'Pandan chiffon cake', 10, 'c2', now(), true, null)`);
  const ids = async (id, limit = 8, offset = 0) => (await db.query('select product_id from public.explore_similar($1, $2, $3)', [id, limit, offset])).rows.map((r) => r.product_id);
  const all = await ids('b1', 30);
  // Not itself, nor a hidden shop's, an inactive or a photo-less item.
  assert.ok(!all.some((id) => ['b1', 'h1', 'n1', 'n2'].includes(id)), all.join());
  // s2 and s1 (two words, cakes) first, the newer first; then the same shop's s5 (pandan, cakes);
  // then t2's laksa and kopi (nothing alike but the price or country) before t1's third and
  // fourth (two from t1 already).
  assert.deepEqual(all, ['s2', 's1', 's5', 'f1', 's4', 's3', 'p1']);
  assert.deepEqual(await ids('b1', 2, 2), all.slice(2, 4));
  // A hidden shop's item: nothing for anyone but its own shop.
  assert.deepEqual(await ids('h1'), []);
  await db.exec(`set test.email = 'h@x.sg'; set test.member = 't4'`);
  assert.ok((await ids('h1')).length > 0);
  await db.exec(`reset test.email; reset test.member`);
});

await check('translating: a rich description’s pieces and food details count as menu text, on open shops only', async () => {
  const d = doc({ type: 'heading', text: [{ text: '  Soft ' }, { text: 'pandan', bold: true }] }, para('Line one\nLine two'),
    { type: 'bullets', items: [[{ text: '20 cm' }]] }, photo('t2', 'p.webp', { labels: [{ x: 1, y: 1, text: 'Real leaves ' }] }));
  await db.query(`insert into public.products (id, tenant_id, name, description_doc, food_info) values ('tr1', 't2', 'Chiffon', $1, $2)`,
    [d, { portion: ' Serves 8 ', keeps: '2 days', ingredients: 'Flour\nPandan' }]);
  await db.query(`insert into public.products (id, tenant_id, name, description_doc) values ('tr2', 't5', 'Kopi', $1)`, [doc(para('Closed shop words'))]);
  await db.query(`update public.tenants set open = false where id = 't5'`);
  const ask = async (texts) => (await one('select public.storefront_texts_allowed($1::text[]) as ok', [texts])).ok.sort();
  const pieces = descriptionTexts(d);
  assert.deepEqual(pieces, ['Soft pandan', 'Line one\nLine two', '20 cm', 'Real leaves']);
  assert.deepEqual(await ask([...pieces, 'Serves 8', '2 days', 'Flour\nPandan', 'Chiffon']),
    ['2 days', '20 cm', 'Chiffon', 'Flour\nPandan', 'Line one\nLine two', 'Real leaves', 'Serves 8', 'Soft pandan']);
  assert.deepEqual(await ask(['Closed shop words', 'Not on any menu', '  Soft pandan']), [], 'a closed shop’s, made-up or untrimmed text isn’t');
  await db.query(`update public.tenants set open = true where id = 't5'`);
});

console.log(`\n${passed} checks passed`);
