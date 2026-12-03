// Me's shop card (Alvin, 1 Dec 2026: design D from round 7, approved with the bigger code, a slow
// shine and a stub that tears off), real Chromium as a 360 px phone with the app's built styles,
// the real Layout around the real Me page, with a café's stand-in data (Kopi Corner, a business):
//  - the pass: "Your shop", the name, the link, Copy link (Copied, or Couldn't copy; said to screen
//    readers too) and Share (the Share to sheet); words white on the shop's colour, dark on a light
//    colour (a yellow shop), as are the Orders tab's and the bottom bar's centre button's;
//  - the stub below the perforation (the shop's owner only): NEW on the gift, Refer & earn, "Your
//    code" and the code big; a tap opens Refer & earn;
//  - the notches are cut from the shapes behind the words, never from the words themselves;
//  - the shine crosses once (not over and over), none with less motion asked for;
//  - the tear: half a swipe springs back; a whole one tears the stub off and opens Refer & earn,
//    telling it the stub was torn off (it lands there: refer-ticket.browser.mjs; Alvin, 3 Dec 2026,
//    instead of a share sheet), and Me has a fresh stub on the way back; up and down stays the
//    page's scroll; with less motion asked for the stub stays still and Refer & earn opens at once;
//    a code that can't be shared is dimmed and doesn't tear;
//  - staff get the pass alone, whole; it all fits a 320 px phone;
//  - themeUtils: Sellio's palettes and its blue keep white words; light colours get dark ones; the
//    shop's colour as words on white always reads (4.5:1).
// Screenshots go to SHOTS (a folder), when it is set.
// Run: npm run build (for the styles), then
//      node verification/shop-pass.browser.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, readdir, mkdir } from 'node:fs/promises';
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
if (!css.includes('.sellio-pass')) throw new Error('The built styles have no .sellio-pass: run npm run build again.');
const logo = await readFile(path.join(app, 'public/branding/sellio-logo.webp'));

