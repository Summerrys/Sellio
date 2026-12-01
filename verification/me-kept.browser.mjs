// Me and the pages under it, opened again (Alvin's Back log, 2 Dec 2026: "Why the pages in Me tab
// looks like it's loading every one of it whenever Me is clicked?"). Each open used to start blank
// and ask Sellio's database 8 questions again; an admin's rows (Ratings to check, App feedback,
// Sellio World, Coins, Deletion requests) and the shop card's stub came in up to two answers later,
// pushing the rest of Me ~400px down, every time; the admin pages showed a spinner for two answers
// in a row. Now each keeps its last answers (lib/keptAnswers.js) and loads fresh ones behind them.
// Real Chromium as a 360px phone, the real Layout, Me, My likes and App feedback, the database
// answering after 250ms:
//  - Me opened again (from My likes, from Chat): whole on its first frame, nothing moves after;
//  - the first open ever: the rows come together, in one step (not three);
//  - after the app opens again (a reload): whole on its first frame (the phone's copy);
//  - a fresh answer that differs replaces the kept one in place; one that fails leaves it;
//  - whether they're an admin or a moderator is asked once per app open, not on every visit;
//  - App feedback and My likes opened again: their list on the first frame, no spinner; a like
//    changed elsewhere drops My likes' kept list (it loads before it shows, never out of date);
//  - someone else signed in on the phone sees none of the first person's rows or card.
// Run: npm run build (for the styles), then
//      node verification/me-kept.browser.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const taskRoot = process.argv[2] || '/tmp/sellio-verification';
const require = createRequire(path.join(taskRoot, 'package.json'));
const { chromium } = require('playwright');
const app = process.cwd();
const LAG = 250;

const assets = path.join(app, 'dist', 'assets');
const cssName = (await readdir(assets).catch(() => [])).find((file) => /^index-.*\.css$/.test(file));
if (!cssName) throw new Error('No built styles: run npm run build first (dist/assets/index-*.css).');
const css = await readFile(path.join(assets, cssName), 'utf8');

