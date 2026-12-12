// Unused pictures (supabase/migrations/*_unused_pictures.sql) in PGlite, with stand-in tables:
// what counts as used (a link anywhere, encoded or not, with a query string, a path on its own, a
// past order), what is never touched (a day old at least, share pictures, the top of the bucket,
// other buckets), url_decode, and purge_call's secret. The live check: verification/unused-pictures.sql.
// Run: node verification/unused-pictures.test.mjs /tmp/sellio-verification
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
// The migration file: supabase/migrations/<applied version>_NAME.sql (supabase/pending/ before).
async function migration(name) {
  for (const dir of ['supabase/migrations', 'supabase/pending']) {
    const files = (await readdir(path.join(process.cwd(), dir)).catch(() => [])).filter((f) => f.endsWith(`_${name}.sql`)).sort();
    if (files.length) return readFile(path.join(process.cwd(), dir, files.at(-1)), 'utf8');
  }
  throw new Error('no migration ' + name);
}

const { PGlite } = require('@electric-sql/pglite');
const db = new PGlite();
await db.exec(`
  create schema app; create schema storage; create schema net; create schema vault;
  create table storage.objects (bucket_id text, name text, metadata jsonb, created_at timestamptz default now());
  create table public.products (id text, tenant_id text, image_url text, images jsonb, description_doc jsonb);
  create table public.tenants (id text, logo_url text, payment_qr_url text, settings jsonb);
  create table app.ai_last_analysis (tenant_id text, image_path text);
  create table public.orders (id text, items jsonb);
  create view public.some_view as select * from public.products;
  create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint language sql as 'select 1::bigint';
  create table vault.decrypted_secrets (name text, decrypted_secret text);
  create role anon; create role authenticated; create role service_role;
`);
const sql = await migration('unused_pictures');
await db.exec(sql);
const P = 'https://x.supabase.co/storage/v1/object/public/product-images/';
const old = "now() - interval '3 days'";
await db.exec(`
  insert into storage.objects (bucket_id, name, metadata, created_at) values
    ('product-images', 'shop1/products/used.jpg', '{"size": 10}', ${old}),
    ('product-images', 'shop1/products/in-images.jpg', '{"size": 11}', ${old}),
    ('product-images', 'shop1/descriptions/in-doc.webp', '{"size": 12}', ${old}),
    ('product-images', 'shop1/payment-qr/1-WhatsApp Image 2026.jpeg', '{"size": 13}', ${old}),
    ('product-images', 'shop1/ai-last/user-1.webp', '{"size": 14}', ${old}),
    ('product-images', 'shop1/products/only-in-an-order.jpg', '{"size": 15}', ${old}),
    ('product-images', 'shop1/products/unused.jpg', '{"size": 16}', ${old}),
    ('product-images', 'shop1/logo/old-logo.webp', '{"size": 17}', ${old}),
    ('product-images', 'shop1/share/shop-qr.png', '{"size": 18}', ${old}),
    ('product-images', 'shop1/products/just-uploaded.jpg', '{"size": 19}', now() - interval '10 minutes'),
    ('product-images', 'top-level.png', '{"size": 20}', ${old}),
    ('product-images', 'temp/onboarding/abc/logo/draft.png', '{"size": 21}', ${old}),
    ('product-images', 'shop2/products/ünïcode café.jpg', '{"size": 22}', ${old}),
    ('alert', 'orders/Sellio_NewOrders.mp3', '{"size": 23}', ${old});
  insert into public.products values
    ('p1', 'shop1', '${P}shop1/products/used.jpg?v=2', '["${P}shop1/products/in-images.jpg"]',
     '{"blocks": [{"type": "photo", "url": "${P}shop1/descriptions/in-doc.webp"}]}'),
    ('p2', 'shop2', '${P}shop2/products/%C3%BCn%C3%AFcode%20caf%C3%A9.jpg', null, null);
  insert into public.tenants values ('shop1', null, '${P}shop1/payment-qr/1-WhatsApp%20Image%202026.jpeg', '{}');
  insert into app.ai_last_analysis values ('shop1', 'shop1/ai-last/user-1.webp');
  insert into public.orders values ('o1', '[{"name": "Kopi", "image_url": "${P}shop1/products/only-in-an-order.jpg"}]');
`);
const { rows } = await db.query(`select public.unused_pictures() as r`);
const r = rows[0].r;
console.log(JSON.stringify(r, null, 1));
assert.equal(r.total, 13);
assert.deepEqual(r.files.map((f) => f.name), ['shop1/logo/old-logo.webp', 'shop1/products/unused.jpg', 'temp/onboarding/abc/logo/draft.png']);
assert.equal(r.minAge, '24:00:00');
// An hour at least.
const { rows: r2 } = await db.query(`select public.unused_pictures(interval '1 minute') as r`);
assert.equal(r2[0].r.minAge, '01:00:00');
assert.ok(r2[0].r.files.some((f) => f.name === 'shop1/products/just-uploaded.jpg') === false, 'ten minutes old: kept even at an hour');
// url_decode
const { rows: d } = await db.query(`select app.url_decode('a%20b%C3%A9%') as a, app.url_decode('%FF%FE') as b, app.url_decode('plain') as c`);
assert.deepEqual([d[0].a, d[0].b, d[0].c], ['a bé%', '%FF%FE', 'plain']);
// purge_call needs the secret
await assert.rejects(() => db.query(`select app.purge_call('{}'::jsonb)`), /secret is missing/);
await db.exec(`insert into vault.decrypted_secrets values ('sellio_purge_hook', 's3cret')`);
const { rows: c } = await db.query(`select app.purge_call('{"action":"remove_unused_pictures"}'::jsonb) as id`);
assert.equal(Number(c[0].id), 1);
console.log('unused_pictures: all checks passed');
