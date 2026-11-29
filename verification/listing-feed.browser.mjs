// The listing page as a feed (src/components/explore/ListingPage.jsx, Alvin 29 Nov 2026), in
// Chrome as a phone with Supabase as a stand-in: the item nearly fills the screen and the next
// similar item shows under it; swiping up brings that one in whole (and the address follows it,
// the buyer's bar acting on it); Details opens the description with its photos and labels and the
// food details, and closes again. Explore's own card is unchanged.
//
//   node verification/listing-feed.browser.mjs <folder with playwright(-core)> [screenshot folder]
// Needs a build first (npm run build): it uses the app's own CSS.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm, writeFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const app = process.cwd();
const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const shots = process.argv[3] || '';
let chromium;
let executablePath;
try { ({ chromium } = require('playwright')); } catch {
  ({ chromium } = require('playwright-core'));
  executablePath = process.env.CHROME_PATH || '/usr/bin/google-chrome';
}
let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };

const STORAGE = 'https://gzktuteedbtnaxfdylyu.supabase.co/storage/v1/object/public/product-images/';
const PAGE = String.raw`
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import ListingPage from '@/components/explore/ListingPage';

const STORAGE = '${STORAGE}';
const shop = (id, name) => ({ id, name, slug: id, logo_url: null, type: 'individual', industry: null, currency: 'SGD', since: '2026-01-01T00:00:00Z', item_count: 3 });
const item = (id, name, price, extra = {}) => ({
  visible: true,
  product: { id, name, description: extra.description || null, description_doc: extra.doc || null, food_info: extra.food || null,
    price, compare_at_price: null, images: [STORAGE + 't1/' + id + '.png'], image_credits: {}, sold_out: false, variants: [], likes: extra.likes || 0, listed_at: new Date().toISOString() },
  shop: shop(extra.shop || 't1', extra.shopName || 'Ann Bakes'),
  selling: { collection: { enabled: true, area: 'Tampines' }, delivery: { enabled: false }, preorder: { enabled: false } },
  more: [], viewer: null,
});
const DOC = { version: 1, blocks: [
  { type: 'heading', text: [{ text: 'Soft and light' }] },
  { type: 'paragraph', text: [{ text: 'Baked ' }, { text: 'this morning', bold: true }, { text: '.' }] },
  { type: 'photo', url: STORAGE + 't1/descriptions/slice.png', width: 60, ratio: 1.5, labels: [{ x: 30, y: 40, text: 'Real pandan' }] },
  { type: 'bullets', items: [[{ text: '20 cm' }], [{ text: 'Serves 8' }]] },
] };
const ITEMS = {
  p1: item('p1', 'Pandan chiffon cake', 28, { doc: DOC, description: 'Soft and light\nBaked this morning.\n• 20 cm\n• Serves 8', food: { allergens: ['egg', 'milk'], spice: 0, suits: ['no_pork_no_lard'], portion: 'Serves 8' }, likes: 4 }),
  p2: item('p2', 'Pandan cake slice', 6, { shop: 't2', shopName: 'Kueh Corner' }),
  p3: item('p3', 'Chiffon cake', 25, { shop: 't3', shopName: 'Bake Lab' }),
};
window.__rpc = [];
const result = (data) => { const p = Promise.resolve({ data, error: null }); return Object.assign(p, { maybeSingle: () => p }); };
const chain = () => { const q = { select: () => q, eq: () => q, in: () => q, order: () => q, limit: () => q, maybeSingle: () => q, then: (r) => Promise.resolve({ data: [], error: null }).then(r) }; return q; };
window.__client = {
  rpc: (name, args) => {
    window.__rpc.push([name, args]);
    if (name === 'explore_item') return result(ITEMS[args.p_product_id] || null);
    if (name === 'explore_similar') return result(args.p_offset ? [] : ['p2', 'p3'].map((id) => ({ product_id: id, product_name: ITEMS[id].product.name, price: ITEMS[id].product.price, currency: 'SGD', image_url: ITEMS[id].product.images[0], shop_name: ITEMS[id].shop.name })));
    return result(null);
  },
  from: chain,
  channel() { const ch = { on() { return ch; }, subscribe() { return ch; }, unsubscribe() {} }; return ch; },
  removeChannel() {},
  auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
};

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Routes>
      <Route path="/listing/:productId" element={<ListingPage />} />
      <Route path="*" element={<p id="elsewhere">Elsewhere</p>} />
    </Routes>
  </BrowserRouter>,
);
`;

