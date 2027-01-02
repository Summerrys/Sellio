// Each listing's own collection, delivery and delivery charge (Alvin, 1 Jan 2027), as buyers meet it,
// in Chrome as a phone on the real pages, with Supabase as a stand-in:
//  - the item page's Deal options are that item's own ("Collection only", its own delivery charge),
//    and the store page's item screen says the same under the price, before Buy now;
//  - a home seller's checkout offers only the ways every item in the cart is offered, says which item
//    is why, and with nothing in common takes the buyer back to the cart;
//  - it charges the shop's usual delivery once for the items on it and each other item's own, line by
//    line, and its Delivery button says what this order pays: "Free" when it's free;
//  - the seller changes a listing while the buyer is choosing: the order is refused, it says why in
//    the page's language, and the checkout then offers what's left;
// and the seller's Collection & delivery and Settings → Selling, all in English, 中文, Malay and
// Indonesian on a 360px phone, with nothing wider than the screen.
// The seller's side in full: item-delivery.dom.mjs. The database's rules: item-delivery.test.mjs.
// Run: npm run build (for the styles), then
//      node verification/item-delivery.browser.mjs /tmp/sellio-verification [screenshot folder]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { chromium } = require('playwright');
const shots = process.argv[3] || '';
const app = process.cwd();
if (shots) await mkdir(shots, { recursive: true });
let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };

const ICON = (body, fg) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 24 24"><rect width="24" height="24" fill="#e2e8f0"/><g fill="none" stroke="${fg}" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" transform="translate(4.8 4.8) scale(.6)">${body}</g></svg>`)}`;
const BIKE = ICON('<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>', '#b91c1c');
const BOX = ICON('<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>', '#334155');

