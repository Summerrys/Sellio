// A business's navigation on a phone (Alvin, 30 Nov 2026), real Chromium as a 360 px phone with the
// app's built styles, the real Layout around the shop's pages and the real Explore pages, with a
// café's stand-in data (Kopi Corner, a business):
//  - the bottom bar is a home seller's: Home · Products · Counter · Chat · Me (Home the house icon
//    again, 30 Nov 2026, not the Sellio logo),
//    Chat with its unread count; no chat button at the top any more;
//  - the shop's own header (Products, Orders) is Explore's 48px row: the bell on one spot everywhere;
//  - Orders is a tab on the right edge with the count of new orders: on Explore, Products, Chat and
//    Me, not on Orders; dragged it stays between the header and the bottom bar, the phone remembers
//    where, a tap opens Orders, and it steps aside while products are being selected;
//  - scrolled down Explore, Home turns into a rocket; a tap takes the page back to the top.
// Screenshots go to SHOTS (a folder), when it is set; SCENES=a,b (scene names) renders only those.
// Run: npm run build (for the styles), then
//      node verification/merchant-nav.browser.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const taskRoot = process.argv[2] || '/tmp/sellio-verification';
const require = createRequire(path.join(taskRoot, 'package.json'));
const { chromium } = require('playwright');
const app = process.cwd();
const shots = process.env.SHOTS || '';
if (shots) await mkdir(shots, { recursive: true });

const assets = path.join(app, 'dist', 'assets');
const cssName = (await readdir(assets).catch(() => [])).find((file) => /^index-.*\.css$/.test(file));
if (!cssName) throw new Error('No built styles: run npm run build first (dist/assets/index-*.css).');
const css = await readFile(path.join(assets, cssName), 'utf8');
const logo = await readFile(path.join(app, 'public/branding/sellio-logo.webp'));
const sign = await readFile(path.join(app, 'public/branding/sellio-logo-sign.webp'));

