// Sellio's own QR scanner (Alvin, 3 Dec 2026: "Shouldn't there be a scan function to allow them to
// scan this qr code? … This scan should be an icon placed inside the explore searchbar"; he chose 1
// of the mockups, the icon inside the search bar before the search button). Real Chromium as a
// phone with the app's built styles, the real Layout and Explore page and the real invite page,
// with Chrome's fake camera showing a QR (a still picture played as video) and a signed-in buyer
// with no shop:
//  - on a website there's no scan icon (the phone's own camera opens sellio.sg links there); in
//    Sellio's app, and on the home screen, it sits inside the search bar before the search button,
//    and steps aside while something is typed;
//  - it opens the scanner (the same camera as Hand over); an invite's QR opens the invite inside
//    Sellio, and Back from there comes back to Explore; a shop's QR printed without https:// and a
//    table's from the old sellio.apptelier.sg open those pages; a QR that isn't Sellio's is shown,
//    never opened;
//  - a referral code typed in opens its invite; anything else is turned down on the field;
//  - the phone's Back closes the scanner, and the camera goes off.
// Screenshots go to SHOTS (a folder), when it is set.
// Run: npm run build (for the styles), then
//      node verification/explore-scan.browser.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, readdir, mkdir, mkdtemp } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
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

// ── Stand-ins: the database (merchant-nav.browser.mjs's), a signed-in buyer with no shop ─────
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
      referral_code_info: () => ({ found: true, code: 'K7PWDZ', shopName: 'Pandan & Co.', firstName: 'Mei', logoUrl: pic(1), whatsapp: '6591234567', homeShop: true, distributor: false }),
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
    const appUser = { id: 'u7', tenant_id: null, full_name: 'Jason Lim', email: 'jason@example.com', role: 'user' };
    const AppUserContext = React.createContext(null);
    export const useAppUser = () => ({ appUser, clearAppUser() {} });
    export function AppUserProvider({ children }) { return children; }
    export default AppUserContext;`,
  tenant: `
    import React from 'react';
    const tenant = { id: 't2', name: 'Kopi Corner', slug: 'kopi-corner', seller_type: 'merchant', industry: 'fnb', currency: 'SGD', status: 'active', has_used_trial: true };
    // A buyer who picked Explore and buy (no shop): Explore stays Explore.
    const state = { user: { email: 'jason@example.com', role: 'user', has_seen_tour: true, tour_progress: {}, explore_chosen_at: '2026-11-30T02:00:00Z' }, tenantUser: null, tenantId: null, tenant: null,
      noStore: true, isOwner: false, isSuperAdmin: false, isLoading: false, subscription: null, hasPermission: () => false, canUseFeature: () => false, loading: false };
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
      import { BrowserRouter, Routes, Route, useParams } from 'react-router-dom';
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import Layout from '@/Layout';
      import Explore from '@/pages/Explore';
      import ReferralInvite from '@/pages/ReferralInvite';
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
      const e = React.createElement;
      const Store = () => e('p', { 'data-testid': 'store-page' }, 'Store ' + useParams().tenantSlug);
      const Table = () => { const p = useParams(); return e('p', { 'data-testid': 'table-page' }, 'Table ' + p.tenantSlug + ' ' + p.tableId); };
      createRoot(document.getElementById('root')).render(e(QueryClientProvider, { client },
        e(BrowserRouter, null, e(Routes, null,
          e(Route, { path: '/explore', element: e(Layout, { currentPageName: 'Explore' }, e(Explore)) }),
          e(Route, { path: '/r/:code', element: e(ReferralInvite) }),
          e(Route, { path: '/store/:tenantSlug', element: e(Store) }),
          e(Route, { path: '/order/:tenantSlug/:tableId', element: e(Table) })))));
    `,
  },
  bundle: true, write: false, format: 'iife', platform: 'browser', alias: { '@': path.join(app, 'src') }, jsx: 'automatic',
  loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  plugins: [{ name: 'explore-scan-mocks', setup(b) {
    for (const [filter, key] of map) b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
    b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'jsx', contents: mocks[args.path], resolveDir: app }));
  } }],
});
const script = out.outputFiles[0].text;
const marker = `const mark = (e) => { const img = e.target; if (img instanceof HTMLImageElement && img.classList.contains('sellio-photo')) img.dataset.loaded = '1'; };
  document.addEventListener('load', mark, true); document.addEventListener('error', mark, true);`;
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><script>${marker}</script></head>
  <body><div id="root"></div><script src="/app.js"></script></body></html>`;