// What the shop sells and how, as each test sets it (window.__setup, before the page starts).
const PAGE = String.raw`
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Storefront from '@/pages/Storefront';
import ListingPage from '@/components/explore/ListingPage';
import ProductFormDialog from '@/components/products/ProductFormDialog';
import SellingSettingsForm from '@/components/shop/SellingSettingsForm';
import { useAppText } from '@/lib/appText';

const setup = window.__setup;
const db = window.__db = { selling: setup.selling, products: setup.products, calls: [], place: null };
const result = (data, error = null) => { const p = Promise.resolve({ data, error }); return Object.assign(p, { maybeSingle: () => p, single: () => p }); };
const itemSelling = (p) => {
  const s = JSON.parse(JSON.stringify(db.selling));
  if (p.deal_methods) for (const way of ['collection', 'delivery']) s[way].enabled = s[way].enabled && p.deal_methods.includes(way);
  if (p.delivery_charge != null) Object.assign(s.delivery, { fee_mode: 'extra', fee: p.delivery_charge, free_above: null });
  return s;
};
// A table read gives back only the columns that were asked for, as the database does.
const table = (name) => {
  const q = { fields: '*' };
  for (const k of ['eq', 'order', 'limit', 'in', 'or', 'not', 'ilike', 'gte']) q[k] = () => q;
  q.select = (fields) => { q.fields = fields; return q; };
  const rows = () => {
    if (name === 'products') {
      const names = q.fields.split(',').map((f) => f.trim());
      return db.products.filter((p) => q.fields !== 'deal_methods' || p.deal_methods).map((p) => Object.fromEntries(names.map((n) => [n, p[n] ?? null])));
    }
    return name === 'categories' ? [{ id: 'c1', name: 'Things', slug: 'things', sort_order: 0 }] : [];
  };
  q.maybeSingle = () => Promise.resolve({ data: null, error: null });
  q.single = q.maybeSingle;
  q.then = (resolve, reject) => Promise.resolve({ data: rows(), error: null }).then(resolve, reject);
  return q;
};
const session = { user: { id: 'u1', email: 'buyer@example.com' } };
window.__client = {
  rpc: (name, args) => {
    db.calls.push([name, args]);
    if (name === 'get_storefront_tenant') return result({ id: 't1', name: 'Apptelier', slug: 'apptelier', currency: setup.currency || 'SGD', country: setup.country || 'SG', seller_type: 'individual', industry: 'retail', is_available: true });
    if (name === 'get_shop_selling') return result(db.selling);
    if (name === 'my_shop_selling') return result({ saved: true, ...db.selling });
    if (name === 'explore_item') {
      const p = db.products.find((x) => x.id === args.p_product_id);
      return result(p ? { visible: true, product: { ...p, images: [p.image_url], image_credits: {}, sold_out: false, likes: 0, listed_at: new Date().toISOString() },
        shop: { id: 't1', name: 'Apptelier', slug: 'apptelier', logo_url: null, type: 'individual', industry: null, currency: setup.currency || 'SGD', since: '2026-12-01T00:00:00Z', item_count: 4 },
        selling: itemSelling(p), more: [], viewer: null } : null);
    }
    if (name === 'place_shop_order') return db.place(args, result);
    return result(null);
  },
  from: table,
  functions: { invoke: async () => ({ data: null, error: null }) },
  storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }), createSignedUrls: async () => ({ data: [], error: null }) }) },
  channel() { const ch = { on() { return ch; }, subscribe() { return ch; }, unsubscribe() {} }; return ch; },
  removeChannel() {},
  auth: { getSession: async () => ({ data: { session } }), getUser: async () => ({ data: session }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
};
// The way the database refuses an order (place_shop_order), and how it places one.
db.refuse = (id, offers) => (args, answer) => {
  const p = db.products.find((x) => x.id === id);
  return answer(null, { code: '22023', hint: 'item_method_unavailable', message: '"' + p.name + '" can only be collected. Choose self-collection, or order it separately.', details: JSON.stringify({ product_id: id, name: p.name, offers }) });
};
db.accept = (args, answer) => answer({ id: 'o1', order_number: 'ORD-000001', status: 'pending', total_amount: 1, items: [], fulfilment: { method: args.p_method, fee: 0 }, created_date: new Date().toISOString() });
db.place = db.accept;

function Settings() {
  const { t } = useAppText();
  return <div style={{ padding: 16 }}><SellingSettingsForm tenantId="t1" currencySymbol="S$" country="" intro={t('Self-collection and delivery here are for all your listings. To change them for just one, edit that listing.')} /></div>;
}
createRoot(document.getElementById('root')).render(
  <QueryClientProvider client={new QueryClient()}>
    <BrowserRouter>
      <Routes>
        <Route path="/store/:tenantSlug" element={<Storefront />} />
        <Route path="/listing/:productId" element={<ListingPage />} />
        <Route path="/edit/:id" element={<ProductFormDialog open onOpenChange={() => {}} product={db.products.find((p) => location.pathname.endsWith('/' + p.id))} tenantId="t1" />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<p id="elsewhere">Elsewhere</p>} />
      </Routes>
    </BrowserRouter>
  </QueryClientProvider>,
);
`;
const stubs = [
  [/(^|\/)supabaseClient(\.js)?$/, `export const getSupabase = async () => window.__client; export const SUPABASE_URL = 'https://project.example.invalid'; export const supabase = window.__client;`],
  [/tenant\/TenantContext$/, `import { createContext } from 'react'; const tenant = { id: 't1', name: 'Apptelier', seller_type: 'individual', currency: window.__setup.currency || 'SGD', country: 'SG', industry: 'retail' }; export const useTenant = () => ({ tenant: window.__setup.seller ? tenant : null, tenantId: window.__setup.seller ? 't1' : null, user: null, hasPermission: () => true }); export default createContext(null);`],
  [/lib\/AppUserContext$/, `export const useAppUser = () => ({ appUser: null }); export const cookieUtils = { clear() {}, get() { return null; }, set() {} };`],
  [/^@\/lib\/db$/, `export default { entities: { Product: {} } };`],
  [/storefront\/MenuAssistantWidget$/, 'export default function MenuAssistantWidget() { return null; }'],
  [/ui-custom\/AddressMap$/, 'export default function AddressMap() { return null; }'],
];
const built = await build({
  stdin: { contents: PAGE, resolveDir: app, loader: 'jsx' }, write: false, bundle: true, format: 'esm', jsx: 'automatic', alias: { '@': path.join(app, 'src') }, nodePaths: [path.join(app, 'node_modules')],
  loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl', '.mp3': 'dataurl' }, define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  plugins: [{ name: 'stand-ins', setup(b) {
    stubs.forEach(([filter], i) => b.onResolve({ filter }, () => ({ path: String(i), namespace: 'stub' })));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ loader: 'jsx', resolveDir: app, contents: stubs[Number(args.path)][1] }));
  } }],
});
const js = built.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const appHtml = await readFile(path.join(app, 'dist/app.html'), 'utf8');
const css = (await Promise.all([...appHtml.matchAll(/href="\/(assets\/[^"]+\.css)"/g)].map((m) => readFile(path.join(app, 'dist', m[1]), 'utf8')))).join('\n').replace(/<\/style/gi, '<\\/style');
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><style>body{margin:0;font-family:Inter,system-ui,sans-serif}</style></head><body><div id="root"></div><script type="module">${js}</script></body></html>`;

// ── The shop: Apptelier's settings that day, and what it sells ──
const SELLING = { collection: { enabled: true, area: null, notes: null }, delivery: { enabled: true, fee_mode: 'extra', fee: 5, free_above: 80, areas: null, notes: null }, preorder: { enabled: false, min_days: 1 }, today: '2027-01-01' };
const item = (id, name, price, extra = {}) => ({ id, name, price, image_url: BOX, images: [], category_id: 'c1', is_active: true, variants: [], tags: [], explore_kind: 'goods', description: null, deal_methods: null, delivery_charge: null, compare_at_price: null, ...extra });
const PRODUCTS = [
  item('bike', 'MARS Apollo Electric Mountain Bike - Red & Grey', 2000, { image_url: BIKE, compare_at_price: 3999, deal_methods: ['collection'] }),
  item('pot', 'Ninja Foodi Multi-Cooker', 100),
  item('tee', 'Cotton tee', 10),
  item('sofa', 'Two-seater sofa', 300, { delivery_charge: 50 }),
  item('poster', 'Framed poster', 20, { deal_methods: ['delivery'] }),
];
const setup = (extra = {}) => ({ selling: SELLING, products: PRODUCTS, ...extra });
const change = (id, extra) => PRODUCTS.map((p) => (p.id === id ? { ...p, ...extra } : p));

const server = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html); });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' }); }
const problems = [];
// lang: the store page's and the app's language. cart: { id: quantity }.
async function open(url, { width = 412, lang = 'en', cart = null, given = {}, method = 'collection' } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-SG', timezoneId: 'Asia/Singapore' });
  await context.route('**/*', (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
  const whole = setup(given);
  const lines = cart && Object.entries(cart).map(([id, quantity]) => { const p = whole.products.find((x) => x.id === id); return { key: id, product_id: id, name: p.name, price: p.price, image_url: p.image_url, quantity, variant: null, notes: null }; });
  await context.addInitScript(({ whole, lines, lang, method }) => {
    window.__setup = whole;
    if (sessionStorage.getItem('begun')) return;
    sessionStorage.setItem('begun', '1');
    localStorage.setItem('sellio_storefront_lang', lang);
    localStorage.setItem('sellio_app_language', lang);
    localStorage.setItem('sellio_buyer_details', JSON.stringify({ name: 'Wei Ling', phone: '9123 4567', method, address: 'Blk 123 Woodlands Ave 6' }));
    if (lines) localStorage.setItem('sf_cart_apptelier', JSON.stringify(lines));
  }, { whole, lines, lang, method });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`${url} ${lang}: ${error.message}`));
  await page.goto(`${base}${url}`);
  return page;
}
const checkout = async (cart, options = {}) => {
  const page = await open('/store/apptelier?buy=1', { cart, method: 'delivery', ...options });
  await page.getByTestId('shop-checkout').waitFor();
  await page.waitForTimeout(200);
  return page;
};
// What the checkout shows: the ways (and what the delivery card says), why, the details, the money.
const read = (page) => page.evaluate(() => {
  const q = (s) => document.querySelector(`[data-testid="${s}"]`);
  const words = (el) => (el ? el.innerText.replace(/\s*\n\s*/g, ' | ').trim() : null);
  const ways = ['collection', 'delivery'].filter((w) => q(`shop-method-${w}`));
  const picked = ways.find((w) => q(`shop-method-${w}`).style.border.startsWith('2px'));
  const box = q('shop-checkout');
  return { ways, picked, card: words(q('shop-method-delivery')), why: words(q('shop-why')), bold: [...(q('shop-why')?.querySelectorAll('strong') || [])].map((b) => b.textContent),
    details: words([...box.children].find((el) => el.style.background === 'rgb(248, 250, 252)')), address: !!document.getElementById('shop-address'),
    fee: words(q('shop-fee-line')), total: words(q('shop-total')), place: words(q('shop-place-order')), change: words(q('shop-change-order')) };
});
const fits = async (page, about) => {
  const wide = await page.evaluate(() => {
    const limit = document.documentElement.clientWidth;
    const out = [...document.querySelectorAll('body *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > limit + 1 && !el.closest('.overflow-x-auto, [data-side-scroll]') && getComputedStyle(el).position !== 'fixed'; });
    return { page: document.documentElement.scrollWidth - limit, what: out.slice(0, 3).map((el) => `${el.tagName} "${(el.innerText || '').slice(0, 40)}"`) };
  });
  assert.ok(wide.page <= 0, `${about}: the page is ${wide.page}px wider than the screen (${wide.what.join('; ')})`);
};
const shot = async (page, name, target) => { if (shots) await (target || page).screenshot({ path: path.join(shots, `${name}.png`) }); };
const sheet = (page) => page.locator('div[style*="border-radius: 20px 20px 0px 0px"]').last();
const BIKE_NAME = PRODUCTS[0].name;

try {
  // ── Carts as they always were ──
  {
    let page = await checkout({ tee: 1 });
    let seen = await read(page);
    assert.deepEqual([seen.ways, seen.picked, seen.card, seen.why], [['collection', 'delivery'], 'delivery', 'Delivery | S$5.00', null]);
    assert.equal(seen.details, 'Delivery (postage & courier): S$5.00 | Free delivery for orders from S$80.00');
    assert.deepEqual([seen.fee, seen.total, seen.place], ['Delivery | S$5.00', 'S$15.00', 'Place order · S$15.00']);
    await page.getByTestId('shop-method-collection').click();
    seen = await read(page);
    assert.deepEqual([seen.picked, seen.address, seen.fee, seen.total], ['collection', false, null, 'S$10.00']);
    await page.context().close();
    // Free from S$80: an order of exactly that, and one of more.
    for (const [cart, total] of [[{ tee: 8 }, 'S$80.00'], [{ pot: 1 }, 'S$100.00']]) {
      page = await checkout(cart);
      seen = await read(page);
      assert.deepEqual([seen.card, seen.details, seen.fee, seen.total], ['Delivery | Free', 'Free delivery for orders from S$80.00', 'Delivery | Free', total]);
      // The button says so before it's chosen, too.
      await page.getByTestId('shop-method-collection').click();
      assert.equal((await read(page)).card, 'Delivery | Free');
      await page.context().close();
    }
    page = await checkout({ tee: 1 }, { given: { selling: { ...SELLING, delivery: { ...SELLING.delivery, fee_mode: 'included', fee: 0, free_above: null } } } });
    seen = await read(page);
    assert.deepEqual([seen.card, seen.details, seen.fee, seen.total], ['Delivery | Postage & courier included', 'Postage & courier included', 'Delivery | Included', 'S$10.00']);
    await page.context().close();
    passed('A cart with only usual items: S$5, free from S$80 (and the Delivery button says Free, not S$5), or in the prices');
    // The button and the line above the total always agree, in every language.
    const free = {
      en: ['Delivery | Free', 'Free delivery for orders from S$80.00'],
      zh: ['送货 | 免费', '订单满此金额免运费： S$80.00'],
      ms: ['Penghantaran | Percuma', 'Penghantaran percuma untuk pesanan dari S$80.00'],
      id: ['Pengiriman | Gratis', 'Gratis ongkir untuk pesanan mulai S$80.00'],
    };
    for (const [lang, [button, why]] of Object.entries(free)) {
      for (const cart of [{ tee: 7 }, { pot: 1 }, { sofa: 1 }, { sofa: 1, tee: 1 }, { sofa: 2, pot: 1 }]) {
        page = await checkout(cart, { lang, width: 360 });
        seen = await read(page);
        assert.equal(seen.card, seen.fee, `${lang} ${JSON.stringify(cart)}`);
        if (cart.pot && !cart.sofa) {
          assert.deepEqual([seen.card, seen.details], [button, why], lang);
          await shot(page, `checkout-free-${lang}`, sheet(page));
        } else assert.ok(/S\$\d/.test(seen.card), `${lang} ${JSON.stringify(cart)} pays: ${seen.card}`);
        await fits(page, `the checkout, ${lang}`);
        await page.context().close();
      }
    }
    passed('The Delivery button and the line above the total say the same, in four languages: the charge, or Free');
  }

  // ── Collection only ──
  {
    let page = await checkout({ bike: 1 });
    let seen = await read(page);
    assert.deepEqual([seen.ways, seen.picked, seen.why, seen.address, seen.fee, seen.total], [['collection'], 'collection', null, false, null, 'S$2,000.00'], 'the bike alone: Self-collect, though this buyer last chose Delivery; nothing to explain');
    await page.context().close();
    page = await checkout({ bike: 1, pot: 1 });
    seen = await read(page);
    assert.deepEqual([seen.ways, seen.picked, seen.total], [['collection'], 'collection', 'S$2,100.00']);
    assert.equal(seen.why, `${BIKE_NAME} is collection only, so this whole order is too. Want the rest delivered? Order it separately.`);
    assert.deepEqual(seen.bold, [BIKE_NAME]);
    await shot(page, 'checkout-mixed', sheet(page));
    await page.getByTestId('shop-place-order').click();
    await page.waitForFunction(() => window.__db.calls.some(([n]) => n === 'place_shop_order'));
    const sent = await page.evaluate(() => window.__db.calls.find(([n]) => n === 'place_shop_order')[1]);
    assert.deepEqual([sent.p_method, sent.p_address, sent.p_items.map((i) => i.product_id)], ['collection', null, ['bike', 'pot']]);
    await page.context().close();
    page = await checkout({ bike: 1, poster: 1, tee: 1 }, { given: { products: change('poster', { deal_methods: ['collection'] }) } });
    seen = await read(page);
    assert.equal(seen.why, 'Some of these are collection only, so this whole order is too. Want the rest delivered? Order it separately.', 'two of them: no one name');
    await page.context().close();
    page = await checkout({ poster: 1, tee: 1 }, { method: 'collection' });
    seen = await read(page);
    assert.deepEqual([seen.ways, seen.picked, seen.address, seen.fee], [['delivery'], 'delivery', true, 'Delivery | S$5.00']);
    assert.equal(seen.why, 'Framed poster is delivery only, so this whole order is too. Want to collect the rest? Order it separately.');
    await page.context().close();
    passed('A collection only item makes the whole order Self-collect and the checkout says which item (nothing to say when it’s alone); delivery only the same way');
  }

  // ── Nothing in common, and an item nobody can order ──
  {
    let page = await checkout({ bike: 1, poster: 1 });
    let seen = await read(page);
    assert.deepEqual([seen.ways, seen.place, seen.change], [[], null, 'Change my order']);
    assert.equal(seen.why, `${BIKE_NAME} is collection only and Framed poster is delivery only, so they can’t go in one order. Take one out and order it separately.`);
    assert.deepEqual(seen.bold, [BIKE_NAME, 'Framed poster']);
    await shot(page, 'checkout-no-shared-way', sheet(page));
    await page.getByTestId('shop-change-order').click();
    await page.getByTestId('store-cart-stepper').first().waitFor();
    assert.equal(await page.getByTestId('shop-checkout').count(), 0, 'back in the cart');
    // Take the poster out: the checkout works.
    await page.getByTestId('store-cart-less').nth(1).click();
    await page.getByRole('button', { name: /^Proceed to checkout/i }).last().click();
    await page.getByTestId('shop-checkout').waitFor();
    seen = await read(page);
    assert.deepEqual([seen.ways, seen.why, seen.place], [['collection'], null, 'Place order · S$2,000.00']);
    await page.context().close();
    page = await checkout({ poster: 1, tee: 1 }, { given: { selling: { ...SELLING, delivery: { ...SELLING.delivery, enabled: false } } } });
    seen = await read(page);
    assert.deepEqual([seen.ways, seen.why, seen.change], [[], 'Framed poster can’t be ordered right now. Chat with the seller.', 'Change my order']);
    await page.context().close();
    passed('With nothing in common (or an item nobody can order now) there’s no form: why, and Change my order back to the cart, where taking one out puts it right');
  }

  // ── A delivery charge of its own ──
  {
    let page = await checkout({ sofa: 1 });
    let seen = await read(page);
    assert.deepEqual([seen.ways, seen.card, seen.details, seen.fee, seen.total], [['collection', 'delivery'], 'Delivery | S$50.00', 'Delivery (postage & courier): S$50.00', 'Delivery | S$50.00', 'S$350.00']);
    await page.context().close();
    page = await checkout({ sofa: 2, tee: 1 });
    seen = await read(page);
    assert.equal(seen.card, 'Delivery | S$105.00');
    assert.equal(seen.details, 'Delivery (postage & courier) | Two-seater sofa: S$50.00 × 2 | Other items: S$5.00 (free from S$80.00)');
    assert.deepEqual([seen.fee, seen.total, seen.place], ['Delivery | S$105.00', 'S$715.00', 'Place order · S$715.00']);
    await shot(page, 'checkout-own-charge', sheet(page));
    await page.context().close();
    page = await checkout({ sofa: 1, pot: 1 });
    seen = await read(page);
    assert.equal(seen.details, 'Delivery (postage & courier) | Two-seater sofa: S$50.00 | Other items: Free', 'S$100 of usual items: theirs is free, the sofa’s isn’t');
    assert.equal(seen.total, 'S$450.00');
    await page.context().close();
    page = await checkout({ sofa: 1, tee: 1 }, { given: { selling: { ...SELLING, delivery: { ...SELLING.delivery, fee_mode: 'included', fee: 0, free_above: null } } } });
    seen = await read(page);
    assert.equal(seen.details, 'Delivery (postage & courier) | Two-seater sofa: S$50.00 | Other items: Included');
    assert.deepEqual([seen.fee, seen.total], ['Delivery | S$50.00', 'S$360.00']);
    await page.context().close();
    page = await checkout({ sofa: 1, tee: 1 }, { lang: 'id', given: { currency: 'IDR', country: 'ID', products: change('sofa', { price: 3000000, delivery_charge: 250000 }).map((p) => (p.id === 'tee' ? { ...p, price: 90000 } : p)), selling: { ...SELLING, delivery: { ...SELLING.delivery, fee: 15000, free_above: 500000 } } } });
    seen = await read(page);
    assert.match(seen.details, /Two-seater sofa: Rp250\.000 \| Item lain: Rp15\.000 \(gratis mulai Rp500\.000\)$/);
    assert.equal(seen.total, 'Rp3.355.000');
    await page.context().close();
    passed('An item’s own charge is added for each one, by name, next to the other items’ usual one (which only they count towards being free); in rupiah too');
  }

  // ── The seller changes a listing while the buyer is choosing ──
  {
    const words = { en: `${BIKE_NAME} can only be collected.`, zh: `${BIKE_NAME}只能自取。`, ms: `${BIKE_NAME} hanya boleh diambil sendiri.`, id: `${BIKE_NAME} hanya bisa diambil sendiri.` };
    for (const [lang, reason] of Object.entries(words)) {
      const page = await checkout({ bike: 1, pot: 1 }, { lang, given: { products: change('bike', { deal_methods: null }) } });
      assert.deepEqual((await read(page)).ways, ['collection', 'delivery'], 'as the page last knew it');
      await page.evaluate(() => {
        window.__db.products = window.__db.products.map((p) => (p.id === 'bike' ? { ...p, deal_methods: ['collection'] } : p));
        window.__db.place = window.__db.refuse('bike', 'collection');
      });
      await page.getByTestId('shop-place-order').click();
      const card = page.getByTestId('checkout-problem');
      await card.waitFor();
      assert.ok((await card.innerText()).includes(reason), `${lang}: ${await card.innerText()}`);
      await page.waitForFunction(() => !document.querySelector('[data-testid="shop-method-delivery"]'));
      const seen = await read(page);
      assert.deepEqual([seen.ways, seen.picked, seen.bold], [['collection'], 'collection', [BIKE_NAME]], 'the listing was fetched again: what’s left is offered, and why');
      // Place order is at the foot of a long sheet: the message comes into view, not left above it.
      await page.waitForTimeout(600);
      const [box, frame] = [await card.boundingBox(), await sheet(page).boundingBox()];
      assert.ok(box.y >= frame.y && box.y + box.height <= frame.y + frame.height, `${lang}: the message is on screen (${Math.round(box.y)}–${Math.round(box.y + box.height)} in ${Math.round(frame.y)}–${Math.round(frame.y + frame.height)})`);
      assert.equal(await page.evaluate(() => window.scrollY), 0, 'the page behind stays where it was');
      if (lang === 'en') await shot(page, 'checkout-refused', sheet(page));
      await page.evaluate(() => { window.__db.place = window.__db.accept; });
      await page.getByTestId('shop-place-order').click();
      await page.waitForFunction(() => window.__db.calls.filter(([n]) => n === 'place_shop_order').length === 2);
      assert.deepEqual(await page.evaluate(() => window.__db.calls.filter(([n]) => n === 'place_shop_order').map(([, a]) => a.p_method)), ['delivery', 'collection']);
      await page.context().close();
    }
    // The whole shop stopped delivering: its settings are fetched again too.
    const page = await checkout({ tee: 1 });
    await page.evaluate(() => {
      window.__db.selling = { ...window.__db.selling, delivery: { ...window.__db.selling.delivery, enabled: false } };
      window.__db.place = (args, answer) => answer(null, { code: '22023', hint: 'method_unavailable', message: 'This shop doesn\'t deliver. Please choose self-collection.', details: null });
    });
    await page.getByTestId('shop-place-order').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="shop-method-delivery"]'));
    assert.ok((await page.getByTestId('checkout-problem').innerText()).includes('This shop doesn\'t deliver. Please choose self-collection.'));
    assert.deepEqual((await read(page)).ways, ['collection']);
    await page.context().close();
    passed('Changed by the seller meanwhile: refused with the reason in the page’s language, then the checkout offers what’s left and the order goes through');
  }

  // ── The item page, and the item's screen on the store page ──
  {
    const expected = {
      en: {
        bike: 'Collection only | Arrange with the seller',
        sofa: 'Collection | Arrange with the seller | Delivery | S$50.00 delivery fee',
        poster: 'Delivery only | S$5.00 delivery fee · free from S$80.00',
        pot: 'Collection | Arrange with the seller | Delivery | Free for orders from S$80.00',
      },
      zh: {
        bike: '仅限自取 | 与卖家商量',
        sofa: '自取 | 与卖家商量 | 送货 | 运费 S$50.00',
        poster: '仅限送货 | 运费 S$5.00 · 满 S$80.00 免运费',
        pot: '自取 | 与卖家商量 | 送货 | 订单满 S$80.00 免运费',
      },
      ms: {
        bike: 'Ambil sendiri sahaja | Atur dengan penjual',
        sofa: 'Ambil sendiri | Atur dengan penjual | Penghantaran | Caj penghantaran S$50.00',
        poster: 'Penghantaran sahaja | Caj penghantaran S$5.00 · percuma dari S$80.00',
        pot: 'Ambil sendiri | Atur dengan penjual | Penghantaran | Percuma untuk pesanan dari S$80.00',
      },
      id: {
        bike: 'Hanya ambil sendiri | Atur dengan penjual',
        sofa: 'Ambil sendiri | Atur dengan penjual | Pengiriman | Ongkir S$50.00',
        poster: 'Hanya pengiriman | Ongkir S$5.00 · gratis mulai S$80.00',
        pot: 'Ambil sendiri | Atur dengan penjual | Pengiriman | Gratis ongkir untuk pesanan mulai S$80.00',
      },
    };
    for (const [lang, items] of Object.entries(expected)) {
      for (const [id, words] of Object.entries(items)) {
        const page = await open(`/listing/${id}`, { lang, width: 360 });
        await page.getByTestId('open-listing').first().click();
        await page.getByTestId('listing-full').waitFor();
        await page.waitForTimeout(150);
        const all = (await page.getByTestId('listing-full').innerText()).replace(/\s*\n\s*/g, ' | ');
        assert.ok(all.includes(words), `${lang} ${id}: ${all}`);
        await fits(page, `the ${id}'s page, ${lang}`);
        if (id !== 'poster') {
          await page.evaluate((w) => { const box = document.querySelector('[data-full-scroll]'); const el = [...document.querySelectorAll('[data-full-scroll] *')].find((e) => e.children.length === 0 && e.textContent === w); if (box && el) box.scrollTop += el.getBoundingClientRect().top - 220; }, words.split(' | ')[0]);
          await page.waitForTimeout(150);
          await shot(page, `item-${id}-${lang}`);
        }
        await page.context().close();
      }
    }
    passed('The item page’s Deal options are the item’s own: Collection only, Delivery only, or its own charge, in four languages');

    const openItem = async (id, options = {}) => {
      const page = await open(`/store/apptelier?item=${id}`, options);
      await page.getByTestId('item-buyer-bar').waitFor();
      await page.waitForTimeout(200);
      return page;
    };
    const deals = (page) => page.evaluate(() => document.querySelector('[data-testid="item-deals"]')?.innerText.replace(/\s*\n\s*/g, ' | ').trim() ?? null);
    for (const [lang, items] of Object.entries(expected)) {
      for (const [id, words] of Object.entries(items)) {
        const page = await openItem(id, { lang, width: 360 });
        assert.equal(await deals(page), words, `${lang} ${id}, on the store page`);
        await fits(page, `the ${id}'s screen on the store page, ${lang}`);
        assert.ok(await page.getByTestId('item-deals').evaluate((el) => el.scrollWidth <= el.clientWidth), `${lang} ${id}: nothing sticks out of the box`);
        await shot(page, `store-item-${id}-${lang}`);
        await page.context().close();
      }
    }
    passed('The item’s screen on the store page says the same as its Explore page, in four languages');

    // Under the price and above the description, in sight before Buy now without scrolling.
    let page = await openItem('pot', { given: { products: change('pot', { description: 'Versatile Ninja Foodi that pressure cooks, air crisps and grills.' }) } });
    const top = (words) => page.getByText(words, { exact: true }).last().boundingBox();
    const [price, box, about, bar] = [await top('S$100.00'), await page.getByTestId('item-deals').boundingBox(), await top('Versatile Ninja Foodi that pressure cooks, air crisps and grills.'), await page.getByTestId('item-buyer-bar').boundingBox()];
    const priceRow = await page.getByTestId('item-deals').evaluate((el) => el.previousElementSibling.getBoundingClientRect().bottom);
    assert.ok(priceRow <= box.y && box.y + box.height <= about.y && box.y + box.height <= bar.y, JSON.stringify({ price, priceRow, box, about, bar }));
    // Buy now: the checkout has the same ways, and delivery is free, as the screen said.
    await page.getByTestId('item-buyer-bar').getByRole('button', { name: /Buy now/ }).click();
    await page.getByTestId('shop-checkout').waitFor();
    await page.getByTestId('shop-method-delivery').click();
    await page.waitForTimeout(200);
    const seen = await read(page);
    assert.deepEqual([seen.ways, seen.picked, seen.fee, seen.total], [['collection', 'delivery'], 'delivery', 'Delivery | Free', 'S$100.00'], JSON.stringify(seen));
    await page.context().close();
    // The seller's own area, however long, stays inside.
    page = await openItem('bike', { width: 360, given: { selling: { ...SELLING, collection: { ...SELLING.collection, area: 'Woodlands-Ring-Road-next-to-the-community-club-and-the-park' } } } });
    assert.equal(await deals(page), 'Collection only | Woodlands-Ring-Road-next-to-the-community-club-and-the-park');
    assert.ok(await page.getByTestId('item-deals').evaluate((el) => el.scrollWidth <= el.clientWidth), 'a long area wraps');
    await fits(page, 'a long area');
    await page.context().close();
    // Nothing to say: a business (no selling settings), and an item whose way the shop has turned off.
    for (const [what, id, given] of [['a business', 'tee', { selling: null }], ['its way is off', 'poster', { selling: { ...SELLING, delivery: { ...SELLING.delivery, enabled: false } } }]]) {
      page = await openItem(id, { given });
      assert.equal(await deals(page), null, what);
      await page.context().close();
    }
    passed('It’s under the price, in sight before Buy now, and the checkout has the same ways and charge; a business’s items say nothing');
  }

  // ── The seller's side and the checkout's notes, in four languages at 360px ──
  {
    const heads = { en: 'How do buyers get it? *', zh: '买家如何取得这件商品？ *', ms: 'Bagaimana pembeli mendapatkannya? *', id: 'Bagaimana pembeli mendapatkannya? *' };
    const usual = { en: 'S$5.00, free from S$80.00', zh: 'S$5.00，满 S$80.00 免运费', ms: 'S$5.00, percuma mulai S$80.00', id: 'S$5.00, gratis mulai S$80.00' };
    const why = { en: 'is collection only, so this whole order is too.', zh: '只能自取，所以整个订单都要自取。', ms: 'hanya boleh diambil sendiri, jadi seluruh pesanan ini juga begitu.', id: 'hanya bisa diambil sendiri, jadi seluruh pesanan ini juga.' };
    const split = { en: 'so they can’t go in one order', zh: '不能放在同一个订单里', ms: 'tidak boleh dalam satu pesanan', id: 'tidak bisa dalam satu pesanan' };
    const others = { en: 'Other items: S$5.00 (free from S$80.00)', zh: '其他商品: S$5.00 (满 S$80.00 免运费)', ms: 'Item lain: S$5.00 (percuma dari S$80.00)', id: 'Item lain: S$5.00 (gratis mulai S$80.00)' };
    const off = { en: '1 listing is delivery only.', zh: '有 1 件商品只能送货。', ms: '1 produk hanya melalui penghantaran.', id: '1 produk hanya bisa dikirim.' };
    for (const lang of ['en', 'zh', 'ms', 'id']) {
      for (const [state, extra] of [['usual', { deal_methods: null }], ['collect', {}], ['own', { deal_methods: null, delivery_charge: 50 }]]) {
        const page = await open('/edit/bike', { lang, width: 360, given: { seller: true, products: change('bike', extra) } });
        const deal = page.getByTestId('listing-deal');
        await deal.waitFor();
        await page.waitForFunction((words) => document.body.innerText.includes(words), heads[lang]);
        const words = await deal.innerText();
        if (state === 'usual') assert.ok(words.includes(usual[lang]), words);
        assert.equal(await deal.getByRole('checkbox', { checked: true }).count(), state === 'collect' ? 1 : 2);
        await fits(page, `the form (${state}), ${lang}`);
        // Its buttons hold their words on one line, and nothing is cut off.
        const cut = await deal.evaluate((el) => {
          const out = [];
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.textContent.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const button = node.parentElement.closest('button');
            const inside = (button || el).getBoundingClientRect();
            const words = range.getBoundingClientRect();
            if (words.left < inside.left - 1 || words.right > inside.right + 1 || (button && range.getClientRects().length > 1)) out.push(node.textContent);
          }
          return out;
        });
        assert.deepEqual(cut, [], `${lang} ${state}: cut off`);
        await shot(page, `form-${state}-${lang}`, deal.locator('xpath=../..'));
        await page.context().close();
      }
      let page = await open('/settings', { lang, width: 360, given: { seller: true, selling: { ...SELLING, delivery: { ...SELLING.delivery, enabled: false } }, products: change('pot', { deal_methods: null }) } });
      await page.getByTestId('selling-delivery-only').waitFor();
      assert.ok((await page.getByTestId('selling-delivery-only').innerText()).startsWith(off[lang]));
      await fits(page, `Settings › Selling, ${lang}`);
      await shot(page, `settings-${lang}`);
      await page.context().close();
      for (const [name, cart, words] of [['mixed', { bike: 1, pot: 1 }, why[lang]], ['no-shared-way', { bike: 1, poster: 1 }, split[lang]], ['own-charge', { sofa: 2, tee: 1 }, others[lang]]]) {
        page = await checkout(cart, { lang, width: 360 });
        assert.ok((await page.getByTestId('shop-checkout').innerText()).includes(words), `${lang} ${name}: ${await page.getByTestId('shop-checkout').innerText()}`);
        await fits(page, `the checkout (${name}), ${lang}`);
        await shot(page, `checkout-${name}-${lang}`, sheet(page));
        await page.context().close();
      }
    }
    passed('The listing form, Settings › Selling and the checkout’s notes in English, 中文, Malay and Indonesian: nothing wider than a 360px phone or cut off');
  }
  assert.deepEqual(problems, [], 'no errors on any page');
  console.log(`\n${passes} checks passed`);
} finally {
  await browser.close();
  server.close();
}
