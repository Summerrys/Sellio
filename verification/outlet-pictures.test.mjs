// A new outlet's own picture copies (supabase/migrations/*_outlet_pictures.sql) in PGlite, with
// stand-in tables: outlet_id_for, outlet_picture_plan (only a business's own menus), the links to
// the copies (kept when a copy isn't there; a description shows only the outlet's own photos),
// picture_used_elsewhere and shop_files. create_outlet itself: verification/outlets.sql (live).
// Run: node verification/outlet-pictures.test.mjs /tmp/sellio-verification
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
const P = 'https://gzktuteedbtnaxfdylyu.supabase.co/storage/v1/object/public/product-images/';
await db.exec(`
  create schema app; create schema storage; create schema net; create schema vault;
  create role anon; create role authenticated; create role service_role;
  create table storage.objects (bucket_id text, name text, metadata jsonb, created_at timestamptz default now());
  create table public.tenants (id text, logo_url text, payment_qr_url text, main_tenant_id text);
  create table public.theme_configs (tenant_id text, logo_url text, favicon_url text);
  create table public.storefront_configs (tenant_id text, banner_bg_image_url text);
  create table public.categories (tenant_id text, image_url text);
  create table public.products (tenant_id text, image_url text, images jsonb, description_doc jsonb);
  create table public.chat_conversations (id text, tenant_id text);
  create table public.chat_messages (conversation_id text, image_path text);
  create function app.shop_staff_logins(p text) returns table (user_id uuid, email text) language sql as 'select null::uuid, null::text where false';
  create function app.product_photo_prefix() returns text language sql immutable as $$ select '${P}'::text $$;
  create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint language sql as 'select 1::bigint';
  create table vault.decrypted_secrets (name text, decrypted_secret text);
`);
await db.exec(await migration('unused_pictures'));
const sql = await migration('outlet_pictures');
const [head, rest] = sql.split('-- The outlet itself (create_outlet as before, with the changes above).');
const tail = rest.slice(rest.indexOf('-- Whether a shop other than p_tenant'));
await db.exec(head);
await db.exec(tail);

const q = async (text, params) => (await db.query(text, params)).rows;
// outlet_id_for: a UUID, the same for the same request, different otherwise.
const [{ a, b, c, n }] = await q(`select app.outlet_id_for('main_1', 'outlet-req-1') a, app.outlet_id_for('main_1', ' outlet-req-1 ') b,
  app.outlet_id_for('main_1', 'outlet-req-2') c, app.outlet_id_for('main_1', '') n`);
assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
assert.equal(a, b);
assert.notEqual(a, c);
assert.equal(n, null);
const O = a;

await db.exec(`
  insert into storage.objects (bucket_id, name) values
    ('product-images', 'main_1/logo/1.webp'), ('product-images', 'main_1/payment-qr/1-WhatsApp Image.jpeg'),
    ('product-images', 'main_1/storefront/banner-bg.webp'), ('product-images', 'src_1/products/a.jpg'),
    ('product-images', 'src_1/products/b.jpg'), ('product-images', 'src_1/descriptions/d.webp'),
    ('product-images', 'src_1/descriptions/gone-from-storage.webp'), ('product-images', 'src_1/categories/c.jpg');
  delete from storage.objects where name = 'src_1/descriptions/gone-from-storage.webp';
  insert into public.tenants values ('main_1', '${P}main_1/logo/1.webp?v=3', '${P}main_1/payment-qr/1-WhatsApp%20Image.jpeg', null),
    ('src_1', null, null, 'main_1'), ('other_biz', null, null, null);
  insert into public.theme_configs values ('main_1', '${P}main_1/logo/1.webp', null);
  insert into public.storefront_configs values ('main_1', '${P}main_1/storefront/banner-bg.webp');
  insert into public.categories values ('src_1', '${P}src_1/categories/c.jpg');
  insert into public.products values
    ('src_1', '${P}src_1/products/a.jpg', '["${P}src_1/products/a.jpg", "${P}src_1/products/b.jpg"]',
     '{"blocks": [{"type": "text", "runs": []}, {"type": "photo", "url": "${P}src_1/descriptions/d.webp"}, {"type": "photo", "url": "${P}src_1/descriptions/gone-from-storage.webp"}]}');
`);
// The plan: every picture in storage the outlet will show, to the same name in its folder.
const [{ plan }] = await q(`select public.outlet_picture_plan('main_1', 'src_1', 'outlet-req-1') plan`);
assert.equal(plan.outletId, O);
assert.deepEqual(plan.pictures, [
  { from: 'main_1/logo/1.webp', to: `${O}/logo/1.webp` },
  { from: 'main_1/payment-qr/1-WhatsApp Image.jpeg', to: `${O}/payment-qr/1-WhatsApp Image.jpeg` },
  { from: 'main_1/storefront/banner-bg.webp', to: `${O}/storefront/banner-bg.webp` },
  { from: 'src_1/categories/c.jpg', to: `${O}/categories/c.jpg` },
  { from: 'src_1/descriptions/d.webp', to: `${O}/descriptions/d.webp` },
  { from: 'src_1/products/a.jpg', to: `${O}/products/a.jpg` },
  { from: 'src_1/products/b.jpg', to: `${O}/products/b.jpg` },
]);
// Another business's menu: its pictures aren't copied (create_outlet refuses it anyway).
await db.exec(`insert into public.products values ('other_biz', '${P}other_biz/products/z.jpg', null, null);
  insert into storage.objects (bucket_id, name) values ('product-images', 'other_biz/products/z.jpg')`);