const mocks = {
  supabase: `
    export const SUPABASE_URL = 'https://x.invalid';
    const lag = ${LAG};
    window.__calls = [];
    window.__fail = window.__fail || new Set();
    const answers = {
      chat_unread: () => ({ buying: 0, selling: 0, by_tenant: {}, archived: { buying: { chats: 0, unread: 0 }, selling: { chats: 0, unread: 0 }, by_tenant: {} } }),
      chat_list: () => [],
      my_purchase_summary: () => [{ ongoing: Number(sessionStorage.getItem('ongoing') || 1), total: 3 }],
      am_i_moderator: () => !window.__other,
      am_i_sellio_admin: () => !window.__other,
      rating_review_queue: () => [{ id: 'r1' }],
      moderation_queue: () => [{ id: 'm1' }, { id: 'm2' }],
      app_feedback_admin_summary: () => ({ ratings: 9, average: 4.2, by_stars: {}, low_open: 2 }),
      app_feedback_admin_list: () => [{ id: 'f1', stars: 2, comment: 'Slow', created_at: new Date().toISOString(), platform: 'android' }],
      shop_rating_overview: () => [{ rating: 4.7, rating_count: 31, last_7_days: 3 }],
      referral_overview: () => ({ code: 'K7PWDZ', link: 'https://sellio.sg/r/K7PWDZ', homeShop: false, canShare: true,
        invited: { waiting: 0, sellers: 0, businesses: 0, coins: 0 }, coins: { free: 50, merchant: 100 }, uses: null, balance: 0 }),
      my_profile_photo: () => null,
      set_listing_like: (args) => ({ liked: args.p_liked, likes: 1 }),
      my_liked_listings: () => [{ product_id: 'p1', name: 'Kaya toast', price: 2.5, currency: 'SGD', image_url: null, tenant_name: 'Ah Seng', liked_at: new Date().toISOString() }],
    };
    const query = () => {
      const chain = new Proxy({}, { get(_, key) {
        if (key === 'then') return (ok, no) => Promise.resolve({ data: [], error: null, count: 0 }).then(ok, no);
        return () => chain;
      } });
      return chain;
    };
    const channel = { on() { return channel; }, subscribe() { return channel; }, unsubscribe() {}, send() {} };
    const session = { user: { id: 'u2', email: 'alvin@example.com' }, access_token: 'x' };
    const client = {
      rpc: async (name, args = {}) => {
        window.__calls.push(name);
        await new Promise((r) => setTimeout(r, lag));
        if (window.__fail.has(name)) return { data: null, error: { message: 'Failed to fetch' } };
        return { data: answers[name] ? answers[name](args) : null, error: null };
      },
      from: query,
      auth: { getSession: async () => ({ data: { session } }), getUser: async () => ({ data: { user: session.user } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({}) },
      storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }), upload: async () => ({ error: null }) }) },
      channel: () => channel, removeChannel() {},
    };
    export const getSupabase = async () => client;
    export const supabase = client;`,
  appUser: `
    import React from 'react';
    const other = new URLSearchParams(location.search).get('who') === 'other';
    window.__other = other;
    const appUser = other ? { id: 'u9', tenant_id: null, full_name: 'Siti Rahman', email: 'siti@example.com', role: 'user' }
      : { id: 'u2', tenant_id: 't2', full_name: 'Alvin Lee', email: 'alvin@example.com', role: 'user' };
    const AppUserContext = React.createContext(null);
    export const useAppUser = () => ({ appUser, clearAppUser() {} });
    export function AppUserProvider({ children }) { return children; }
    export default AppUserContext;`,
  tenant: `
    import React from 'react';
    const tenant = { id: 't2', name: 'Cafelicious', slug: 'cafelicious', logo_url: null, seller_type: 'merchant', industry: 'fnb', currency: 'SGD', status: 'active', has_used_trial: true };
    const other = new URLSearchParams(location.search).get('who') === 'other';
    const state = other ? { user: { email: 'siti@example.com', role: 'user', has_seen_tour: true, tour_progress: {} }, tenantUser: null, tenantId: null, tenant: null,
      noStore: true, isOwner: false, isSuperAdmin: false, isLoading: false, subscription: null, hasPermission: () => false, canUseFeature: () => false, loading: false }
      : { user: { email: 'alvin@example.com', role: 'user', has_seen_tour: true, tour_progress: {} }, tenantUser: { role: 'owner', status: 'active' }, tenantId: 't2', tenant,
      noStore: false, isOwner: true, isSuperAdmin: false, isLoading: false, subscription: { status: 'active', tier: 'pro', current_period_end: new Date(Date.now() + 20 * 864e5).toISOString() },
      hasPermission: () => true, canUseFeature: () => true, loading: false };
    const TenantContext = React.createContext(state);
    export const useTenant = () => state;
    export function TenantProvider({ children }) { return React.createElement(TenantContext.Provider, { value: state }, typeof children === 'function' ? children(state) : children); }
    export default TenantContext;`,
  notifications: `
    export const useNotifications = () => ({ notifications: [], unreadCount: 0, markAsRead() {}, markAllAsRead() {} });
    export function NotificationProvider({ children }) { return children; }
    export const chatOnScreen = () => false;`,
  theme: 'export function ThemeProvider({ children }) { return children; } export const useTheme = () => ({});',
  refresh: 'export const useAppRefreshHandler = () => {}; export function AppRefreshProvider({ children }) { return children; } export const useAppRefresh = () => ({});',
  sell: 'export const useSell = () => ({ openSell() {} }); export function SellProvider({ children }) { return children; }',
  billing: 'export const reconcileBilling = async () => null; export const openBillingPortal = async () => false; export const formatBillingAmount = () => "";',
  pwa: 'export const installPromptSeen = () => true; export const offerInstall = () => {}; export const OFFER_INSTALL_EVENT = "sellio:offer-install"; export const isAndroid = () => false; export const isIOS = () => false;',
  push: 'export const offerPushAlerts = () => {};',
  appFiles: 'export const inAppFiles = () => false; export const clearExpiredFiles = () => {}; export const saveFileInApp = () => {};',
  permission: 'export default function RequirePermission({ children }) { return children; }',
  nothing: 'export default function Nothing() { return null; }',
  tour: 'const tour = { eligible: false, completeStage() {} }; export const useProductTour = () => tour; export const getProductsSteps = () => []; export const getOrdersSteps = () => [];',
  subscription: 'export const useSubscription = () => ({ maxProducts: null });',
};
const map = [
  [/(^|\/)supabaseClient$/, 'supabase'], [/(^|\/)AppUserContext$/, 'appUser'], [/(^|\/)tenant\/TenantContext$|^\.\/TenantContext$/, 'tenant'],
  [/(^|\/)NotificationProvider$/, 'notifications'], [/theme\/ThemeProvider$/, 'theme'], [/lib\/AppRefreshContext$/, 'refresh'], [/lib\/sell$/, 'sell'],
  [/lib\/billing$/, 'billing'], [/lib\/pwaInstall$/, 'pwa'], [/lib\/pushOffer$/, 'push'], [/lib\/appFiles$/, 'appFiles'],
  [/auth\/RequirePermission$/, 'permission'],
  [/orders\/KitchenAutoPrint$|dev\/RoleSwitcher$|onboarding\/InstallBanner$|subscription\/(UpgradeWall|BillingRecoveryWall|SubscriptionEndedNotice|BillingStatusBanner|TrialReminderModal|PlanFeatureNotice|PricingModal)$|profile\/AccountProfileModal$|products\/(ProductFormDialog(\.jsx)?|ProductImportDialog)$|tour\/(TourGuide|DummyProductCard|DummyOrderCard)$|onboarding\/ImageEditModal$/, 'nothing'],
  [/hooks\/useProductTour$|tour\/tourSteps$/, 'tour'], [/hooks\/useSubscription$/, 'subscription'],
];
const out = await build({
  stdin: {
    resolveDir: app, loader: 'jsx', contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { BrowserRouter, Routes, Route } from 'react-router-dom';
      import { QueryClientProvider } from '@tanstack/react-query';
      import { queryClientInstance } from '@/lib/query-client';
      import Layout from '@/Layout';
      import ExploreMe from '@/components/explore/ExploreMe';
      import ExploreLikes from '@/components/explore/ExploreLikes';
      import AppFeedbackInbox from '@/components/feedback/AppFeedbackInbox';
      import ExploreTabBar from '@/components/explore/ExploreTabBar';
      import { setListingLike } from '@/lib/likes';
      window.__setLike = (id, liked) => setListingLike(id, liked);
      const e = React.createElement;
      const Chats = () => e('main', null, e('h1', { 'data-testid': 'chats' }, 'Chats'), e(ExploreTabBar, { active: 'chats' }));
      const wrap = (page) => e(Layout, { currentPageName: 'Explore' }, page);
      createRoot(document.getElementById('root')).render(e(QueryClientProvider, { client: queryClientInstance },
        e(BrowserRouter, null, e(Routes, null,
          e(Route, { path: '/explore/me', element: wrap(e(ExploreMe)) }),
          e(Route, { path: '/explore/likes', element: wrap(e(ExploreLikes)) }),
          e(Route, { path: '/admin/feedback', element: wrap(e(AppFeedbackInbox)) }),
          e(Route, { path: '/explore/chats', element: wrap(e(Chats)) })))));
    `,
  },
  bundle: true, write: false, format: 'iife', platform: 'browser', alias: { '@': path.join(app, 'src') },
  loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  plugins: [{ name: 'me-mocks', setup(b) {
    for (const [filter, key] of map) b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
    b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'jsx', contents: mocks[args.path], resolveDir: app }));
  } }],
});
const script = out.outputFiles[0].text;
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head>
  <body><div id="root"></div><script src="/app.js"></script></body></html>`;
const server = createServer((req, res) => {
  if (req.url.startsWith('/app.js')) { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(script); return; }
  if (req.url.startsWith('/branding/')) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(html);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' }); }
try {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, reducedMotion: 'no-preference' });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error)));
  // What's on screen, every frame for ms: Me's rows, the stub, where "My shop" sits, a spinner.
  await page.addInitScript(() => {
    window.__screen = () => {
      const main = document.querySelector('main');
      if (!main) return 'no page';
      const rows = [...main.querySelectorAll('a, button')].map((el) => (el.querySelector('.text-\\[15px\\]')?.textContent || el.textContent).trim().slice(0, 18));
      const shop = [...main.querySelectorAll('a')].find((a) => a.textContent.startsWith('My shop'));
      return JSON.stringify({ path: location.pathname, stub: !!document.querySelector('[data-testid="refer-row"]'), shopTop: shop ? Math.round(shop.getBoundingClientRect().top) : null,
        spinner: !!main.querySelector('.animate-spin'), rows, purchases: main.querySelector('a[href="/explore/purchases"]')?.textContent || null });
    };
    window.__watch = (ms) => new Promise((resolve) => {
      const seen = [];
      const start = performance.now();
      const tick = () => {
        const s = window.__screen();
        if (!seen.length || seen[seen.length - 1].s !== s) seen.push({ t: Math.round(performance.now() - start), s, v: JSON.parse(s === 'no page' ? '{}' : s) });
        if (performance.now() - start < ms) requestAnimationFrame(tick); else resolve(seen);
      };
      tick();
    });
  });
  const watch = (ms) => page.evaluate((m) => window.__watch(m), ms);
  // Tap, then every frame for ms: the screens of the page the tap opens (not the one tapped on).
  const tapAndWatch = async (tap, pathname, ms = 1500) => {
    const watching = watch(ms);
    await tap();
    return (await watching).filter((x) => x.v.path === pathname);
  };
  const meTab = () => page.locator('nav').getByRole('link', { name: 'Me', exact: true }).click();
  const calls = () => page.evaluate(() => window.__calls.slice());
  const ADMIN_ROWS = ['Ratings to check', 'App feedback', 'Sellio World', 'Sellio Coins', 'Deletion requests'];

  await page.goto(`${base}/explore/me`);
  let firstOpen;
  await check('Me opened for the first time ever: the admin rows and the shop card’s stub come together, in one step', async () => {
    firstOpen = await watch(2000);
    assert.equal(firstOpen.length, 2, `two screens (before and after the answers), not more: ${firstOpen.map((x) => x.t + 'ms').join(', ')}`);
    const done = firstOpen[1].v;
    for (const row of ADMIN_ROWS) assert.ok(done.rows.includes(row), `${row} there`);
    assert.ok(done.stub, 'the stub there');
  });
  const whole = firstOpen.at(-1).v;

  await check('Me again from My likes (the bar’s Me): whole on its first frame, and nothing moves after', async () => {
    await page.getByRole('link', { name: /My likes/ }).click();
    await page.waitForSelector('[data-testid="likes-page"]');
    await page.waitForTimeout(800);
    const before = (await calls()).length;
    const screens = await tapAndWatch(meTab, '/explore/me');
    assert.equal(screens.length, 1, `one screen from the first frame: ${screens.map((x) => x.s).join('\n')}`);
    assert.deepEqual(screens[0].v.rows, whole.rows);
    assert.equal(screens[0].v.shopTop, whole.shopTop, '"My shop" where it was');
    assert.equal(screens[0].v.stub, true);
    const asked = (await calls()).slice(before);
    assert.ok(asked.includes('my_purchase_summary') && asked.includes('referral_overview'), 'fresh answers asked for behind it');
    assert.ok(!asked.includes('am_i_sellio_admin') && !asked.includes('am_i_moderator'), 'admin and moderator asked once per app open, not again');
  });

  await check('Me again from Chat: the same', async () => {
    await page.locator('nav').getByRole('link', { name: 'Chat', exact: true }).click();
    await page.waitForSelector('[data-testid="chats"]');
    await page.waitForTimeout(500);
    const screens = await tapAndWatch(meTab, '/explore/me');
    assert.equal(screens.length, 1);
    assert.deepEqual(screens[0].v.rows, whole.rows);
  });

  await check('A fresh answer that differs replaces the kept one where it is: "2 on the way", nothing moves', async () => {
    await page.evaluate(() => { sessionStorage.setItem('ongoing', '2'); }); // the database's count goes up
    await page.getByRole('link', { name: /My likes/ }).click();
    await page.waitForSelector('[data-testid="likes-page"]');
    const screens = await tapAndWatch(meTab, '/explore/me', 1500);
    assert.equal(screens.length, 2, 'the kept screen, then the fresh count');
    assert.match(screens[0].v.purchases, /1 on the way/);
    assert.match(screens[1].v.purchases, /2 on the way/);
    assert.equal(screens[1].v.shopTop, screens[0].v.shopTop, 'nothing moved');
  });

  await check('A fresh answer that fails leaves the last one: the stub stays', async () => {
    await page.evaluate(() => { window.__fail.add('referral_overview'); });
    await page.getByRole('link', { name: /My likes/ }).click();
    await page.waitForSelector('[data-testid="likes-page"]');
    const screens = await tapAndWatch(meTab, '/explore/me', 1200);
    assert.equal(screens.length, 1);
    assert.equal(screens[0].v.stub, true);
    await page.evaluate(() => { window.__fail.delete('referral_overview'); });
  });

  await check('App feedback opened again: its list on the first frame, no spinner', async () => {
    await page.getByRole('link', { name: /App feedback/ }).click();
    await page.waitForSelector('[data-testid="feedback-inbox"] [data-testid], [data-testid="feedback-inbox"] article', { timeout: 5000 });
    await page.waitForFunction(() => !document.querySelector('main .animate-spin'));
    await meTab();
    await page.waitForTimeout(800);
    const screens = await tapAndWatch(() => page.getByRole('link', { name: /App feedback/ }).click(), '/admin/feedback');
    assert.ok(screens.length >= 1);
    assert.ok(screens.every((x) => !x.v.spinner), 'no spinner');
    assert.ok(screens[0].v.rows.some((r) => r.startsWith('All')), `the list's filters at once: ${screens[0].v.rows.join(' | ')}`);
    await meTab();
    await page.waitForTimeout(500);
  });

  await check('My likes opened again: its list at once; a like changed elsewhere drops it, so it loads before it shows', async () => {
    let screens = await tapAndWatch(() => page.getByRole('link', { name: /My likes/ }).click(), '/explore/likes');
    assert.ok(screens.every((x) => !x.v.spinner), 'no spinner');
    await meTab();
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__setLike('p2', true));
    screens = await tapAndWatch(() => page.getByRole('link', { name: /My likes/ }).click(), '/explore/likes');
    assert.equal(screens[0].v.spinner, true, 'the old list isn’t shown');
    assert.equal(screens.at(-1).v.spinner, false);
    await meTab();
    await page.waitForTimeout(500);
  });

  await check('After the app opens again (a reload): Me whole on its first frame, from the phone’s copy; fresh answers asked for', async () => {
    await page.reload();
    const screens = await watch(1500);
    assert.equal(screens.length, 1, `one screen: ${screens.map((x) => x.s).join('\n')}`);
    assert.deepEqual(screens[0].v.rows, whole.rows);
    assert.equal(screens[0].v.stub, true);
    const asked = await calls();
    assert.ok(asked.includes('am_i_sellio_admin') && asked.includes('my_purchase_summary'), 'checked again once the app opened');
  });

  await check('Someone else signs in on the phone: none of the first person’s rows or card, from the first frame', async () => {
    await page.goto(`${base}/explore/me?who=other`);
    const screens = await watch(1500);
    for (const { v } of screens) {
      for (const row of ADMIN_ROWS) assert.ok(!v.rows.includes(row), `no ${row}`);
      assert.equal(v.stub, false);
      assert.ok(!v.rows.includes('My shop'));
    }
    assert.ok(screens[0].v.rows.includes('Start selling'), 'their own Me');
  });

  assert.deepEqual(problems, [], 'no errors on the pages');
} finally {
  await browser.close();
  server.close();
}
console.log(`\n${passed} kept-answer checks passed`);