const temporary = await mkdtemp(path.join(app, '.listing-feed-browser-'));
const browser = await chromium.launch({ executablePath, headless: true });
try {
  const entry = path.join(temporary, 'page.jsx');
  await writeFile(entry, PAGE);
  const stubs = [
    [/lib\/supabaseClient$/, `export const getSupabase = async () => window.__client; export const SUPABASE_URL = 'https://gzktuteedbtnaxfdylyu.supabase.co'; export const supabase = window.__client;`],
    [/tenant\/TenantContext$/, `import { createContext } from 'react'; export const useTenant = () => ({ tenant: null, tenantId: null, user: null, hasPermission: () => true }); export default createContext(null);`],
    [/lib\/AppUserContext$/, `export const useAppUser = () => ({ appUser: null }); export const cookieUtils = { clear() {}, get() { return null; }, set() {} };`],
    [/^@\/lib\/db$/, `export default { entities: {} };`],
  ];
  const plugin = { name: 'stand-ins', setup(b) {
    stubs.forEach(([filter], i) => b.onResolve({ filter }, () => ({ path: String(i), namespace: 'stub' })));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ loader: 'jsx', resolveDir: app, contents: stubs[Number(args.path)][1] }));
  } };
  const result = await build({
    entryPoints: [entry], write: false, bundle: true, format: 'esm', jsx: 'automatic', minify: false,
    alias: { '@': path.join(app, 'src') }, nodePaths: [path.join(app, 'node_modules')], loader: { '.js': 'jsx' }, plugins: [plugin],
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  });
  const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const appHtml = await readFile(path.join(app, 'dist/app.html'), 'utf8');
  const cssFiles = [...appHtml.matchAll(/href="\/(assets\/[^"]+\.css)"/g)].map((m) => m[1]);
  const css = (await Promise.all(cssFiles.map((f) => readFile(path.join(app, 'dist', f), 'utf8')))).join('\n').replace(/<\/style/gi, '<\\/style');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>${css}</style><style>body{margin:0;font-family:Inter,system-ui,sans-serif}</style></head>
