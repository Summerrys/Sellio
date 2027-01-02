// The store page in every language it offers (Alvin, 2 Jan 2027: "translate those store page lines into
// Chinese, Malay and Indonesian"): every screen a buyer can reach on a home seller's page, a business's page
// and a table's page, opened in Chrome as a phone with Supabase as a stand-in.
//  - In 中文, where this shop's own words are Chinese too, any English word on a screen is one that was
//    forgotten, whoever adds it and wherever it is. That goes for what a screen reader says as well.
//  - In Malay and Indonesian, which share our alphabet, no English line that has a translation is left.
//  - In English, the lines that used to be English only are as they were.
//  - Nothing is wider than a small phone (360px), in any language.
// That every language has every line, with the same {blanks}: verification/indonesia-phase1.dom.mjs.
// Run: npm run build (for the styles), then
//      node verification/store-language.browser.mjs /tmp/sellio-verification [screenshot folder]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { chromium } = require('playwright');
const shots = process.argv[3] || '';
const app = process.cwd();
if (shots) await mkdir(shots, { recursive: true });
let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };

const PHOTO = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#cbd5e1"/></svg>')}`;
const PAGE = String.raw`
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Storefront from '@/pages/Storefront';
import IslandToaster from '@/components/ui-custom/IslandToaster';
import { __DICTIONARY } from '@/lib/LanguageContext';
import { __SHOP_TEXT, __BUYER_STATUS } from '@/lib/shopSelling';

window.__words = [__DICTIONARY, __SHOP_TEXT, __BUYER_STATUS];

const setup = window.__setup;
const calls = window.__calls = [];
const result = (data, error = null) => { const p = Promise.resolve({ data, error }); return Object.assign(p, { maybeSingle: () => p, single: () => p }); };
const table = (name) => {
  const q = { where: {} };
  for (const k of ['order', 'limit', 'in', 'or', 'not', 'ilike', 'gte', 'select']) q[k] = () => q;
  q.eq = (field, value) => { q.where[field] = value; return q; };
  const rows = () => setup[name] || [];
  q.maybeSingle = () => Promise.resolve({ data: name === 'storefront_configs' ? setup.look : null, error: null });
  q.single = q.maybeSingle;
  q.then = (resolve, reject) => Promise.resolve({ data: rows(), error: null }).then(resolve, reject);
  return q;
};
const session = setup.signedOut ? null : { user: { id: 'u1', email: 'buyer@example.com' } };
window.__client = {
  rpc: (name, args) => {
    calls.push([name, args]);
    const refuse = setup.refuse?.[name];
    if (refuse) return result(null, refuse);
    return result(name in setup.rpc ? setup.rpc[name] : null);
  },
  from: table,
  functions: { invoke: async (name) => { calls.push([name]); return { data: name === 'menuAssistant' ? setup.assistant : null, error: name === 'menuAssistant' && !setup.assistant ? { message: 'down' } : null }; } },
  storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }), createSignedUrls: async () => ({ data: [], error: null }) }) },
  channel() { const ch = { on() { return ch; }, subscribe() { return ch; }, unsubscribe() {} }; return ch; }, removeChannel() {},
  auth: { getSession: async () => ({ data: { session } }), getUser: async () => ({ data: session || { user: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
};
createRoot(document.getElementById('root')).render(
  <QueryClientProvider client={new QueryClient()}>
    <BrowserRouter>
      <Routes>
        <Route path="/store/:tenantSlug" element={<Storefront />} />
        <Route path="/order/:tenantSlug/:tableId" element={<Storefront />} />
        <Route path="*" element={<p id="elsewhere" />} />
      </Routes>
    </BrowserRouter>
    <IslandToaster />
  </QueryClientProvider>,
);
`;
// What pops up is kept as it's asked for: some of it goes with the page ("Please sign in …").
const POP_UPS = `
import { toast as real } from 'sonner';
export { Toaster } from 'sonner';
const keep = (text) => sessionStorage.setItem('toasts', JSON.stringify([...new Set([...JSON.parse(sessionStorage.getItem('toasts') || '[]'), String(text)])]));
const kept = (show) => (text, options) => { keep(text); return show(text, options); };
export const toast = Object.assign(kept(real), real, Object.fromEntries(['success', 'error', 'info', 'warning', 'message'].map((kind) => [kind, kept(real[kind])])));
`;
const stubs = [
  [/(^|\/)supabaseClient(\.js)?$/, `export const getSupabase = async () => window.__client; export const SUPABASE_URL = 'https://project.example.invalid'; export const supabase = window.__client;`],
  [/tenant\/TenantContext$/, `import { createContext } from 'react'; export const useTenant = () => ({ tenant: null, tenantId: null, user: null, hasPermission: () => true }); export default createContext(null);`],
  [/lib\/AppUserContext$/, `export const useAppUser = () => ({ appUser: null }); export const cookieUtils = { clear() {}, get() { return null; }, set() {} };`],
  [/^@\/lib\/db$/, `export default { entities: { Product: {} } };`],
  [/ui-custom\/AddressMap$/, 'export default function AddressMap() { return null; }'],
];
const built = await build({
  stdin: { contents: PAGE, resolveDir: app, loader: 'jsx' }, write: false, bundle: true, format: 'esm', jsx: 'automatic', alias: { '@': path.join(app, 'src') }, nodePaths: [path.join(app, 'node_modules')],
  loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl', '.mp3': 'dataurl' }, define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  plugins: [{ name: 'stand-ins', setup(b) {
    stubs.forEach(([filter], i) => b.onResolve({ filter }, () => ({ path: String(i), namespace: 'stub' })));
    b.onResolve({ filter: /^sonner$/ }, (args) => (args.namespace === 'pop-ups' ? null : { path: 'kept', namespace: 'pop-ups' }));
    b.onLoad({ filter: /.*/, namespace: 'pop-ups' }, () => ({ loader: 'js', resolveDir: app, contents: POP_UPS }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ loader: 'jsx', resolveDir: app, contents: stubs[Number(args.path)][1] }));
    // The dictionaries are the modules' own; the test reads them as they are.
    for (const [filter, also] of [[/src\/lib\/LanguageContext\.jsx$/, 'DICTIONARY as __DICTIONARY'], [/src\/lib\/shopSelling\.js$/, 'SHOP_TEXT as __SHOP_TEXT, BUYER_STATUS as __BUYER_STATUS']]) {
      b.onLoad({ filter }, async (args) => ({ loader: 'jsx', resolveDir: path.dirname(args.path), contents: `${await readFile(args.path, 'utf8')}\nexport { ${also} };\n` }));
    }
  } }],
});
const js = built.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const appHtml = await readFile(path.join(app, 'dist/app.html'), 'utf8');
const css = (await Promise.all([...appHtml.matchAll(/href="\/(assets\/[^"]+\.css)"/g)].map((m) => readFile(path.join(app, 'dist', m[1]), 'utf8')))).join('\n').replace(/<\/style/gi, '<\\/style');
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><style>body{margin:0;font-family:Inter,system-ui,sans-serif}</style></head><body><div id="root"></div><script type="module">${js}</script></body></html>`;

// ── The shops: what they wrote themselves is Chinese, so English on a screen is the page's own ──
const item = (id, name, price, extra = {}) => ({ id, name, price, image_url: PHOTO, images: [], category_id: 'c1', is_active: true, variants: [], tags: [], explore_kind: 'goods', description: null, deal_methods: null, delivery_charge: null, compare_at_price: null, track_inventory: false, stock_quantity: 0, low_stock_threshold: 5, is_featured: false, ...extra });
const SAMPLE = PHOTO.replace('cbd5e1', 'fde68a');
const PRODUCTS = [
  item('rice', '海南鸡饭', 6.5, { is_featured: true, description: '香滑鸡肉配油饭', compare_at_price: 8 }),
  item('tea', '奶茶', 3, { variants: [{ name: '大小', type: 'size', options: [{ label: '大', price_modifier: 1 }, { label: '小', price_modifier: 0 }] }, { name: '', type: 'addon', options: [{ label: '珍珠', price_modifier: 0.5 }] }, { name: '', type: 'sugar', options: [{ label: '少糖', price_modifier: 0 }] }] }),
  item('cake', '蛋糕', 90, { track_inventory: true, stock_quantity: 2 }),
  item('gone', '月饼', 20, { track_inventory: true, stock_quantity: 0 }),
  item('soup', '例汤', 4, { image_url: SAMPLE, image_credits: { [SAMPLE]: { name: '王小明', profile: 'https://pixabay.com/users/1', source: 'pixabay' } } }),
];
const CATEGORIES = [{ id: 'c1', name: '招牌', slug: 'main', sort_order: 0 }, { id: 'c2', name: '饮料', slug: 'drinks', sort_order: 1 }];
const SELLING = { collection: { enabled: true, area: null, notes: null }, delivery: { enabled: true, fee_mode: 'extra', fee: 5, free_above: 80, areas: '全岛', notes: null }, preorder: { enabled: true, min_days: 1, earliest: '2027-01-03', latest: '2027-03-03' }, today: '2027-01-02' };
const LOOK = { banner_bg_color: '#7c3aed', product_layout: 'grid', show_featured: true, show_stock_badge: true, show_category_tabs: true, show_product_description: true, featured_section_title: '', banner_headline: '', banner_tagline: '' };
const SHOP = { id: 't1', name: '小陈厨房', slug: 'xiaochen', currency: 'SGD', country: 'Singapore', seller_type: 'individual', industry: 'f&b', is_available: true, address: '', phone: '+6591234567', settings: { branch_name: '淡滨尼' }, chat_enabled: false, payment_qr_url: PHOTO, payment_qr_label: '', payment_reference: '' };
const CAFE = { ...SHOP, seller_type: 'merchant', chat_enabled: true };
const order = (id, status, extra = {}) => ({ id, order_number: `ORD-${id}`, status, total_amount: 11.5, subtotal: 6.5, items: [{ name: '海南鸡饭', quantity: 1, price: 6.5, notes: '不要葱' }], notes: '谢谢', payment_status: 'unpaid', created_date: new Date(Date.now() - 86400000).toISOString(), updated_date: new Date(Date.now() - 86400000).toISOString(), ...extra });
const SHOP_ORDERS = ['pending', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled'].map((s, i) => order(`10${i}`, s, { type: 'takeaway', fulfilment: { method: i % 2 ? 'delivery' : 'collection', name: '陈大明', phone: '+6591234567', fee: 5, date: '2027-01-05', area: '淡滨尼', address: i % 2 ? '淡滨尼 1 街' : null, collection_address: '淡滨尼 2 街' } }));
const CAFE_ORDERS = ['pending', 'confirmed', 'preparing', 'ready', 'served', 'completed', 'cancelled'].map((s, i) => order(`20${i}`, s, { type: 'dine_in' }));
const RPC = { get_storefront_tenant: SHOP, get_shop_selling: SELLING, shop_rating_summary: [{ tenant_id: 't1', rating: 4.8, rating_count: 12 }], shop_rating_overview: { rating: 4.8, rating_count: 12, last_7_days: 3, shown: true, stars_5: 8, stars_4: 3, stars_3: 1, stars_2: 0, stars_1: 0 },
  shop_rating_comments: [{ id: 'r1', stars: 5, note: '很好吃', rater_name: '林', posted_at: '2026-11-01T00:00:00Z', edited: true, mine: false }], my_order_ratings_v2: [], listing_likes_for: PRODUCTS.map((p) => ({ product_id: p.id, likes: 3, liked: false, own: false })),
  get_shop_orders_v2: SHOP_ORDERS, get_shop_orders: SHOP_ORDERS, get_storefront_orders_v2: CAFE_ORDERS, get_storefront_orders: CAFE_ORDERS, place_shop_order: SHOP_ORDERS[1], place_order_once: CAFE_ORDERS[0], open_table_session: { id: 'tb4', name: '4 号桌' }, my_handover: null };
const home = (extra = {}, rpc = {}) => ({ look: LOOK, products: PRODUCTS, categories: CATEGORIES, business_hours: [], ...extra, rpc: { ...RPC, ...rpc } });
const cafe = (extra = {}, rpc = {}) => home(extra, { get_storefront_tenant: CAFE, get_shop_selling: null, ...rpc });
const CHECKOUT = /^(Proceed to checkout|前往结账|Teruskan ke pembayaran|Lanjut ke checkout)$/;
// With no finished order: the menu assistant waits while "How was your order?" shows.
const helped = (assistant = null) => cafe({ assistant }, { get_storefront_orders_v2: [], get_storefront_orders: [] });
// Closed now, whatever the hour: every posted day shut but those before and after today.
const today = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date(Date.now() + 8 * 3600000).getUTCDay()];
const closedToday = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day_of_week) => ({ day_of_week, open_time: '09:00', close_time: '17:30', is_closed: day_of_week === today }));
const shutAllWeek = closedToday.map((h) => ({ ...h, is_closed: true }));

const server = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html); });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' }); }
const errors = [];
async function open(url, lang, setup, { cart = null, width = 360 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-SG', timezoneId: 'Asia/Singapore' });
  await context.route('**/*', (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
  const lines = cart && Object.entries(cart).map(([id, quantity]) => { const p = PRODUCTS.find((x) => x.id === id); return { key: id, product_id: id, name: p.name, price: p.price, image_url: p.image_url, quantity, variant: null, notes: null }; });
  await context.addInitScript(({ setup, lines, lang }) => {
    window.__setup = setup;
    if (sessionStorage.getItem('begun')) return;
    sessionStorage.setItem('begun', '1');
    localStorage.setItem('sellio_storefront_lang', lang);
    localStorage.setItem('sellio_buyer_details', JSON.stringify({ name: '陈大明', phone: '9123 4567', method: 'delivery', address: '淡滨尼 1 街' }));
    for (const key of ['sf_session_orders_xiaochen_notab', 'sf_session_orders_xiaochen_tb4']) localStorage.setItem(key, JSON.stringify(['x']));
    if (lines) for (const key of ['sf_cart_xiaochen', 'sf_table_cart_xiaochen_tb4', 'sf_staff_cart_xiaochen']) localStorage.setItem(key, JSON.stringify(lines));
  }, { setup, lines, lang });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(`${url} ${lang}: ${error.message}`));
  await page.goto(`${base}${url}`);
  await page.waitForTimeout(450);
  return page;
}
// Every word on the screen, and those read out instead of shown. (Not the pop-ups' box and its ×: they're
// the whole app's, and named in the app's language.)
const words = (page) => page.evaluate(() => {
  const out = new Set();
  const seen = (el) => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden') return false; } return true; };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) { const text = n.textContent.replace(/\s+/g, ' ').trim(); if (text && !/^(SCRIPT|STYLE)$/.test(n.parentElement.tagName) && seen(n.parentElement)) out.add(text); }
  for (const text of JSON.parse(sessionStorage.getItem('toasts') || '[]')) out.add(text);
  for (const el of document.querySelectorAll('[aria-label], [alt], [placeholder], [title]')) if (seen(el) && !el.querySelector('[data-sonner-toaster]') && !el.closest('section[aria-live]')) for (const a of ['aria-label', 'alt', 'placeholder', 'title']) { const v = el.getAttribute(a); if (v && v.trim()) out.add(`[${a}] ${v.replace(/\s+/g, ' ').trim()}`); }
  return [...out];
});
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// ── Every screen: how to get to it, and the lines it has in English ──
const orders = (page) => page.locator('[data-testid="store-header-pill"] button').nth(1).click();
const ratings = (page) => page.locator('h1 + button').click();
const cart = (page) => page.getByTestId('store-cart-badge').click({ force: true });
const star = (page) => page.locator('[role="region"] button').nth(4).click(); // four stars, in "How was your order?"
const place = (page) => page.locator('button', { hasText: 'S$13.00' }).last().click();
const placed = (page) => page.getByTestId('placed-order-number').waitFor();
const below = (page) => page.locator('#item-special-request').scrollIntoViewIfNeeded();
const assistant = (page) => page.locator('img[src*="Logo_AISellio_Assistant"]').first().click({ force: true });
const ask = (words) => async (page) => { await assistant(page); await page.locator('input[type="text"]').last().fill(words); await page.keyboard.press('Enter'); };
const noDates = { get_shop_selling: { ...SELLING, preorder: { enabled: false, min_days: 1 } } };
const FULL = { place_order_once: { message: 'Order limit reached', code: 'P0001' } };
const RATED = { order_id: '104', stars: 4, note: null, first: true };
const SCREENS = {
  'home: the page': { setup: home(), en: ['Powered by Sellio', 'How was your order #ORD-104?', 'Not now', '[aria-label] Rated 4.8 out of 5 by 12 buyers. See the ratings', '[aria-label] 淡滨尼, open in Maps', '[aria-label] Back', 'Sample photo'] },
  'home: the ratings': { setup: home(), go: ratings, en: ['12 ratings', 'What buyers say', 'Nov 2026 · edited', 'Report'] },
  'home: reporting a rating': { setup: home(), go: async (page) => { await ratings(page); await page.getByTestId('report-comment').click(); }, en: ['Report this comment', 'Send report'] },
  'home: rating an order': { setup: home(), go: star, en: ['Rate 小陈厨房', 'Your comment', 'Post rating'] },
  'home: an order rated': { setup: home({}, { rate_order_v3: RATED }), go: async (page) => { await star(page); await page.locator('#rate-note ~ button').last().click(); }, en: ['Thanks for rating!'] },
  'home: an order’s rating changed': { setup: home({}, { rate_order_v3: { ...RATED, first: false } }), go: async (page) => { await star(page); await page.locator('#rate-note ~ button').last().click(); }, en: ['Rating updated'] },
  'home: an item with options': { url: '/store/xiaochen?item=tea', setup: home(), go: below, en: ['Add-ons', 'Options', '[aria-label] Close'] },
  'home: an item with few left': { url: '/store/xiaochen?item=cake', setup: home(), go: below },
  'home: a sold out item': { url: '/store/xiaochen?item=gone', setup: home() },
  'home: a sample photo': { url: '/store/xiaochen?item=soup', setup: home(), en: ['Sample photo', 'Sample photo · Photo by 王小明 on Pixabay'] },
  'home: an item’s photo, full screen': { url: '/store/xiaochen?item=rice', setup: home(), go: (page) => page.locator('.sellio-photo[style*="zoom"], div[style*="zoom-in"]').first().click(), en: ['[aria-label] Close photo'] },
  'home: a like that didn’t work': { url: '/store/xiaochen?item=rice', setup: home({ refuse: { set_listing_like: { message: 'fetch failed' } } }), go: (page) => page.getByTestId('item-buyer-bar').getByRole('button').first().click(), en: ['Couldn’t update your like. Check your connection and try again.'] },
  'home: liked too much today': { url: '/store/xiaochen?item=rice', setup: home({ refuse: { set_listing_like: { message: "You've liked a lot today. Try again tomorrow.", hint: 'rate_limited' } } }), go: (page) => page.getByTestId('item-buyer-bar').getByRole('button').first().click(), en: ["You've liked a lot today. Try again tomorrow."] },
  'home: the cart': { setup: home(), cart: { rice: 1, cake: 1 }, go: cart },
  'home: signed out at the checkout': { setup: home({ signedOut: true }), cart: { rice: 1 }, go: async (page) => { await cart(page); await page.waitForTimeout(300); await page.locator('button').filter({ hasText: CHECKOUT }).last().click(); await page.waitForURL('**/Auth'); }, en: ['Please sign in to place your order.'] },
  'home: the checkout, for delivery': { url: '/store/xiaochen?buy=1', setup: home(), cart: { rice: 1 }, en: ['Confirm order', 'Pre-order: choose a date from Sun, 3 Jan'] },
  'home: the checkout, with something missing': { url: '/store/xiaochen?buy=1', setup: home(), cart: { cake: 1 }, go: async (page) => { await page.getByTestId('shop-method-collection').click(); await page.locator('#shop-name').fill(''); await page.locator('#shop-phone').fill('1'); await page.getByTestId('shop-place-order').click(); } },
  'home: order placed': { url: '/store/xiaochen?buy=1', setup: home({}, noDates), cart: { rice: 1 }, go: async (page) => { await page.getByTestId('shop-place-order').click(); await placed(page); }, en: ['[alt] Payment QR Code'] },
  'home: your orders': { setup: home(), go: orders, en: ['How was your order?', '[aria-label] Rate 4 stars'] },
  'home: an order’s payment QR': { setup: home(), go: async (page) => { await orders(page); await page.getByTestId('shop-history-order').first().locator('button').first().click(); }, en: ['[alt] Payment QR'] },
  'home: your orders, rated': { setup: home({}, { my_order_ratings_v2: [{ order_id: '104', stars: 4, note: null, can_change: true }] }), go: orders, en: ['You rated', 'Change'] },
  'home: closed today': { setup: home({ business_hours: closedToday }), en: [/^Open (Mon|Tue).* 9AM – 5:30PM/] },
  'home: the cart while closed': { url: '/store/xiaochen?buy=1', setup: home({ business_hours: shutAllWeek }), cart: { rice: 1 }, en: ['Closed all week', '🔒 Store is closed'] },
  'home: nothing for sale': { setup: home({ products: [], categories: [] }), en: ['No products found'] },
  'home: no such shop': { setup: home({}, { get_storefront_tenant: null }), en: ['Store not found', "The store you're looking for doesn't exist."] },
  'home: a shop that’s paused': { setup: home({}, { get_storefront_tenant: { ...SHOP, is_available: false } }) },
  'business: the page, in lists': { setup: cafe({ look: { ...LOOK, product_layout: 'split' } }), en: ['★ Featured'] },
  'business: an item': { url: '/store/xiaochen?item=tea', setup: cafe(), go: below },
  'business: the checkout': { url: '/store/xiaochen?buy=1', setup: cafe(), cart: { rice: 2 }, en: ['Confirm order', 'Notes (optional)', '[placeholder] Any special requests?'] },
  'business: order placed': { url: '/store/xiaochen?buy=1', setup: cafe(), cart: { rice: 2 }, go: async (page) => { await place(page); await placed(page); }, en: ['[alt] Payment QR Code'] },
  'business: your orders': { setup: cafe(), go: orders },
  'business: past the month’s orders': { url: '/store/xiaochen?buy=1', setup: cafe({ refuse: FULL }), cart: { rice: 2 }, go: place, en: ['Online Ordering Unavailable', "We're unable to process online orders right now. Please approach one of our staff to place your order.", 'Got it'] },
  'staff: past the month’s orders': { url: '/store/xiaochen?staff=true&buy=1', setup: cafe({ refuse: FULL }), cart: { rice: 2 }, go: place, en: ['This store has reached its monthly order limit. Please contact your Manager to upgrade the plan.'] },
  'table: the page': { url: '/order/xiaochen/tb4', setup: cafe() },
  'table: order placed': { url: '/order/xiaochen/tb4', setup: cafe(), cart: { rice: 2 }, go: async (page) => { await cart(page); await page.waitForTimeout(300); await page.locator('button').filter({ hasText: CHECKOUT }).last().click(); await page.waitForTimeout(300); await place(page); await placed(page); } },
  'assistant: hello': { setup: helped(), go: assistant, en: ["Hi! 👋 I'm your menu assistant. Tell me what you'd like to order, or ask me what's good today!", "What's featured today? ⭐", "What's on sale? 🏷️", 'Surprise me! 🎲', 'Menu Assistant', 'Ask me or just tell me what you want'] },
  'assistant: an item added': { setup: helped({ text: '好的！', recommendedProductIds: ['rice'], cartActions: [{ productId: 'rice', quantity: 2 }], cartUpdates: [] }), go: ask('两份鸡饭'), en: ['Added 2x 海南鸡饭 to cart!', 'Added to cart', 'tap for details'] },
  'assistant: the cart changed': { setup: helped({ text: '好的！', recommendedProductIds: [], cartActions: [], cartUpdates: [{ key: 'rice', quantity: 0 }, { key: 'cake', quantity: 2 }] }), cart: { rice: 1, cake: 1 }, go: ask('不要鸡饭'), en: ['Cart updated: removed 海南鸡饭, 蛋糕 × 2', 'Cart updated'] },
  'assistant: in trouble': { setup: helped(), go: ask('两份鸡饭'), en: ["Sorry, I'm having trouble right now. Please ask our staff!"] },
};

// ── What counts as a word left behind ──
// 中文: any word in our alphabet, but for names and codes that are the same in every language.
const NAMES = [/Sellio/g, /Pixabay/g, /S\$[\d.,]+/g, /ORD-\d+/g, /WhatsApp/g, /\bEN\b/g];
const plain = (text) => NAMES.reduce((rest, name) => rest.replace(name, ''), text.replace(/^\[[\w-]+\] /, ''));
const inEnglish = (text) => /[A-Za-z]{2,}/.test(plain(text));
// Malay and Indonesian: an English line of the page's (or of the app's, for what the two share) that is written
// another way in that language.
const APP = Object.fromEntries(await Promise.all(['ms', 'id'].map(async (lang) => [lang, Object.assign({}, ...await Promise.all(['signup', 'shop', 'explore'].map(async (group) => JSON.parse(await readFile(path.join(app, `src/locales/${lang}/${group}.json`), 'utf8')))))])));
const pattern = (line) => new RegExp(`^${line.split(/\{\w+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`);
const flat = (words, out = {}, at = '') => { for (const [key, value] of Object.entries(words || {})) { if (typeof value === 'string') out[`${at}${key}`] = value; else flat(value, out, `${at}${key}.`); } return out; };
function leftBehind(lang, dictionaries) {
  const lines = new Set();
  for (const all of dictionaries) { const en = flat(all.en); const own = flat(all[lang]); for (const key of Object.keys(en)) if (own[key] !== en[key]) lines.add(en[key]); }
  for (const [phrase, own] of Object.entries(APP[lang])) if (own !== phrase && /[a-z] [a-z]/i.test(phrase)) lines.add(phrase);
  const own = new Set([...dictionaries.flatMap((all) => Object.values(flat(all[lang]))), ...Object.values(APP[lang])]);
  // A line with nothing but blanks and marks matches everything; one that's also a line of that language is theirs.
  const patterns = [...lines].filter((line) => /[a-z]{2,}/i.test(line.replace(/\{\w+\}/g, '')) && !own.has(line)).map(pattern);
  return (text) => patterns.some((p) => p.test(text.replace(/^\[[\w-]+\] /, '').replace(/^(★|🔒|·) /, '')));
}

const problems = [];
const seenIn = {};
async function everyScreen(lang) {
  seenIn[lang] = {};
  for (const [name, { url = '/store/xiaochen', setup, cart: lines, go, en = [] }] of Object.entries(SCREENS)) {
    const page = await open(url, lang, setup, { cart: lines });
    try { await go?.(page); } catch (error) { problems.push(`${lang}, ${name}: couldn’t get there: ${String(error.message).split('\n')[0]}`); }
    await page.waitForTimeout(500);
    const said = await words(page);
    seenIn[lang][name] = said;
    if (!said.length) problems.push(`${lang}, ${name}: nothing on the screen`);
    if (lang === 'zh') for (const text of said.filter(inEnglish)) problems.push(`zh, ${name}: ${text}`);
    if (lang === 'ms' || lang === 'id') { const left = leftBehind(lang, await page.evaluate(() => window.__words)); for (const text of said.filter(left)) problems.push(`${lang}, ${name}: ${text}`); }
    // A line can be in pieces (a name in colour): the screen's text in one is read too.
    const whole = lang === 'en' ? await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')) : '';
    if (lang === 'en') for (const line of en) if (!(line instanceof RegExp ? said.some((text) => line.test(text)) : said.includes(line) || whole.includes(line))) problems.push(`en, ${name}: not “${line}”`);
    const over = await wide(page);
    if (over > 0) problems.push(`${lang}, ${name}: ${over}px wider than the screen`);
    if (shots) await page.screenshot({ path: path.join(shots, `${lang}-${name.replace(/[^a-z]+/gi, '-').replace(/-$/, '')}.png`) });
    await page.context().close();
  }
}
try {
  const languages = (process.env.LANGUAGES || 'en,zh,ms,id').split(',');
  await Promise.all(languages.map(everyScreen));
  if (shots) await writeFile(path.join(shots, 'words.json'), JSON.stringify(seenIn, null, 1));
  assert.deepEqual([...new Set(problems)], [], 'every screen in its language');
  const count = Object.keys(SCREENS).length;
  if (languages.includes('zh')) passed(`${count} screens in 中文 have no English`);
  if (languages.includes('ms') && languages.includes('id')) passed(`${count} screens in Malay and Indonesian have no line left in English`);
  if (languages.includes('en')) passed(`${count} screens in English say what they said`);
  assert.deepEqual(errors, [], 'no errors on any page');
  passed('no screen is wider than a small phone, and none has an error');
} finally {
  await browser.close();
  server.close();
}
console.log(`\n${passes} checks passed`);