const [{ plan: foreign }] = await q(`select public.outlet_picture_plan('main_1', 'other_biz', 'outlet-req-1') plan`);
assert.equal(foreign.pictures.length, 3, 'only the main\'s logo, payment QR and banner');
// An empty menu: the main's pictures only.
const [{ plan: empty }] = await q(`select public.outlet_picture_plan('main_1', null, 'outlet-req-1') plan`);
await db.exec(`create table if not exists public.t_ok (x int)`);
assert.equal(empty.pictures.length, 3);

// Links: to the copy when it's there (query string and encoding kept); unchanged otherwise.
await db.exec(`insert into storage.objects (bucket_id, name) values
  ('product-images', '${O}/logo/1.webp'), ('product-images', '${O}/payment-qr/1-WhatsApp Image.jpeg'),
  ('product-images', '${O}/products/a.jpg'), ('product-images', '${O}/descriptions/d.webp')`);
const [links] = await q(`select app.outlet_picture_link($1, $2) logo, app.outlet_picture_link($3, $2) qr,
  app.outlet_picture_link($4, $2) banner, app.outlet_picture_link(null, $2) nothing, app.outlet_picture_link('https://elsewhere.test/x.jpg', $2) other`,
  [`${P}main_1/logo/1.webp?v=3`, O, `${P}main_1/payment-qr/1-WhatsApp%20Image.jpeg`, `${P}main_1/storefront/banner-bg.webp`]);
assert.equal(links.logo, `${P}${O}/logo/1.webp?v=3`);
assert.equal(links.qr, `${P}${O}/payment-qr/1-WhatsApp%20Image.jpeg`);
assert.equal(links.banner, `${P}main_1/storefront/banner-bg.webp`, 'no copy: unchanged');
assert.equal(links.nothing, null);
assert.equal(links.other, 'https://elsewhere.test/x.jpg');
// JSON: every link; then the description keeps only the outlet's own photos.
const [{ images, doc }] = await q(`select app.outlet_picture_links(p.images, $1) images,
  app.outlet_description(app.outlet_picture_links(p.description_doc, $1), $1) doc from public.products p`, [O]);
assert.deepEqual(images, [`${P}${O}/products/a.jpg`, `${P}src_1/products/b.jpg`], 'b.jpg has no copy: its original');
assert.deepEqual(doc.blocks.map((b) => b.type + ':' + (b.url || '')), ['text:', `photo:${P}${O}/descriptions/d.webp`]);

// picture_used_elsewhere / shop_file_in_use / shop_files
const [u] = await q(`select app.picture_used_elsewhere('main_1/payment-qr/1-WhatsApp Image.jpeg', null) qr_any,
  app.picture_used_elsewhere('main_1/payment-qr/1-WhatsApp Image.jpeg', 'main_1') qr_other,
  app.picture_used_elsewhere('src_1/descriptions/d.webp', null) desc_any,
  app.picture_used_elsewhere('src_1/products/b.jpg', 'src_1') b_other,
  app.shop_file_in_use('src_1/products/b.jpg') b_any,
  app.shop_file_in_use('main_1/storefront/nothing.webp') unused`);
assert.deepEqual(u, { qr_any: true, qr_other: false, desc_any: true, b_other: false, b_any: true, unused: false });
// A picture of main_1 that src_1 still shows stays when main_1 is removed.
await db.exec(`insert into storage.objects (bucket_id, name) values ('product-images', 'main_1/products/shared.jpg'), ('product-images', 'main_1/products/own.jpg');
  insert into public.products values ('src_1', '${P}main_1/products/shared.jpg', null, null), ('main_1', '${P}main_1/products/own.jpg', null, null)`);
const files = (await q(`select name from app.shop_files('main_1') order by name`)).map((r) => r.name);
assert.ok(files.includes('main_1/products/own.jpg'));
assert.ok(!files.includes('main_1/products/shared.jpg'), 'shown by src_1: kept');
assert.ok(files.includes('main_1/logo/1.webp'), 'main_1 itself shows it: still its own file');
console.log('outlet picture helpers: all checks passed');