// ── Stand-ins: the database, the signed-in owner and their café ─────────────────────────────
const data = `
  export const at = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  export const photo = (a, b, c) => 'data:image/svg+xml,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><defs><linearGradient id='g' x2='1' y2='1'><stop offset='0' stop-color='" + a + "'/><stop offset='1' stop-color='" + b + "'/></linearGradient></defs><rect width='100' height='100' fill='url(#g)'/><circle cx='50' cy='56' r='25' fill='" + c + "'/><ellipse cx='50' cy='44' rx='17' ry='9' fill='#fff' opacity='.55'/></svg>");
  export const colours = [['#fde7d3', '#f7c39e', '#c2410c'], ['#e3f3d8', '#c4e3ae', '#3f6212'], ['#fce7f3', '#f3c9e2', '#be185d'], ['#e0f2fe', '#b6e1fb', '#0369a1']];
  export const pic = (i) => photo(...colours[i % 4]);
`;
const mocks = {
  data,
  supabase: `
    import { at, pic } from 'mock-data';
    export const SUPABASE_URL = 'https://x.invalid';
    const shops = [['Pandan & Co.', 'SGD'], ['Bake Habit', 'SGD'], ['Kuih Mak Teh', 'MYR']];
    const names = ['Pandan chiffon cake', 'Burnt Basque cheesecake', 'Kuih lapis', 'Chocolate lava cake', 'Glass cake stand', 'Ondeh ondeh',
      'Rainbow cake slice', 'Butter cookies', 'Kuih seri muka', 'Banana loaf', 'Lemon tart', 'Brownies'];
    const feed = names.map((name, i) => ({ product_id: 'p' + i, product_name: name, price: 6 + i, currency: shops[i % 3][1], listed_at: at(i + 1),
      image_url: pic(i), shop_id: 's' + (i % 3), shop_name: shops[i % 3][0], shop_slug: 's' + (i % 3), shop_type: i % 3 ? 'individual' : 'merchant' }));
    const shopRows = shops.map(([name, currency], i) => ({ shop_id: 's' + i, shop_name: name, shop_slug: 's' + i, item_count: 3 + i * 3, currency,
      shop_type: i ? 'individual' : 'merchant', picks: feed.filter((r) => r.shop_id === 's' + i).slice(0, 3).map((r, k) => ({ id: r.product_id, name: r.product_name, price: r.price, image_url: pic(i + k) })) }));
    const menu = [['Kopi O', 1.8, 'drinks'], ['Teh tarik', 2.2, 'drinks'], ['Iced Milo', 2.8, 'drinks'], ['Kaya toast set', 5.5, 'food'], ['Nasi lemak', 6.9, 'food'], ['Curry puff', 1.9, 'food']]
      .map(([name, price, category_id], i) => ({ id: 'k' + i, tenant_id: 't2', name, price, compare_at_price: null, image_url: pic(i + 1), is_active: true,
        track_inventory: false, stock_quantity: null, category_id, sort_order: i + 1, created_date: at(i * 30 + 5), description: '' }));
    const line = (name, quantity, price) => ({ product_id: name, name, product_name: name, quantity, price, unit_price: price, total: quantity * price });
    const orders = [
      ['pending', 'takeaway', 0.05, [line('Kopi O', 2, 1.8), line('Kaya toast set', 1, 5.5)], 'Mei'],
      ['pending', 'dine_in', 0.12, [line('Nasi lemak', 2, 6.9)], null, 'T4'],
      ['pending', 'takeaway', 0.2, [line('Teh tarik', 1, 2.2), line('Curry puff', 3, 1.9)], 'Arun'],
      ['preparing', 'dine_in', 0.4, [line('Iced Milo', 2, 2.8)], null, 'T2'],
      ['ready', 'takeaway', 0.7, [line('Kaya toast set', 2, 5.5)], 'Siti'],
      ['completed', 'dine_in', 3, [line('Kopi O', 1, 1.8)], null, 'T1'],
    ].map(([status, type, h, items, customer, table], i) => ({ id: 'o' + i, tenant_id: 't2', order_number: String(1042 - i), status, type, created_date: at(h), updated_date: at(h),
      items, subtotal: items.reduce((s, l) => s + l.total, 0), tax_amount: 0, discount_amount: 0, total_amount: items.reduce((s, l) => s + l.total, 0),
      payment_status: status === 'completed' ? 'paid' : 'pending', payment_method: 'cash', customer_name: customer, table_name: table || null, table_id: table || null,
      is_deleted: false, deleted_at: null, buyer_id: null, fulfilment: null, notes: '' }));
    const tables = {
      products: menu, categories: [{ id: 'drinks', name: 'Drinks', sort_order: 1, tenant_id: 't2' }, { id: 'food', name: 'Food', sort_order: 2, tenant_id: 't2' }],
      orders, tenants: [{ id: 't2', name: 'Kopi Corner', slug: 'kopi-corner', seller_type: 'merchant', currency: 'SGD' }],
    };
    const chats = [
      { id: 'c1', box: 'selling', buyer_name: 'Jason Lim', product_name: 'Kaya toast set', product_image_url: pic(1), last_message_preview: 'Do you deliver to Tampines?', last_message_at: at(0.15), unread: 1, online: true },
      { id: 'c2', box: 'buying', shop_name: 'Bake Habit', product_name: 'Glass cake stand', product_image_url: pic(3), last_message_preview: 'Yes, it’s still available!', last_message_at: at(1.2), unread: 1 },
      { id: 'c3', box: 'selling', buyer_name: 'Aisha', product_name: 'Nasi lemak', product_image_url: pic(2), last_message_preview: 'Thank you! See you tomorrow', from_me: true, last_message_at: at(26), unread: 0 },
    ];
    const answers = {
      explore_feed: (a) => feed.slice(a.p_offset || 0, (a.p_offset || 0) + (a.p_limit || 24)),
      explore_search: (a) => feed.map((r) => ({ ...r, total_count: feed.length })).slice(a.p_offset || 0, (a.p_offset || 0) + (a.p_limit || 24)),
      explore_shops: () => shopRows,
      explore_suggest: () => ({ suggestion: null, popular: [] }),
      chat_unread: () => ({ buying: 1, selling: 1, by_tenant: { t2: 1 }, archived: { buying: { chats: 0, unread: 0 }, selling: { chats: 0, unread: 0 }, by_tenant: {} } }),
      chat_list: (a) => (a.p_archived ? [] : chats).filter((c) => a.p_box === 'all' || c.box === a.p_box),
      my_purchase_summary: () => [{ ongoing: 0, total: 2 }],
      am_i_moderator: () => false,
      am_i_sellio_admin: () => false,
      shop_rating_overview: () => [{ rating: 4.7, rating_count: 31, last_7_days: 3 }],
      referral_overview: () => ({ code: 'KOPICORNER', invited: { waiting: 0, sellers: 0, businesses: 1 } }),
      my_liked_listings: () => [],
      my_profile_photo: () => null,
    };
    // A query: eq() filters apply; count with head: true gives the number of rows.
    const query = (table) => {
      let single = false;
      let head = false;
      const filters = [];
      const rows = () => (tables[table] || []).filter((row) => filters.every(([c, v]) => !(c in row) || row[c] === v));
      const chain = new Proxy({}, { get(_, key) {
        if (key === 'then') return (ok, no) => Promise.resolve(single ? { data: rows()[0] || null, error: null } : { data: head ? null : rows(), error: null, count: rows().length }).then(ok, no);
        if (key === 'single' || key === 'maybeSingle') return () => { single = true; return chain; };
        if (key === 'select') return (_cols, options) => { if (options && options.head) head = true; return chain; };
        if (key === 'eq') return (c, v) => { filters.push([c, v]); return chain; };
        return () => chain;
      } });
      return chain;
    };
    const channel = { on() { return channel; }, subscribe() { return channel; }, unsubscribe() {}, send() {} };
    const session = { user: { id: 'u2', email: 'daniel@example.com' }, access_token: 'x' };
    const client = {
      rpc: async (name, args = {}) => ({ data: answers[name] ? answers[name](args) : null, error: null }),
      from: query,
      auth: { getSession: async () => ({ data: { session } }), getUser: async () => ({ data: { user: session.user } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({}) },
      storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
      channel: () => channel, removeChannel() {},
    };
    export const getSupabase = async () => client;
    export const supabase = client;`,
  appUser: `
    import React from 'react';
    const appUser = { id: 'u2', tenant_id: 't2', full_name: 'Daniel Ong', email: 'daniel@example.com', role: 'user' };
    const AppUserContext = React.createContext(null);
    export const useAppUser = () => ({ appUser, clearAppUser() {} });
    export function AppUserProvider({ children }) { return children; }
    export default AppUserContext;`,
  tenant: `
    import React from 'react';
    const tenant = { id: 't2', name: 'Kopi Corner', slug: 'kopi-corner', seller_type: 'merchant', industry: 'fnb', currency: 'SGD', status: 'active', has_used_trial: true };
    const state = { user: { email: 'daniel@example.com', role: 'user', has_seen_tour: true, tour_progress: {} }, tenantUser: { role: 'owner', status: 'active' }, tenantId: 't2', tenant,
      noStore: false, isOwner: true, isSuperAdmin: false, isLoading: false, subscription: { status: 'active', tier: 'pro', current_period_end: new Date(Date.now() + 20 * 864e5).toISOString() },
      hasPermission: () => true, canUseFeature: () => true, loading: false };
    const TenantContext = React.createContext(state);
    export const useTenant = () => state;
    export function TenantProvider({ children }) { return React.createElement(TenantContext.Provider, { value: state }, typeof children === 'function' ? children(state) : children); }
    export default TenantContext;`,
  notifications: `
    export const useNotifications = () => ({ notifications: [], unreadCount: 2, markAsRead() {}, markAllAsRead() {} });
    export function NotificationProvider({ children }) { return children; }
    export const chatOnScreen = () => false;`,
  theme: 'export function ThemeProvider({ children }) { return children; } export const useTheme = () => ({});',
  refresh: 'export const useAppRefreshHandler = () => {}; export function AppRefreshProvider({ children }) { return children; } export const useAppRefresh = () => ({});',
  sell: 'export const useSell = () => ({ openSell() {} }); export function SellProvider({ children }) { return children; }',
  billing: 'export const reconcileBilling = async () => null; export const openBillingPortal = async () => false; export const formatBillingAmount = () => "";',
  pwa: 'export const installPromptSeen = () => true; export const offerInstall = () => {}; export const OFFER_INSTALL_EVENT = "sellio:offer-install"; export const isAndroid = () => false; export const isIOS = () => false;',
  push: 'export const offerPushAlerts = () => {};',
  appFiles: 'export const inAppFiles = () => false; export const clearExpiredFiles = () => {}; export const saveFileInApp = () => {};',
  device: 'export const rememberThisPhone = () => {};',
  permission: 'export default function RequirePermission({ children }) { return children; }',
  nothing: 'export default function Nothing() { return null; }',
  tour: 'const tour = { eligible: false, completeStage() {} }; export const useProductTour = () => tour; export const getProductsSteps = () => []; export const getOrdersSteps = () => [];',
  subscription: 'export const useSubscription = () => ({ maxProducts: null });',
};
const map = [
  [/^mock-data$/, 'data'], [/(^|\/)supabaseClient$/, 'supabase'], [/(^|\/)AppUserContext$/, 'appUser'], [/(^|\/)tenant\/TenantContext$|^\.\/TenantContext$/, 'tenant'],
  [/(^|\/)NotificationProvider$/, 'notifications'], [/theme\/ThemeProvider$/, 'theme'], [/lib\/AppRefreshContext$/, 'refresh'], [/lib\/sell$/, 'sell'],
  [/lib\/billing$/, 'billing'], [/lib\/pwaInstall$/, 'pwa'], [/lib\/pushOffer$/, 'push'], [/lib\/appFiles$/, 'appFiles'],
  [/auth\/RequirePermission$/, 'permission'],
  [/orders\/KitchenAutoPrint$|dev\/RoleSwitcher$|onboarding\/InstallBanner$|subscription\/(UpgradeWall|BillingRecoveryWall|SubscriptionEndedNotice|BillingStatusBanner|TrialReminderModal|PlanFeatureNotice|PricingModal)$|profile\/AccountProfileModal$|products\/(ProductFormDialog(\.jsx)?|ProductImportDialog)$|tour\/(TourGuide|DummyProductCard|DummyOrderCard)$|onboarding\/ImageEditModal$|world\/WorldHome$/, 'nothing'],
  [/hooks\/useProductTour$|tour\/tourSteps$/, 'tour'], [/hooks\/useSubscription$/, 'subscription'],
];
const out = await build({
  stdin: {
    resolveDir: app, loader: 'jsx', contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { BrowserRouter, Routes, Route } from 'react-router-dom';
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import Layout from '@/Layout';
      import Explore from '@/pages/Explore';
      import ExploreChats from '@/components/explore/ExploreChats';
      import ExploreMe from '@/components/explore/ExploreMe';
      import Products from '@/pages/Products';
      import Orders from '@/pages/Orders';
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
      const e = React.createElement;
      const pages = [['/explore', 'Explore', Explore], ['/explore/chats', 'Explore', ExploreChats], ['/explore/me', 'Explore', ExploreMe],
        ['/Products', 'Products', Products], ['/Orders', 'Orders', Orders]];
      createRoot(document.getElementById('root')).render(e(QueryClientProvider, { client },
        e(BrowserRouter, null, e(Routes, null, ...pages.map(([path, name, Page]) => e(Route, { key: path, path, element: e(Layout, { currentPageName: name }, e(Page)) }))))));
    `,
  },
  bundle: true, write: false, format: 'iife', platform: 'browser', alias: { '@': path.join(app, 'src') },
  loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  plugins: [{ name: 'merchant-nav-mocks', setup(b) {
    for (const [filter, key] of map) b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
    b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'jsx', contents: mocks[args.path], resolveDir: app }));
  } }],
});
const script = out.outputFiles[0].text;
const photos = `const mark = (e) => { const img = e.target; if (img instanceof HTMLImageElement && img.classList.contains('sellio-photo')) img.dataset.loaded = '1'; };
  document.addEventListener('load', mark, true); document.addEventListener('error', mark, true);
  const q = new URLSearchParams(location.search);
  try { localStorage.setItem('sellio_sound_alerts_t2', 'false'); } catch {}
  // Where the Orders tab sits: ?place=0…1 puts it there, ?keep leaves where it was dragged to, and
  // otherwise it starts where it starts for everyone.
  try { if (q.get('place')) localStorage.setItem('sellio.ordersTab.place', q.get('place')); else if (!q.has('keep')) localStorage.removeItem('sellio.ordersTab.place'); } catch {}
  // A shop with its own colour (themeUtils sets these on the page).
  if (q.get('theme') === 'teal') {
    const root = document.documentElement.style;
    root.setProperty('--color-primary', '13 148 136');
    root.setProperty('--color-primary-gradient', 'rgb(13 148 136)');
    root.setProperty('--color-wash', 'rgb(13 148 136)');
  }`;
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><script>${photos}</script></head><body><div id="root"></div><script src="/app.js"></script></body></html>`;
const server = createServer((req, res) => {
  if (req.url.startsWith('/app.js')) { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(script); return; }
  if (req.url.startsWith('/branding/sellio-logo.webp')) { res.writeHead(200, { 'content-type': 'image/webp' }); res.end(logo); return; }
  if (req.url.startsWith('/branding/sellio-logo-sign.webp')) { res.writeHead(200, { 'content-type': 'image/webp' }); res.end(sign); return; }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(html);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' }); }
// Each scene: a name, the page, what shows once it's ready, and the scene's settings.
const SCENES = (process.env.SCENES ? process.env.SCENES.split(',') : null);
const ALL = [
  ['explore', '/explore', '[data-testid="item-card"]'],
  ['products', '/Products', '[data-reorder-id]'],
  ['orders', '/Orders', 'nav[aria-label]'],
  ['chats', '/explore/chats', 'a[href^="/explore/chats/c"]'],
  ['me', '/explore/me', '[data-testid="refer-row"]'],
  ['products-moved', '/Products?place=0.08', '[data-reorder-id]'],
  ['explore-moved', '/explore?place=1', '[data-testid="item-card"]'],
  ['products-teal', '/Products?theme=teal', '[data-reorder-id]'],
  ['explore-scrolled', '/explore?scroll=1500', '[data-testid="item-card"]'],
];
const PAGES = SCENES ? ALL.filter(([key]) => SCENES.includes(key)) : ALL;
const measure = () => {
  const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) }; };
  const bar = document.querySelector('nav[data-tour="bottom-nav"]');
  // The one on screen (the shop's computer header, hidden on a phone, has its own).
  const shown = (selector) => [...document.querySelectorAll(selector)].find((el) => el.getBoundingClientRect().width > 0) || null;
  return {
    bell: box(shown('button[aria-label^="Notifications"]')),
    chatIcon: box(shown('a[aria-label^="Chats"][title]')),
    tabs: bar ? [...bar.querySelectorAll('a')].map((a) => a.textContent.trim() || a.getAttribute('aria-label')) : null,
    home: { icon: !!shown('[data-testid="tab-home"] svg'), logo: !!shown('nav img') },
    header: box(shown('[data-app-header], [data-testid="explore-header"]')),
    barTop: bar ? Math.round(bar.getBoundingClientRect().top) : null,
    fab: box(shown('[data-testid="orders-tab"]')),
    fabText: document.querySelector('[data-testid="orders-tab"]')?.getAttribute('aria-label') || null,
    headerHeight: (() => { const h = shown('[data-app-header]'); return h ? Math.round(h.getBoundingClientRect().height) : null; })(),
  };
};
const prefix = process.env.PREFIX || 'new';
const seen = {};
try {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error)));
  page.on('console', (message) => { if (process.env.DEBUG && message.type() === 'error') console.log('  (' + message.text().slice(0, 300) + ')'); });
  for (const [key, url, ready] of PAGES) {
    await page.goto(`${base}${url}`);
    await page.waitForSelector(ready, { timeout: 15000 }).catch((error) => { throw new Error(`${key}: ${error.message.split('\n')[0]}; errors: ${problems.join(' | ') || 'none'}`); });
    await page.waitForFunction(() => [...document.querySelectorAll('img.sellio-photo')]
      .filter((img) => { const r = img.getBoundingClientRect(); return r.top < window.innerHeight && r.left < window.innerWidth && r.right > 0; })
      .every((img) => img.dataset.loaded), null, { timeout: 15000 });
    await page.waitForTimeout(500);
    const scrollTo = Number(new URL(base + url).searchParams.get('scroll')) || 0;
    if (scrollTo) {
      await page.evaluate((y) => window.scrollTo(0, y), scrollTo);
      await page.waitForTimeout(900);
      await page.waitForFunction(() => [...document.querySelectorAll('img.sellio-photo')]
        .filter((img) => { const r = img.getBoundingClientRect(); return r.top < window.innerHeight && r.bottom > 0 && r.left < window.innerWidth && r.right > 0; })
        .every((img) => img.dataset.loaded), null, { timeout: 15000 });
    }
    seen[`${prefix}-${key}`] = await page.evaluate(measure);
    if (shots) await page.screenshot({ path: path.join(shots, `${prefix}-${key}.png`) });
  }
  if (shots) await writeFile(path.join(shots, 'measurements.json'), JSON.stringify(seen, null, 2));
  assert.deepEqual(problems, [], 'no errors on the pages');
  if (SCENES) { console.log('scenes only: no checks'); process.exitCode = 0; } else {
  let passed = 0;
  const check = async (name, fn) => { await fn(); passed += 1; console.log(`PASS ${name}`); };
  const at = (key) => seen[`${prefix}-${key}`];
  const MAIN = ['explore', 'products', 'orders', 'chats', 'me'];

  await check('The bottom bar: Home (the house icon) · Products · Counter · Chat with its count · Me, on every page', async () => {
    for (const key of MAIN) {
      assert.deepEqual(at(key).tabs, ['Home', 'Products', 'Counter', '2Chat', 'Me'], key);
      assert.deepEqual(at(key).home, { icon: true, logo: false }, `${key}: the house icon in the first tab, no logo`);
    }
  });
  await check('No chat button at the top; the bell on one spot on Explore, Products, Orders, Chat and Me', async () => {
    for (const key of MAIN) {
      assert.equal(at(key).chatIcon, null, `${key}: no chat button`);
      assert.deepEqual(at(key).bell, at('explore').bell, `${key}: the bell where Explore has it`);
    }
    assert.equal(at('products').headerHeight, 48, "the shop's header: Explore's 48px row");
  });
  await check('The Orders tab on the right edge with the count of new orders: on Explore, Products, Chat and Me, not on Orders', async () => {
    for (const key of ['explore', 'products', 'chats', 'me']) {
      assert.ok(at(key).fab, `${key}: the tab`);
      assert.equal(at(key).fab.right, 360, `${key}: on the right edge`);
      assert.equal(at(key).fabText, 'Orders, 3 new', `${key}: three new orders`);
    }
    assert.equal(at('orders').fab, null, 'not on Orders');
  });

  const tabBox = () => page.$eval('[data-testid="orders-tab"]', (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  // The phone's header and bottom bar (the computer's header is there too, hidden).
  const limits = () => page.evaluate(() => {
    const shown = (selector) => [...document.querySelectorAll(selector)].find((el) => el.getBoundingClientRect().height > 0);
    return { header: shown('[data-app-header]').getBoundingClientRect().bottom, bar: shown('nav[data-tour="bottom-nav"]').getBoundingClientRect().top };
  });
  // A finger: press, move in steps, lift.
  const cdp = await context.newCDPSession(page);
  const finger = async (x, from, to) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from, id: 1 }] });
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: from + ((to - from) * i) / 10, id: 1 }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(100);
  };
  await check('Dragged, the Orders tab stays 12px clear of the header and the bottom bar, and this phone remembers where', async () => {
    await page.goto(`${base}/Products?keep`);
    await page.waitForSelector('[data-testid="orders-tab"]');
    await page.waitForTimeout(300);
    const edge = await limits();
    let box = await tabBox();
    await finger(box.x, box.y, 5);
    box = await tabBox();
    assert.equal(Math.round(box.top), Math.round(edge.header + 12), 'a finger drags it up as far as it goes: under the header');
    await finger(box.x, box.y, 795);
    box = await tabBox();
    assert.equal(Math.round(box.bottom), Math.round(edge.bar - 12), 'and down as far as it goes: above the bottom bar');
    // A mouse too (a tablet with one): the link doesn't drag away as a link.
    await page.mouse.move(box.x, box.y); await page.mouse.down();
    await page.mouse.move(box.x, box.y - 150, { steps: 8 }); await page.mouse.up();
    const left = Math.round((await tabBox()).top);
    assert.equal(left, Math.round(box.top - 150), 'a mouse drags it as well');
    assert.equal(new URL(page.url()).pathname, '/Products', 'a drag opens nothing');
    await page.reload();
    await page.waitForSelector('[data-testid="orders-tab"]');
    await page.waitForTimeout(300);
    assert.ok(Math.abs(Math.round((await tabBox()).top) - left) <= 1, 'where it was left, after a reload');
  });
  await check('A tap on the Orders tab opens Orders, where it steps aside', async () => {
    const box = await tabBox();
    await page.mouse.click(box.x, box.y);
    await page.waitForURL(/\/Orders$/);
    assert.equal(await page.$('[data-testid="orders-tab"]'), null, 'no tab on Orders');
  });
  await check('Selecting products (press and hold one): the Orders tab steps aside, and comes back after', async () => {
    await page.goto(`${base}/Products`);
    await page.waitForSelector('[data-reorder-id]');
    await page.waitForTimeout(300);
    const spot = await page.$eval('[data-reorder-id]', (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + 40), y: Math.round(r.top + r.height / 2) }; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: spot.x, y: spot.y, id: 1 }] });
    await page.waitForTimeout(650);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForSelector('[data-testid="select-bar"]');
    assert.equal(await page.$eval('[data-testid="orders-tab"]', (el) => getComputedStyle(el).display), 'none', 'hidden while selecting');
    await page.click('button[aria-label="Stop selecting"]');
    await page.waitForTimeout(200);
    assert.notEqual(await page.$eval('[data-testid="orders-tab"]', (el) => getComputedStyle(el).display), 'none', 'back after');
  });
  await check('Scrolled down Explore Home turns into a rocket; a tap takes the page to the top and Home comes back', async () => {
    await page.goto(`${base}/explore`);
    await page.waitForSelector('[data-testid="item-card"]');
    const logo = '[data-testid="tab-home"]';
    assert.equal(await page.$eval(logo, (el) => el.hasAttribute('data-rocket')), false, 'Home at the top');
    await page.evaluate(() => window.scrollTo(0, 1500));
    await page.waitForFunction((s) => document.querySelector(s).hasAttribute('data-rocket'), logo);
    assert.equal(await page.$eval(logo, (el) => el.getAttribute('aria-label')), 'Back to top');
    await page.tap(logo);
    await page.waitForFunction(() => window.scrollY === 0, null, { timeout: 4000 });
    await page.waitForFunction((s) => !document.querySelector(s).hasAttribute('data-rocket') && document.querySelector(s).getAttribute('aria-label') === 'Home', logo);
    assert.equal(new URL(page.url()).pathname, '/explore', 'still on Explore');
  });
  await check('Off Explore the first tab stays Home, scrolled or not (no rocket on Products)', async () => {
    await page.goto(`${base}/Products`);
    await page.waitForSelector('[data-reorder-id]');
    await page.evaluate(() => window.scrollTo(0, 2000));
    await page.waitForTimeout(400);
    assert.equal(await page.$eval('[data-testid="tab-home"]', (el) => el.hasAttribute('data-rocket')), false);
  });
  console.log(`\n${passed} checks passed`);
  }
} finally {
  await browser.close();
  server.close();
}