// ── Stand-ins: the database, the signed-in owner and their café ─────────────────────────────
const KOPI_LOGO = 'data:image/svg+xml,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 96'><rect width='96' height='96' fill='#5b3420'/><path d='M28 44h32v9a16 16 0 0 1-32 0z' fill='#f5e6d3'/></svg>");
const mocks = {
  supabase: `
    export const SUPABASE_URL = 'https://x.invalid';
    const q = new URLSearchParams(location.search);
    const answers = {
      chat_unread: () => ({ buying: 0, selling: 0, by_tenant: {}, archived: { buying: { chats: 0, unread: 0 }, selling: { chats: 0, unread: 0 }, by_tenant: {} } }),
      chat_list: () => [],
      my_purchase_summary: () => [{ ongoing: 0, total: 2 }],
      am_i_moderator: () => false,
      am_i_sellio_admin: () => false,
      shop_rating_overview: () => [{ rating: 4.7, rating_count: 31, last_7_days: 3 }],
      referral_overview: () => ({ code: 'K7PWDZ', link: 'https://sellio.sg/r/K7PWDZ', homeShop: false, canShare: q.get('share') !== '0',
        invited: { waiting: 0, sellers: 0, businesses: 0, coins: 0 }, coins: { free: 50, merchant: 100 }, uses: null, balance: 0 }),
      my_profile_photo: () => null,
    };
    const tables = { orders: [{ id: 'o1', tenant_id: 't2', status: 'pending', is_deleted: false }, { id: 'o2', tenant_id: 't2', status: 'pending', is_deleted: false }] };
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
      storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }), upload: async () => ({ error: null }) }) },
      channel: () => channel, removeChannel() {},
    };
    export const getSupabase = async () => client;
    export const supabase = client;`,
  appUser: `
    import React from 'react';
    const who = new URLSearchParams(location.search).get('who');
    const appUser = who === 'staff' ? { id: 'u3', tenant_id: 't2', full_name: 'Mei Ling Tan', email: 'meiling@example.com', role: 'user' }
      : { id: 'u2', tenant_id: 't2', full_name: 'Daniel Ong', email: 'daniel@example.com', role: 'user' };
    const AppUserContext = React.createContext(null);
    export const useAppUser = () => ({ appUser, clearAppUser() {} });
    export function AppUserProvider({ children }) { return children; }
    export default AppUserContext;`,
  tenant: `
    import React from 'react';
    const who = new URLSearchParams(location.search).get('who');
    const tenant = { id: 't2', name: 'Kopi Corner', slug: 'kopi-corner', logo_url: ${JSON.stringify(KOPI_LOGO)}, seller_type: 'merchant', industry: 'fnb', currency: 'SGD', status: 'active', has_used_trial: true };
    const state = { user: { email: 'daniel@example.com', role: 'user', has_seen_tour: true, tour_progress: {} }, tenantUser: { role: who === 'staff' ? 'staff' : 'owner', status: 'active' }, tenantId: 't2', tenant,
      noStore: false, isOwner: who !== 'staff', isSuperAdmin: false, isLoading: false, subscription: { status: 'active', tier: 'pro', current_period_end: new Date(Date.now() + 20 * 864e5).toISOString() },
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
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import Layout from '@/Layout';
      import ExploreMe from '@/components/explore/ExploreMe';
      import IslandToaster from '@/components/ui-custom/IslandToaster';
      import { COLOR_SETS, generateThemeVariables } from '@/components/theme/themeUtils';
      window.__theme = { COLOR_SETS, generateThemeVariables };
      // A shop's own colour, set on the page the way ThemeProvider does
      const themes = { amber: ['#F59E0B', '#FEF3C7'], forest: ['#15803D', '#DCFCE7'] };
      const chosen = themes[new URLSearchParams(location.search).get('theme')];
      if (chosen) for (const [key, value] of Object.entries(generateThemeVariables(...chosen))) document.documentElement.style.setProperty(key, value);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
      const e = React.createElement;
      const Refer = () => e('p', { 'data-testid': 'refer-page' }, 'Refer & earn');
      createRoot(document.getElementById('root')).render(e(QueryClientProvider, { client },
        e(BrowserRouter, null, e(Routes, null,
          e(Route, { path: '/explore/me', element: e(Layout, { currentPageName: 'Explore' }, e(ExploreMe)) }),
          e(Route, { path: '/refer', element: e(Refer) }))), e(IslandToaster)));
    `,
  },
  bundle: true, write: false, format: 'iife', platform: 'browser', alias: { '@': path.join(app, 'src') },
  loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  plugins: [{ name: 'shop-pass-mocks', setup(b) {
    for (const [filter, key] of map) b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
    b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'jsx', contents: mocks[args.path], resolveDir: app }));
  } }],
});
const script = out.outputFiles[0].text;
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
  <script>try { localStorage.setItem('sellio_sound_alerts_t2', 'false'); localStorage.removeItem('sellio.ordersTab.place'); } catch {}</script></head>
  <body><div id="root"></div><script src="/app.js"></script></body></html>`;
const server = createServer((req, res) => {
  if (req.url.startsWith('/app.js')) { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(script); return; }
  if (req.url.startsWith('/branding/')) { res.writeHead(200, { 'content-type': 'image/webp' }); res.end(logo); return; }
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

const STUB = '[data-testid="refer-row"]';
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };
// A finger on the stub (CDP touch events, so the page gets real pointer events): sideways by a share
// of the stub's width, or upwards (scrolling). Returns a function that lifts the finger.
async function finger(page, cdp, part, { up = false, ms = 500 } = {}) {
  const box = await page.$eval(STUB, (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; });
  const x0 = Math.round(box.left + 40);
  const y0 = Math.round(box.top + box.height / 2);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] });
  const steps = Math.max(8, Math.round(ms / 16));
  for (let i = 1; i <= steps; i += 1) {
    const k = i / steps;
    const point = up ? { x: x0 + Math.round(3 * k), y: Math.round(y0 - 300 * part * k) } : { x: Math.round(x0 + box.width * part * k), y: y0 + Math.round(4 * k) };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, id: 1 }] });
    await page.waitForTimeout(16);
  }
  return () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const tearState = (page) => page.$eval(STUB, (el) => ({ phase: el.dataset.tear, transform: getComputedStyle(el).transform, opacity: getComputedStyle(el).opacity }));
const dialogs = (page) => page.$$eval('[role="dialog"]', (list) => list.map((d) => d.textContent));
async function open(context, query = '') {
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error)));
  await page.goto(`${base}/explore/me${query}`);
  await page.waitForSelector('[data-testid="shop-pass"]', { timeout: 15000 });
  if (!query.includes('who=staff')) await page.waitForSelector(STUB, { timeout: 15000 });
  await page.waitForTimeout(300);
  return { page, problems, cdp: await context.newCDPSession(page) };
}

let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' }); }
try {
  const phone = { viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
  // FILM (a folder): a film of the owner's scene (the copy, the Share sheet, half a swipe, a whole one).
  const film = process.env.FILM;
  const lively = await browser.newContext({ ...phone, reducedMotion: 'no-preference' });
  const filmed = film ? await browser.newContext({ ...phone, reducedMotion: 'no-preference', recordVideo: { dir: film, size: { width: 360, height: 800 } } }) : lively;

  // ── The owner, Sellio's blue ──────────────────────────────────────────────────────────────
  {
    const { page, problems, cdp } = await open(filmed);
    await shot(page, 'pass');
    await check('The pass: "Your shop", the name and the link in white; the stub with NEW, Refer & earn and the code, big', async () => {
      const seen = await page.evaluate(() => {
        const pass = document.querySelector('[data-testid="shop-pass"]');
        const body = pass.querySelector('.sellio-pass-body');
        const stub = pass.querySelector('[data-testid="refer-row"]');
        const code = stub.querySelector('[data-testid="me-referral-code"]');
        return {
          eyebrow: body.querySelector('.sellio-pass-eyebrow').textContent, name: body.querySelector('.sellio-pass-name').textContent,
          link: body.querySelector('[data-testid="shop-pass-link"]').textContent, words: getComputedStyle(body).color,
          buttons: [...body.querySelectorAll('button')].map((b) => b.textContent.trim()),
          stub: stub.textContent, href: stub.getAttribute('href'), size: getComputedStyle(code).fontSize, font: getComputedStyle(code).fontFamily,
          isNew: !!stub.querySelector('.sellio-pass-new'), ordersTab: getComputedStyle(document.querySelector('[data-testid="orders-tab"]')).color,
        };
      });
      assert.equal(seen.eyebrow, 'Your shop');
      assert.equal(seen.name, 'Kopi Corner');
      assert.equal(seen.link, 'sellio.sg/store/kopi-corner');
      assert.equal(seen.words, 'rgb(255, 255, 255)', 'white words on Sellio’s blue');
      assert.deepEqual(seen.buttons, ['Copy link', 'Share']);
      assert.equal(seen.stub, 'NEWRefer & earnInvite another sellerYour codeK7PWDZ');
      assert.equal(seen.href, '/refer');
      assert.equal(seen.size, '22px', 'the code, big');
      assert.ok(/monospace/.test(seen.font), 'in a ticket’s numbers');
      assert.ok(seen.isNew, 'NEW until someone joins with the code');
      assert.equal(seen.ordersTab, 'rgb(255, 255, 255)', 'the Orders tab keeps white words on blue');
    });
    await check('The notches are cut from the shapes behind the words, never from the words (or a focus ring)', async () => {
      const masks = await page.evaluate(() => {
        const mask = (selector) => getComputedStyle(document.querySelector(selector)).maskImage || getComputedStyle(document.querySelector(selector)).webkitMaskImage;
        return { face: mask('.sellio-pass-face'), stubFace: mask('.sellio-pass-stub-face'), body: mask('.sellio-pass-body'), stub: mask('[data-testid="refer-row"]') };
      });
      assert.equal((masks.face.match(/radial-gradient/g) || []).length, 2, 'two notches at the foot of the pass');
      assert.equal((masks.stubFace.match(/radial-gradient/g) || []).length, 2, 'two at the top of the stub');
      assert.equal(masks.body, 'none');
      assert.equal(masks.stub, 'none');
    });
    await check('The shine crosses the pass once, not over and over', async () => {
      const shine = await page.$eval('.sellio-pass-shine', (el) => el.getAnimations().map((a) => ({ name: a.animationName, iterations: a.effect.getTiming().iterations })));
      assert.deepEqual(shine, [{ name: 'sellio-pass-shine', iterations: 1 }]);
    });
    await check('Copy link: the link copied, "Copied" with a tick, said to screen readers; then back to Copy link', async () => {
      await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { window.__copied = text; } } }); });
      await page.click('[data-testid="shop-pass-copy"]');
      await page.waitForFunction(() => document.querySelector('[data-testid="shop-pass-copy"]').textContent === 'Copied');
      const after = await page.evaluate(() => ({ copied: window.__copied, status: document.querySelector('.sellio-pass-body [role="status"]').textContent, tick: !!document.querySelector('[data-testid="shop-pass-copy"] .lucide-check') }));
      assert.deepEqual(after, { copied: 'https://sellio.sg/store/kopi-corner', status: 'Link copied', tick: true });
      await page.waitForFunction(() => document.querySelector('[data-testid="shop-pass-copy"]').textContent === 'Copy link', null, { timeout: 4000 });
      assert.equal(await page.$eval('.sellio-pass-body [role="status"]', (el) => el.textContent), '');
    });
    await check('A copy the phone refuses says so: "Couldn’t copy", and to screen readers', async () => {
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied'); } } });
        document.execCommand = () => false;
      });
      await page.click('[data-testid="shop-pass-copy"]');
      await page.waitForFunction(() => document.querySelector('[data-testid="shop-pass-copy"]').textContent === 'Couldn’t copy');
      assert.equal(await page.$eval('.sellio-pass-body [role="status"]', (el) => el.textContent), 'Couldn’t copy the link');
    });
    await check('Share opens the Share to sheet with the shop and its link', async () => {
      await page.click('[data-testid="shop-pass-share"]');
      await page.waitForSelector('[role="dialog"]');
      const [text] = await dialogs(page);
      assert.ok(text.startsWith('Share to') && text.includes('Kopi Corner') && text.includes('sellio.sg/store/kopi-corner'), text.slice(0, 120));
      await shot(page, 'pass-share');
      await page.click('[role="dialog"] button[aria-label="Close"]');
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
    });
    await check('Half a swipe: the stub follows the finger, then springs back; nothing opens', async () => {
      const lift = await finger(page, cdp, 0.38);
      const pulled = await tearState(page);
      assert.equal(pulled.phase, 'pull');
      assert.notEqual(pulled.transform, 'none', 'it turns with the finger');
      await lift();
      await page.waitForTimeout(700);
      const back = await tearState(page);
      assert.equal(back.phase, 'rest');
      assert.equal(back.transform, 'none');
      assert.deepEqual(await dialogs(page), []);
      assert.equal(new URL(page.url()).pathname, '/explore/me', 'a swipe is not a tap');
    });
    await check('A whole swipe tears it off: it drops away, then Refer & earn opens, told the stub was torn off; Me has a fresh one on the way back', async () => {
      const lift = await finger(page, cdp, 0.82);
      await lift();
      await page.waitForTimeout(120);
      assert.equal((await tearState(page)).phase, 'torn');
      assert.equal(new URL(page.url()).pathname, '/explore/me', 'not before it has dropped away');
      await page.waitForSelector('[data-testid="refer-page"]', { timeout: 3000 });
      assert.equal(new URL(page.url()).pathname, '/refer');
      assert.deepEqual(await page.evaluate(() => window.history.state?.usr), { torn: true });
      assert.deepEqual(await dialogs(page), [], 'no share sheet');
      await page.goBack();
      await page.waitForSelector(STUB);
      await page.waitForTimeout(150);
      const after = await tearState(page);
      assert.deepEqual(after, { phase: 'rest', transform: 'none', opacity: '1' });
    });
    await check('Up and down stays the page’s: no tear, nothing opens', async () => {
      const lift = await finger(page, cdp, 0.6, { up: true });
      await lift();
      await page.waitForTimeout(500);
      assert.equal((await tearState(page)).phase, 'rest');
      assert.deepEqual(await dialogs(page), []);
      assert.equal(new URL(page.url()).pathname, '/explore/me');
      await page.evaluate(() => window.scrollTo(0, 0));
    });
    await check('A tap on the stub opens Refer & earn', async () => {
      await page.tap(STUB);
      await page.waitForSelector('[data-testid="refer-page"]', { timeout: 3000 });
      assert.equal(new URL(page.url()).pathname, '/refer');
    });
    assert.deepEqual(problems, [], 'no errors on the page');
    await page.close();
    if (film) await filmed.close(); // a film is written when its context closes
  }

  // ── A yellow shop: dark words ─────────────────────────────────────────────────────────────
  {
    const { page, problems } = await open(lively, '?theme=amber');
    await shot(page, 'pass-amber');
    await check('A light shop colour (yellow) gets dark words: the pass, its buttons, NEW, the Orders tab, the centre button', async () => {
      const seen = await page.evaluate(() => {
        const style = (selector) => getComputedStyle(document.querySelector(selector));
        return {
          words: style('.sellio-pass-body').color, shareBg: style('[data-testid="shop-pass-share"]').backgroundColor, shareWords: style('[data-testid="shop-pass-share"]').color,
          isNew: style('.sellio-pass-new').color, ordersTab: style('[data-testid="orders-tab"]').color,
          centre: style('a[data-tour="counter-shortcut"] svg').color,
        };
      });
      assert.deepEqual(seen, { words: 'rgb(15, 23, 42)', shareBg: 'rgb(15, 23, 42)', shareWords: 'rgb(245, 158, 11)', isNew: 'rgb(15, 23, 42)', ordersTab: 'rgb(15, 23, 42)', centre: 'rgb(15, 23, 42)' });
    });
    assert.deepEqual(problems, []);
    await page.close();
  }

  // ── Staff: the pass alone ─────────────────────────────────────────────────────────────────
  {
    const { page, problems } = await open(lively, '?who=staff');
    await page.waitForTimeout(400);
    await shot(page, 'pass-staff');
    await check('Staff: the pass alone, whole (no stub, no notches)', async () => {
      const seen = await page.evaluate(() => {
        const face = getComputedStyle(document.querySelector('.sellio-pass-face'));
        return { stub: !!document.querySelector('[data-testid="refer-row"]'), whole: document.querySelector('.sellio-pass-body').hasAttribute('data-whole'),
          mask: face.maskImage || face.webkitMaskImage, corners: [face.borderTopLeftRadius, face.borderTopRightRadius, face.borderBottomRightRadius, face.borderBottomLeftRadius] };
      });
      assert.deepEqual(seen, { stub: false, whole: true, mask: 'none', corners: ['24px', '24px', '24px', '24px'] });
    });
    assert.deepEqual(problems, []);
    await page.close();
  }

  // ── A code that can't be shared just now ──────────────────────────────────────────────────
  {
    const { page, problems, cdp } = await open(lively, '?share=0');
    await check('A code that can’t be shared is dimmed and doesn’t tear; a tap still opens Refer & earn', async () => {
      assert.equal(await page.$eval('[data-testid="me-referral-code"]', (el) => getComputedStyle(el).opacity), '0.6');
      const lift = await finger(page, cdp, 0.82);
      assert.equal((await tearState(page)).phase, 'rest');
      await lift();
      await page.waitForTimeout(600);
      assert.equal((await tearState(page)).phase, 'rest');
      assert.deepEqual(await dialogs(page), []);
      await page.tap(STUB);
      await page.waitForSelector('[data-testid="refer-page"]', { timeout: 3000 });
    });
    assert.deepEqual(problems, []);
    await page.close();
  }

  // ── A 320 px phone ────────────────────────────────────────────────────────────────────────
  {
    const narrow = await browser.newContext({ ...phone, viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
    const { page, problems } = await open(narrow, '?theme=forest');
    await shot(page, 'pass-320');
    await check('It all fits a 320 px phone: the code whole inside the stub, "Refer & earn" on its line, nothing wider than the screen', async () => {
      const seen = await page.evaluate(() => {
        const stub = document.querySelector('[data-testid="refer-row"]').getBoundingClientRect();
        const code = document.querySelector('[data-testid="me-referral-code"]').getBoundingClientRect();
        const buttons = [...document.querySelectorAll('.sellio-pass-button')].map((b) => b.scrollWidth <= b.clientWidth + 1);
        const title = document.querySelector('.sellio-pass-stub-title').getBoundingClientRect().height;
        return { codeInside: code.right <= stub.right - 12 && code.left > stub.left, wide: document.documentElement.scrollWidth, buttons, oneLine: title < 25 };
      });
      assert.ok(seen.codeInside, 'the code is whole');
      assert.equal(seen.wide, 320);
      assert.deepEqual(seen.buttons, [true, true], 'the buttons’ words fit');
      assert.ok(seen.oneLine, '"Refer & earn" keeps its line');
    });
    assert.deepEqual(problems, []);
    await narrow.close();
  }

  // ── Less motion asked for ─────────────────────────────────────────────────────────────────
  {
    const calm = await browser.newContext({ ...phone, reducedMotion: 'reduce' });
    const { page, problems, cdp } = await open(calm);
    await check('With less motion asked for: no shine; the stub stays still and a whole swipe opens Refer & earn at once', async () => {
      assert.equal(await page.$eval('.sellio-pass-shine', (el) => el.getAnimations().length), 0);
      const lift = await finger(page, cdp, 0.82);
      const pulled = await tearState(page);
      assert.equal(pulled.phase, 'pull');
      assert.equal(pulled.transform, 'none', 'it doesn’t move');
      const opacity = await page.$eval(STUB, (el) => getComputedStyle(el).opacity);
      await lift();
      await page.waitForSelector('[data-testid="refer-page"]', { timeout: 600 });
      assert.equal(opacity, '1', 'it never faded');
      assert.deepEqual(await page.evaluate(() => window.history.state?.usr), { torn: true });
    });
    assert.deepEqual(problems, []);
    await calm.close();
  }

  // ── The colours worked out for a shop (themeUtils) ────────────────────────────────────────
  {
    const page = await lively.newPage();
    await page.goto(`${base}/explore/me`);
    await page.waitForFunction(() => !!window.__theme);
    await check('Sellio’s palettes and its blue keep white words; light colours get dark ones; the shop’s colour reads as words on white', async () => {
      const seen = await page.evaluate(() => {
        const { COLOR_SETS, generateThemeVariables } = window.__theme;
        const lum = (triplet) => {
          const [r, g, b] = triplet.split(' ').map(Number).map((c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const read = ([dark, light]) => {
          const v = generateThemeVariables(dark, light);
          return { on: v['--color-on-primary'], ink: Math.round((1.05 / (lum(v['--color-primary-ink']) + 0.05)) * 10) / 10, fg: v['--primary-foreground'] };
        };
        return {
          palettes: COLOR_SETS.map((s) => read([s.dark, s.light]).on), sellio: read(['#3b82f6', '#9333ea']).on,
          amber: read(['#F59E0B', '#FEF3C7']), yellow: read(['#FACC15', '#FEF9C3']).on, mint: read(['#4ADE80', '#DCFCE7']).on,
          inks: [...COLOR_SETS.map((s) => read([s.dark, s.light]).ink), read(['#F59E0B', '#FEF3C7']).ink, read(['#FACC15', '#FEF9C3']).ink],
        };
      });
      assert.ok(seen.palettes.length === 8 && seen.palettes.every((on) => on === '255 255 255'), `palettes: ${seen.palettes.join(' | ')}`);
      assert.equal(seen.sellio, '255 255 255');
      assert.equal(seen.amber.on, '15 23 42');
      assert.equal(seen.amber.fg, '222 47% 11%', 'standard buttons too');
      assert.equal(seen.yellow, '15 23 42');
      assert.equal(seen.mint, '15 23 42');
      assert.ok(seen.inks.every((ratio) => ratio >= 4.5), `the colour as words on white: ${seen.inks.join(', ')}`);
    });
    await page.close();
  }
  await lively.close();
} finally {
  await browser.close();
  server.close();
}
console.log(`\n${passed} shop pass checks passed`);