<body><div id="root"></div><script type="module">${js}</script></body></html>`;

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-SG' });
  const maker = await context.newPage();
  await maker.setContent('<div id="p" style="width:600px;height:600px;background:linear-gradient(135deg,#22c55e,#0ea5e9)"></div>');
  const photo = await maker.locator('#p').screenshot({ type: 'png' });
  await maker.close();
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'shop.test') return route.fulfill({ status: 200, contentType: 'text/html', body: html });
    if (u.href.startsWith(STORAGE)) return route.fulfill({ status: 200, contentType: 'image/png', body: photo });
    return route.abort();
  });
  if (shots) await mkdir(shots, { recursive: true });
  const errors = [];
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('https://shop.test/listing/p1');
  const cards = page.locator('[data-feed-card]');
  await page.getByTestId('listing-card').first().waitFor();
  await page.waitForFunction(() => document.querySelectorAll('[data-feed-card]').length === 3);
  const shoot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };

  // ── The item nearly fills the screen; the next one shows under it ──
  const view = page.viewportSize();
  const first = await cards.nth(0).boundingBox();
  const second = await cards.nth(1).boundingBox();
  const bar = await page.getByTestId('buyer-bar').boundingBox();
  assert.equal(first.y, 0);
  assert.ok(first.height > view.height * 0.65, `the item takes most of the screen (${first.height}px)`);
  assert.ok(second.y < bar.y - 100, `the next item shows above the bar (${second.y}, bar at ${bar.y})`);
  assert.equal(await page.locator('h1').first().textContent(), 'Pandan chiffon cake');
  assert.ok(await page.getByText('Swipe up for similar items').count());
  assert.equal(await page.getByTestId('like-count').textContent(), '4 likes');
  assert.match(await page.getByTestId('buyer-bar').textContent(), /\$28\.00/);
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollSnapType), 'y mandatory');
  // Each item a white card with rounded corners on a black page, a black band between them (Alvin,
  // 29 Nov 2026: so it's clear the next one is another item).
  assert.equal(await page.getByTestId('listing-feed').evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(0, 0, 0)');
  const band = second.y - (first.y + first.height);
  assert.ok(band >= 8 && band <= 14, `a black band between the items (${band}px)`);
  assert.equal(await cards.nth(1).evaluate((el) => getComputedStyle(el).borderTopLeftRadius), '16px');
  assert.equal(await cards.nth(0).evaluate((el) => getComputedStyle(el).borderBottomRightRadius), '16px');
  await shoot('1-feed');
  passed('The item nearly fills the screen; the next similar item shows under it, above the buyer’s bar, each on its own rounded card with a black band between');

  // ── Swiping up brings the next item in whole; the address and bar follow it ──
  await page.evaluate(() => window.scrollBy(0, 300)); // a short swipe: snapping finishes it
  await page.waitForFunction(() => Math.abs(window.scrollY - document.querySelectorAll('[data-feed-card]')[1].offsetTop) < 2, null, { timeout: 4000 });
  await page.waitForFunction(() => location.pathname === '/listing/p2');
  assert.match(await page.getByTestId('buyer-bar').textContent(), /\$6\.00/);
  assert.ok(Math.abs((await cards.nth(1).boundingBox()).y) < 1, "the next item at the top");
  await shoot('2-next-item');
  await page.evaluate(() => window.scrollBy(0, -300));
  await page.waitForFunction(() => window.scrollY < 2 && location.pathname === '/listing/p1', null, { timeout: 4000 });
  passed('A swipe up brings the next item in whole (snapping); the address and the buyer’s bar follow the item on screen, and back');

  // ── Details ──
  await page.getByTestId('open-details').first().click();
  const details = page.getByTestId('listing-details');
  await details.waitFor();
  assert.equal(await details.locator('.sellio-desc-heading').textContent(), 'Soft and light');
  assert.equal(await details.locator('.sellio-desc strong').textContent(), 'this morning');
  const fig = details.getByTestId('description-photo');
  const ratio = await fig.evaluate((el) => el.getBoundingClientRect().width / el.parentElement.getBoundingClientRect().width);
  assert.ok(Math.abs(ratio - 0.6) < 0.02, `the photo at the seller’s 60% (${ratio})`);
  await details.getByTestId('photo-label-dot').click();
  assert.equal(await details.locator('.sellio-desc-bubble').textContent(), 'Real pandan');
  const food = details.getByTestId('food-details-panel');
  assert.match(await food.textContent(), /Food details.*No pork, no lard.*Not spicy.*Contains: Egg · Milk.*PortionServes 8/);
  const barNow = await page.getByTestId('buyer-bar').boundingBox();
  assert.ok((await details.boundingBox()).height <= barNow.y + 1, 'the buyer’s bar stays under Details');
  await shoot('3-details');
  await details.getByTestId('description-photo').locator('button').first().click({ position: { x: 5, y: 5 } });
  await page.getByRole('dialog', { name: /Photos of/ }).waitFor();
  await page.getByRole('button', { name: 'Close photos' }).click();
  await page.getByRole('button', { name: 'Close details' }).click();
  await details.waitFor({ state: 'detached' });
  passed('Details shows the heading, bold words and the photo at its size with its label, the food details; its photo opens; it closes');

  assert.deepEqual(errors, [], 'no errors on the page');
  console.log(`\n${passes} passed`);
} finally {
  await browser.close();
  await rm(temporary, { recursive: true, force: true });
}