const server = createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/app.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(script); return; }
  if (url.startsWith('/branding/')) { res.writeHead(200, { 'content-type': 'image/webp' }); res.end(url.includes('sign') ? sign : logo); return; }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(html);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

// A camera that sees a QR (a still picture as a Y4M video, which Chrome's fake camera plays in a loop)
const { default: QRCode } = await import(path.join(app, 'node_modules/qrcode/lib/index.js'));
const temporary = await mkdtemp(path.join(os.tmpdir(), 'sellio-scan-'));
async function cameraVideo(name, text) {
  const video = path.join(temporary, `${name}.y4m`);
  if (!text) {
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x334155:s=640x480:d=1',
      '-vf', 'format=yuv420p', '-frames:v', '1', '-f', 'yuv4mpegpipe', video]);
    return video;
  }
  const qr = path.join(temporary, `${name}.png`);
  await QRCode.toFile(qr, text, { width: 300, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#0f172a', light: '#ffffff' } });
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x334155:s=640x480:d=1', '-i', qr,
    '-filter_complex', '[0][1]overlay=(W-w)/2:(H-h)/2,format=yuv420p', '-frames:v', '1', '-f', 'yuv4mpegpipe', video]);
  return video;
}

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };
const APP = () => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }; };
const HOME_SCREEN = () => { Object.defineProperty(window.navigator, 'standalone', { value: true, configurable: true }); };

// One browser per camera picture; setup: what the page is (Sellio's app, the home screen, a website).
async function withCamera(text, setup, run) {
  const video = await cameraVideo(String(passed) + '-' + (text ? 'qr' : 'none'), text);
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] });
  try {
    const context = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['camera'] });
    if (setup) await context.addInitScript(setup);
    const page = await context.newPage();
    const problems = [];
    page.on('pageerror', (error) => problems.push(String(error)));
    await page.goto(`${base}/explore`);
    await page.waitForSelector('[data-testid="explore-search-button"]');
    await run(page);
    assert.deepEqual(problems, [], 'no errors on the page');
  } finally {
    await browser.close();
  }
}
const scanFrom = async (page) => {
  await page.click('[data-testid="explore-scan"]');
  await page.waitForSelector('[data-testid="scan-sheet"] [data-testid="qr-scanner"]');
};

try {
  await withCamera(null, null, async (page) => {
    await check('On a website: no scan icon (the phone’s own camera opens sellio.sg links there)', async () => {
      assert.equal(await page.$('[data-testid="explore-scan"]'), null);
    });
  });

  await withCamera('https://sellio.sg/r/K7PWDZ', APP, async (page) => {
    await check('In the app: the scan icon sits inside the search bar, right before the search button; it steps aside while something is typed', async () => {
      const seen = await page.evaluate(() => {
        const scan = document.querySelector('[data-testid="explore-scan"]');
        const search = document.querySelector('[data-testid="explore-search-button"]');
        const bar = search.parentElement.getBoundingClientRect();
        const a = scan.getBoundingClientRect();
        const b = search.getBoundingClientRect();
        return { label: scan.getAttribute('aria-label'), inside: a.left >= bar.left && a.right <= bar.right && a.top >= bar.top - 1 && a.bottom <= bar.bottom + 1,
          before: a.right <= b.left + 1 && b.left - a.right <= 8, sameParent: scan.parentElement === search.parentElement };
      });
      assert.deepEqual(seen, { label: 'Scan a QR code', inside: true, before: true, sameParent: true });
      await shot(page, 'scan-icon');
      await page.fill('input[type="search"]', 'cake');
      assert.equal(await page.$('[data-testid="explore-scan"]'), null);
      await page.fill('input[type="search"]', '');
      await page.waitForSelector('[data-testid="explore-scan"]');
    });
    await check('It opens the scanner; an invite’s QR opens the invite in Sellio, and Back comes back to Explore', async () => {
      await scanFrom(page);
      await shot(page, 'scan-sheet');
      await page.waitForURL('**/r/K7PWDZ', { timeout: 8000 });
      await page.waitForSelector('[data-testid="invite-from"]');
      assert.equal(await page.textContent('[data-testid="invite-from"] p'), 'Mei from Pandan & Co. invited you to Sellio.');
      assert.equal(await page.$('[data-testid="scan-sheet"]'), null, 'the scanner closed');
      await shot(page, 'scan-invite');
      await page.goBack();
      await page.waitForSelector('[data-testid="explore-search-button"]');
      assert.equal(new URL(page.url()).pathname, '/explore');
      assert.equal(await page.$('[data-testid="scan-sheet"]'), null, 'and the scanner stays closed');
    });
  });

  await withCamera('sellio.sg/store/pandan-co', APP, async (page) => {
    await check('A shop’s QR printed without https:// opens the shop', async () => {
      await scanFrom(page);
      await page.waitForSelector('[data-testid="store-page"]', { timeout: 8000 });
      assert.equal(await page.textContent('[data-testid="store-page"]'), 'Store pandan-co');
    });
  });

  await withCamera('https://sellio.apptelier.sg/order/kopi-corner/T4?from=qr', HOME_SCREEN, async (page) => {
    await check('On the home screen too; a table’s QR from the old sellio.apptelier.sg opens the table', async () => {
      await scanFrom(page);
      await page.waitForSelector('[data-testid="table-page"]', { timeout: 8000 });
      assert.equal(await page.textContent('[data-testid="table-page"]'), 'Table kopi-corner T4');
      assert.equal(new URL(page.url()).search, '?from=qr');
    });
  });

  await withCamera('https://wifi.kopicorner.com/guest', APP, async (page) => {
    await check('A QR that isn’t Sellio’s is shown, never opened, and the camera carries on', async () => {
      await scanFrom(page);
      await page.waitForSelector('[data-testid="scan-other"]', { timeout: 8000 });
      assert.equal(await page.textContent('[data-testid="scan-other"]'), 'That QR isn’t one of Sellio’s, so it wasn’t opened. It says: https://wifi.kopicorner.com/guest');
      await shot(page, 'scan-other');
      assert.equal(new URL(page.url()).pathname, '/explore');
      assert.equal(await page.$eval('[data-testid="qr-scanner"] video', (v) => v.srcObject?.getVideoTracks()[0]?.readyState), 'live');
    });
  });

  await withCamera(null, APP, async (page) => {
    await check('A typed referral code opens its invite; anything else is turned down on the field', async () => {
      await scanFrom(page);
      await page.fill('[data-testid="scan-code"]', 'hello1');
      assert.equal(await page.inputValue('[data-testid="scan-code"]'), 'HELLO1');
      await page.click('[data-testid="scan-code-form"] button[type="submit"]');
      assert.equal(await page.textContent('[data-testid="scan-code-wrong"]'), 'That isn’t a referral code. Check it and try again.');
      assert.equal(await page.getAttribute('[data-testid="scan-code"]', 'aria-invalid'), 'true');
      await page.fill('[data-testid="scan-code"]', 'k7-pwdz');
      await page.click('[data-testid="scan-code-form"] button[type="submit"]');
      await page.waitForURL('**/r/K7PWDZ');
      await page.waitForSelector('[data-testid="invite-from"]');
    });
    await check('The phone’s Back closes the scanner, and the camera goes off', async () => {
      await page.goBack();
      await page.waitForSelector('[data-testid="explore-search-button"]');
      await scanFrom(page);
      await page.waitForFunction(() => document.querySelector('[data-testid="qr-scanner"] video')?.srcObject);
      await page.evaluate(() => { window.__track = document.querySelector('[data-testid="qr-scanner"] video').srcObject.getVideoTracks()[0]; });
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('[data-testid="scan-sheet"]'));
      assert.equal(new URL(page.url()).pathname, '/explore');
      assert.equal(await page.evaluate(() => window.__track.readyState), 'ended');
    });
  });
} finally {
  server.close();
}
console.log(`\n${passed} scan checks passed`);
