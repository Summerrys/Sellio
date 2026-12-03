// Refer & earn's top and the invite page (Alvin, 3 Dec 2026: "Use A · The stub, unfolded size, but
// place the QR code centered similar to B · QR first follow by the referral code below the QR. And
// 1 · Your ticket. So delete that current page of today with the wrong color tone."). Real Chromium
// as a phone with the app's built styles, the real Layout, Me, Refer & earn and invite page, with
// a home shop's stand-in data (Pandan & Co., code K7PWDZ):
//  - Refer & earn's top is the stub torn off Me's pass: white, the top corners notched and the
//    perforation's bites cut from its top edge (the page shows through them); Me's stub row (the
//    gift, Refer & earn, Invite another seller), then the QR in the middle, the code under it and
//    the link; about A's size;
//  - WhatsApp, Copy and Save QR: one row on a 360 px phone with every word whole; on a 320 px one
//    Save QR takes its own row rather than cutting a word; Copy copies the link; Save QR saves
//    sellio-invite-K7PWDZ.png (a browser) or puts it online and hands its address to the phone
//    (the app), only when tapped;
//  - torn off on Me, the stub lands at the top of Refer & earn (drop and fade), once: not on a tap,
//    not when Back and Forward bring the visit back, still (no movement) with less motion asked for;
//  - a code that can't be shared: dimmed, no QR, no buttons; a business: the "i" opens its sheet;
//  - the invite page, sellio.sg/r/CODE, in the app's look (no orange-pink left): the same torn stub
//    with who sent it and the code applied, "How will you sell?", a home shop's invitation with the
//    home shop first and the plans closed until asked, a business's with its plans open; signed
//    in, no Log in and the home shop's button opens the account's; it fits a 320 px phone;
//  - on an Android phone in a browser (lib/appStores.js's switch, on since Play version 283;
//    ?play=0 turns it off here), "Get the Sellio app" comes first: Google's own badge, in the
//    page's language and as Google's guidelines ask (size, clear space, its legal line in the
//    footer), opening Google Play with the code passed along, the browser's sign-up still below;
//    never on an iPhone (no App Store app yet), a computer, in Sellio's app, or while it's
//    switched off.
// Screenshots go to SHOTS (a folder), when it is set.
// Run: npm run build (for the styles), then
//      node verification/refer-ticket.browser.mjs /tmp/sellio-verification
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
const { PNG } = createRequire(path.join(app, 'package.json'))('pngjs');
const shots = process.env.SHOTS || '';
if (shots) await mkdir(shots, { recursive: true });

const assets = path.join(app, 'dist', 'assets');
const cssName = (await readdir(assets).catch(() => [])).find((file) => /^index-.*\.css$/.test(file));
if (!cssName) throw new Error('No built styles: run npm run build first (dist/assets/index-*.css).');
const css = await readFile(path.join(assets, cssName), 'utf8');
if (!css.includes('.sellio-ticket-face')) throw new Error('The built styles have no .sellio-ticket: run npm run build again.');
const logo = await readFile(path.join(app, 'public/branding/sellio-logo.webp'));
// Google's badge files, as the page gets them (esbuild's dataurl loader)
const BADGE_FILES = Object.fromEntries(await Promise.all(['en', 'zh', 'ms', 'id'].map(async (language) => [language,
  `data:image/jpeg;base64,${(await readFile(path.join(app, 'src/assets/badges', `google-play-${language}.jpg`))).toString('base64')}`])));
const PLAY_LEGAL = 'Google Play and the Google Play logo are trademarks of Google LLC.';

const LOGO = "data:image/svg+xml," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' fill='#65a30d'/><circle cx='50' cy='55' r='26' fill='#fef3c7'/></svg>");
// What the page was opened with decides the stand-ins: ?shop=business, ?code=used, ?who=out,
// ?inviter=business.
const mocks = {
  supabase: `
    const q = new URLSearchParams(location.search);
    export const SUPABASE_URL = 'https://x.invalid';
    window.__uploads = [];
    const used = q.get('code') === 'used';
    const answers = {
      chat_unread: () => ({ buying: 0, selling: 0, by_tenant: {}, archived: { buying: { chats: 0, unread: 0 }, selling: { chats: 0, unread: 0 }, by_tenant: {} } }),
      chat_list: () => [],
      my_purchase_summary: () => [{ ongoing: 0, total: 0 }],
      am_i_moderator: () => false,
      am_i_sellio_admin: () => false,
      shop_rating_overview: () => [{ rating: 4.9, rating_count: 12, last_7_days: 1 }],
      referral_overview: () => ({ code: 'K7PWDZ', link: 'https://sellio.sg/r/K7PWDZ', homeShop: q.get('shop') !== 'business', canShare: !used,
        invited: { waiting: 0, sellers: used ? 1 : 0, businesses: 0, coins: used ? 50 : 0 }, coins: { free: 50, merchant: 100 },
        uses: q.get('shop') === 'business' ? null : { limit: 1, left: used ? 0 : 1 }, balance: 30 }),
      referral_dashboard: () => ({ joined: false, joiningOpen: false, canJoin: false, termsVersion: '2026-11-draft',
        rates: { monthly: 0.03, yearly: 0.05, friendMonthly: 0.01, friendYearly: 0.03, milestoneShops: 10 } }),
      referral_code_info: () => ({ found: true, code: 'K7PWDZ', shopName: 'Pandan & Co.', firstName: 'Mei', logoUrl: ${JSON.stringify(LOGO)},
        whatsapp: '6591234567', homeShop: q.get('inviter') !== 'business', distributor: q.get('inviter') === 'business' }),
      my_profile_photo: () => null,
    };
    const query = () => {
      const chain = new Proxy({}, { get(_, key) {
        if (key === 'then') return (ok, no) => Promise.resolve({ data: [], error: null, count: 0 }).then(ok, no);
        return () => chain;
      } });
      return chain;
    };
    const channel = { on() { return channel; }, subscribe() { return channel; }, unsubscribe() {}, send() {} };
    const session = { user: { id: 'u2', email: 'mei@example.com' }, access_token: 'x' };
    const bucket = (name) => ({
      upload: async (path, blob, options) => { window.__uploads.push({ bucket: name, path, type: blob.type, size: blob.size, options }); return { error: null }; },
      getPublicUrl: (path, options = {}) => ({ data: { publicUrl: 'https://files.example.invalid/' + name + '/' + path + (options.download ? '?download=' + options.download : '') } }),
    });
    const client = {
      rpc: async (name) => { await new Promise((r) => setTimeout(r, 30)); return { data: answers[name] ? answers[name]() : null, error: null }; },
      from: query,
      auth: { getSession: async () => ({ data: { session } }), getUser: async () => ({ data: { user: session.user } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({}) },
      storage: { from: bucket },
      channel: () => channel, removeChannel() {},
    };
    export const getSupabase = async () => client;
    export const supabase = client;`,
  appUser: `
    import React from 'react';
    const out = new URLSearchParams(location.search).get('who') === 'out';
    const appUser = out ? null : { id: 'u2', tenant_id: 't2', full_name: 'Mei Tan', email: 'mei@example.com', role: 'user' };
    const AppUserContext = React.createContext(null);
    export const useAppUser = () => ({ appUser, clearAppUser() {} });
    export function AppUserProvider({ children }) { return children; }
    export default AppUserContext;`,
  tenant: `
    import React from 'react';
    const business = new URLSearchParams(location.search).get('shop') === 'business';
    const tenant = { id: 't2', name: business ? 'Kopi Corner' : 'Pandan & Co.', slug: 'pandan-co', logo_url: ${JSON.stringify(LOGO)}, seller_type: business ? 'merchant' : 'individual',
      industry: 'fnb', currency: 'SGD', status: 'active', has_used_trial: true };
    const state = { user: { email: 'mei@example.com', role: 'user', has_seen_tour: true, tour_progress: {} }, tenantUser: { role: 'owner', status: 'active' }, tenantId: 't2', tenant,
      noStore: false, isOwner: true, isSuperAdmin: false, isLoading: false, subscription: business ? { status: 'active', tier: 'growth' } : null,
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
      import Refer from '@/pages/Refer';
      import ReferralInvite from '@/pages/ReferralInvite';
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
      const e = React.createElement;
      const wrap = (page) => e(Layout, { currentPageName: 'Explore' }, page);
      createRoot(document.getElementById('root')).render(e(QueryClientProvider, { client },
        e(BrowserRouter, null, e(Routes, null,
          e(Route, { path: '/explore/me', element: wrap(e(ExploreMe)) }),
          e(Route, { path: '/refer', element: wrap(e(Refer)) }),
          e(Route, { path: '/refer-alone', element: e(Refer) }),
          e(Route, { path: '/r/:code', element: e(ReferralInvite) })))));
    `,
  },
  bundle: true, write: false, format: 'iife', platform: 'browser', alias: { '@': path.join(app, 'src') }, jsx: 'automatic',
  loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  plugins: [{ name: 'refer-ticket-mocks', setup(b) {
    for (const [filter, key] of map) b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
    // The real lib/appStores.js, its switch on as it ships, off with ?play=0
    b.onLoad({ filter: /src\/lib\/appStores\.js$/ }, async (args) => {
      const source = await readFile(args.path, 'utf8');
      const on = 'export const PLAY_CARRIES_INVITE = true;';
      if (!source.includes(on)) throw new Error('lib/appStores.js no longer has the switch on, as this test expects');
      return { loader: 'js', resolveDir: path.dirname(args.path), contents: source.replace(on, "export const PLAY_CARRIES_INVITE = new URLSearchParams(location.search).get('play') !== '0';") };
    });
    b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'jsx', contents: mocks[args.path], resolveDir: app }));
  } }],
});
const script = out.outputFiles[0].text;
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
  <script>try { localStorage.setItem('sellio_sound_alerts_t2', 'false'); } catch {}</script></head>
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
const shot = async (page, name, options = {}) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`), ...options }); };
const TICKET = '[data-testid="refer-code-card"]';
const STUB = '[data-testid="refer-row"]';

// A finger on Me's stub (CDP touch events): sideways by a share of the stub's width.
async function swipeStub(page, cdp, part = 0.82) {
  const box = await page.$eval(STUB, (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; });
  const x0 = Math.round(box.left + 40);
  const y0 = Math.round(box.top + box.height / 2);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] });
  for (let i = 1; i <= 30; i += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: Math.round(x0 + box.width * part * (i / 30)), y: y0 + Math.round(4 * (i / 30)), id: 1 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

// Pixels of a part of the screen (device pixels at scale 1): [r, g, b] at x, y of the page.
async function pixels(page, clip) {
  const png = PNG.sync.read(await page.screenshot({ clip }));
  return (x, y) => {
    const i = ((Math.round(y - clip.y) * png.width) + Math.round(x - clip.x)) * 4;
    return [png.data[i], png.data[i + 1], png.data[i + 2]];
  };
}
// The torn shape: holes (the page shows) at the corner notches and the bites, white between.
async function tornEdge(page, faceSelector) {
  const face = await page.$eval(faceSelector, (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width }; });
  const x = Math.round(face.x);
  const y = Math.round(face.y);
  const at = await pixels(page, { x: x - 2, y: y - 2, width: Math.round(face.width) + 4, height: 30 });
  const white = (p) => p.every((v) => v >= 254);
  return {
    notchLeft: !white(at(x + 2, y + 2)), notchRight: !white(at(x + face.width - 3, y + 2)),
    bites: [5, 6, 7, 8].map((k) => !white(at(x + 6 + 12 * k, y + 1))),
    between: [5, 6, 7, 8].map((k) => white(at(x + 12 * k, y + 1))),
    body: white(at(x + face.width / 2, y + 22)),
  };
}

let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' }); }
const phone = { viewport: { width: 360, height: 780 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, permissions: ['clipboard-read', 'clipboard-write'] };
async function open(context, url) {
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error)));
  await page.goto(base + url);
  return { page, problems, cdp: await context.newCDPSession(page) };
}
try {
  // ── Refer & earn, a home shop, opened with a tap ────────────────────────────────────────────
  const lively = await browser.newContext({ ...phone, reducedMotion: 'no-preference', acceptDownloads: true });
  {
    const { page, problems } = await open(lively, '/refer');
    await page.waitForSelector(`${TICKET} [data-testid="refer-qr"]`);
    await page.waitForTimeout(700);
    await shot(page, 'refer-top');
    await shot(page, 'refer-page', { fullPage: true });
    await check('The top is the stub torn off: white, the corners notched and the perforation’s bites cut from its top edge', async () => {
      const edge = await tornEdge(page, `${TICKET} .sellio-ticket-face`);
      assert.deepEqual(edge, { notchLeft: true, notchRight: true, bites: [true, true, true, true], between: [true, true, true, true], body: true }, JSON.stringify(edge));
    });
    await check('Me’s stub row, then the QR in the middle, the code under it, then the link: about A’s size', async () => {
      const seen = await page.evaluate((sel) => {
        const box = (el) => el.getBoundingClientRect();
        const card = box(document.querySelector(sel));
        const qr = box(document.querySelector('[data-testid="refer-qr"]'));
        const code = document.querySelector('[data-testid="refer-code"]');
        const link = code.nextElementSibling;
        return {
          row: document.querySelector(`${sel} .sellio-pass-stub-title`).textContent + ' · ' + document.querySelector(`${sel} .sellio-pass-stub-line`).textContent,
          qrMiddle: Math.abs((qr.left + qr.right) / 2 - (card.left + card.right) / 2), qrSize: Math.round(qr.width),
          codeUnder: box(code).top - qr.bottom, code: code.textContent, codeMiddle: Math.abs((box(code).left + box(code).right) / 2 - (card.left + card.right) / 2),
          link: link.textContent, linkUnder: box(link).top >= box(code).bottom - 1, height: Math.round(card.height),
        };
      }, TICKET);
      assert.equal(seen.row, 'Refer & earn · Invite another seller');
      assert.ok(seen.qrMiddle <= 1, `the QR in the middle (${seen.qrMiddle}px off)`);
      assert.equal(seen.qrSize, 116);
      assert.ok(seen.codeUnder >= 4 && seen.codeUnder <= 24, `the code right under the QR (${seen.codeUnder}px)`);
      assert.equal(seen.code, 'K7PWDZ');
      assert.ok(seen.codeMiddle <= 3, `the code in the middle (${seen.codeMiddle}px off)`);
      assert.equal(seen.link, 'sellio.sg/r/K7PWDZ');
      assert.ok(seen.linkUnder);
      assert.ok(seen.height >= 360 && seen.height <= 430, `A's size, not B's (${seen.height}px tall; A 346, B 499)`);
    });
    await check('WhatsApp, Copy and Save QR: one row on a 360 px phone, every word whole', async () => {
      const buttons = await page.$$eval(`${TICKET} .sellio-ticket-button`, (els) => els.map((el) => ({
        text: el.textContent, top: Math.round(el.getBoundingClientRect().top), height: Math.round(el.getBoundingClientRect().height), whole: el.scrollWidth <= el.clientWidth + 1,
      })));
      assert.deepEqual(buttons.map((b) => b.text), ['WhatsApp', 'Copy', 'Save QR']);
      assert.equal(new Set(buttons.map((b) => b.top)).size, 1, 'one row');
      assert.ok(buttons.every((b) => b.whole && b.height === 44), JSON.stringify(buttons));
      const wa = await page.$eval('[data-testid="refer-card-whatsapp"]', (el) => decodeURIComponent(el.href.split('text=')[1]));
      assert.equal(wa, 'Hi! I sell from home with Pandan & Co. on Sellio. Open your own shop free with my link: https://sellio.sg/r/K7PWDZ');
    });
    await check('Copy copies the link and says Copied; Save QR saves sellio-invite-K7PWDZ.png', async () => {
      await page.click('[data-testid="refer-copy"]');
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'https://sellio.sg/r/K7PWDZ');
      assert.equal(await page.textContent('[data-testid="refer-copy"]'), 'Copied');
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid="refer-save-qr"]')]);
      assert.equal(download.suggestedFilename(), 'sellio-invite-K7PWDZ.png');
      assert.deepEqual(await page.evaluate(() => window.__uploads), [], 'nothing put online in a browser');
    });
    await check('Opened with a tap, not torn off: no landing; the 60 days on the coins card', async () => {
      assert.equal(await page.$eval(TICKET, (el) => el.hasAttribute('data-landing')), false);
      assert.deepEqual(await page.$eval('.sellio-ticket', (el) => el.getAnimations().length), 0);
      assert.match(await page.textContent('[data-testid="refer-window"]'), /^Owners who sign up within 60 days/);
      assert.equal(await page.$('[data-testid="refer-share-sheet"]'), null);
    });
    assert.deepEqual(problems, [], 'no errors on the page');
    await page.close();
  }

  // ── Torn off on Me: the stub lands on Refer & earn, once ────────────────────────────────────
  {
    const { page, problems, cdp } = await open(lively, '/explore/me');
    await page.waitForSelector(STUB);
    await page.waitForTimeout(400);
    await check('Torn off on Me, the stub lands at the top of Refer & earn (drops and fades in)', async () => {
      await swipeStub(page, cdp);
      await page.waitForSelector(TICKET, { timeout: 3000 });
      const seen = await page.$eval(TICKET, (el) => ({ landing: el.hasAttribute('data-landing'), animations: el.closest('.sellio-ticket').getAnimations().map((a) => a.animationName).sort() }));
      await page.waitForTimeout(120);
      await shot(page, 'refer-landing');
      assert.deepEqual(seen, { landing: true, animations: ['sellio-ticket-drop', 'sellio-ticket-fade'] });
      await page.waitForTimeout(700);
      assert.equal(await page.$eval('.sellio-ticket', (el) => getComputedStyle(el).opacity), '1');
    });
    await check('Back to Me and Forward again: the visit comes back without landing again; Me has its stub', async () => {
      await page.goBack();
      await page.waitForSelector(STUB);
      assert.equal(await page.$eval(STUB, (el) => el.dataset.tear), 'rest');
      await page.goForward();
      await page.waitForSelector(TICKET);
      assert.equal(await page.$eval(TICKET, (el) => el.hasAttribute('data-landing')), false);
    });
    assert.deepEqual(problems, []);
    await page.close();
  }
  {
    const calm = await browser.newContext({ ...phone, reducedMotion: 'reduce' });
    const { page, problems, cdp } = await open(calm, '/explore/me');
    await page.waitForSelector(STUB);
    await check('With less motion asked for: torn off, Refer & earn opens at once and the stub doesn’t move in', async () => {
      await swipeStub(page, cdp);
      await page.waitForSelector(TICKET, { timeout: 1500 });
      assert.deepEqual(await page.$eval(TICKET, (el) => ({ landing: el.hasAttribute('data-landing'), animations: el.closest('.sellio-ticket').getAnimations().length })), { landing: true, animations: 0 });
    });
    assert.deepEqual(problems, []);
    await calm.close();
  }

  // ── A code that can't be shared; a business ─────────────────────────────────────────────────
  {
    const { page, problems } = await open(lively, '/refer?code=used');
    await page.waitForSelector(TICKET);
    await page.waitForTimeout(300);
    await shot(page, 'refer-used');
    await check('A code that has earned its coins: dimmed, no QR, no buttons, and says so', async () => {
      const seen = await page.evaluate((sel) => ({
        qr: !!document.querySelector(`${sel} [data-testid="refer-qr"], ${sel} .sellio-ticket-qr`), buttons: document.querySelectorAll(`${sel} .sellio-ticket-button`).length,
        opacity: getComputedStyle(document.querySelector('[data-testid="refer-code"]')).opacity, note: document.querySelector('[data-testid="refer-code-used"]')?.textContent,
      }), TICKET);
      assert.deepEqual(seen, { qr: false, buttons: 0, opacity: '0.6', note: 'Your code has earned its coins. Thank you for bringing someone to Sellio!' });
    });
    assert.deepEqual(problems, []);
    await page.close();
  }
  {
    const { page, problems } = await open(lively, '/refer?shop=business');
    await page.waitForSelector(`${TICKET} [data-testid="refer-qr"]`);
    await page.waitForTimeout(300);
    await shot(page, 'refer-business');
    await check('A business: no "earns once" line, and the "i" (44 px) opens how Refer & earn works', async () => {
      assert.equal(await page.$(`${TICKET} .sellio-ticket-note`), null);
      const info = await page.$eval('[data-testid="refer-info"]', (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), el.getAttribute('aria-label')]; });
      assert.deepEqual(info, [44, 44, 'How Refer & earn works']);
      await page.click('[data-testid="refer-info"]');
      await page.waitForSelector('[role="dialog"]');
    });
    assert.deepEqual(problems, []);
    await page.close();
  }

  // ── In Sellio's app: Save QR puts the picture online when tapped, then hands it to the phone ─
  {
    const inApp = await browser.newContext({ ...phone, reducedMotion: 'reduce' });
    await inApp.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }; });
    const handed = [];
    await inApp.route('https://files.example.invalid/**', (route) => { handed.push(route.request().url()); route.fulfill({ status: 200, contentType: 'text/html', body: '<p>file</p>' }); });
    const { page, problems } = await open(inApp, '/refer-alone');
    await page.waitForSelector(`${TICKET} [data-testid="refer-qr"]`);
    await check('In the app: Save QR is a button; nothing goes online until it’s tapped, then the picture does and the phone gets its address', async () => {
      assert.equal(await page.$eval('[data-testid="refer-save-qr"]', (el) => el.tagName), 'BUTTON');
      assert.deepEqual(await page.evaluate(() => window.__uploads), []);
      await page.click('[data-testid="refer-save-qr"]');
      await page.waitForURL('https://files.example.invalid/**', { timeout: 3000 });
      assert.deepEqual(handed, ['https://files.example.invalid/product-images/t2/share/sellio-invite-K7PWDZ.png?download=sellio-invite-K7PWDZ.png']);
    });
    assert.deepEqual(problems, []);
    await inApp.close();
  }

  // ── A 320 px phone ──────────────────────────────────────────────────────────────────────────
  {
    const narrow = await browser.newContext({ ...phone, viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
    const { page, problems } = await open(narrow, '/refer');
    await page.waitForSelector(`${TICKET} [data-testid="refer-qr"]`);
    await page.waitForTimeout(300);
    await shot(page, 'refer-320');
    await check('A 320 px phone: Save QR takes its own row rather than cutting a word; nothing wider than the screen', async () => {
      const seen = await page.evaluate((sel) => ({
        wide: document.documentElement.scrollWidth,
        buttons: [...document.querySelectorAll(`${sel} .sellio-ticket-button`)].map((el) => ({ whole: el.scrollWidth <= el.clientWidth + 1, top: Math.round(el.getBoundingClientRect().top) })),
      }), TICKET);
      assert.equal(seen.wide, 320);
      assert.ok(seen.buttons.every((b) => b.whole), 'every word whole');
      assert.equal(seen.buttons[0].top, seen.buttons[1].top, 'WhatsApp and Copy on a row');
      assert.ok(seen.buttons[2].top > seen.buttons[0].top, 'Save QR on the next');
    });
    assert.deepEqual(problems, []);
    await narrow.close();
  }

  // ── The invite page ─────────────────────────────────────────────────────────────────────────
  const WARM = ['rgb(190, 24, 93)', 'rgb(194, 65, 12)', 'rgb(126, 34, 206)', 'rgb(31, 21, 48)', 'rgb(91, 84, 112)', 'rgb(253, 247, 251)', 'rgb(255, 247, 237)', 'rgb(250, 247, 253)'];
  const warmLeft = (page) => page.evaluate((warm) => [...document.querySelectorAll('[data-testid="referral-invite"] *')].flatMap((el) => {
    const style = getComputedStyle(el);
    return [style.color, style.backgroundColor, style.borderTopColor].filter((c) => warm.includes(c)).map((c) => `${el.tagName}.${el.className}: ${c}`)
      .concat(/c2410c|be185d|7e22ce/i.test(el.getAttribute('style') || '') ? [`${el.tagName}: ${el.getAttribute('style')}`] : []);
  }), WARM);
  {
    const { page, problems } = await open(lively, '/r/K7PWDZ?who=out');
    await page.waitForSelector('[data-testid="invite-from"]');
    await page.waitForTimeout(500);
    await shot(page, 'invite-top');
    await shot(page, 'invite-page', { fullPage: true });
    await check('The invite page in the app’s look: Explore’s grey page and header, no orange-pink left', async () => {
      const seen = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="referral-invite"]');
        const header = root.querySelector('header');
        return { page: getComputedStyle(root).backgroundColor, sticky: getComputedStyle(header).position, logo: !!header.querySelector('img[alt="Sellio"]'),
          login: [...header.querySelectorAll('a')].map((a) => a.textContent).includes('Log in'), language: !!header.querySelector('button[aria-haspopup="menu"]') };
      });
      assert.deepEqual(seen, { page: 'rgb(243, 244, 247)', sticky: 'sticky', logo: true, login: true, language: true });
      assert.deepEqual(await warmLeft(page), []);
    });
    await check('Its top is the same torn stub: who sent it, "Code applied" and the code', async () => {
      const edge = await tornEdge(page, '[data-testid="invite-from"] .sellio-ticket-face');
      assert.deepEqual(edge, { notchLeft: true, notchRight: true, bites: [true, true, true, true], between: [true, true, true, true], body: true }, JSON.stringify(edge));
      assert.equal(await page.textContent('[data-testid="invite-from"] p'), 'Mei from Pandan & Co. invited you to Sellio.');
      assert.equal(await page.textContent('[data-testid="invite-applied"]'), 'Code applied');
      assert.equal(await page.textContent('[data-testid="invite-code"]'), 'K7PWDZ');
    });
    await check('A home shop’s invitation: "How will you sell?", the home shop first, the plans closed until asked', async () => {
      const order = await page.$$eval('main h2, main h3', (els) => els.map((el) => el.textContent));
      assert.deepEqual(order, ['How will you sell?', 'Sell from home', 'Run a business', 'Want help setting up?']);
      assert.equal(await page.$$eval('[data-testid="invite-trial"]', (els) => els.length), 0);
      assert.equal(await page.getAttribute('[data-testid="invite-home-shop-start"]', 'href'), '/Join?ref=K7PWDZ');
      await page.click('[data-testid="invite-plans-toggle"]');
      assert.equal(await page.$$eval('[data-testid="invite-trial"]', (els) => els.length), 3);
      assert.equal(await page.textContent('[data-testid="invite-plans-toggle"]'), 'Hide plans');
      await page.click('[role="radio"]:has-text("Yearly")');
      assert.match(await page.textContent('[data-plan="starter"]'), /S\$390\/year/);
      await shot(page, 'invite-plans', { fullPage: true });
      assert.deepEqual(await warmLeft(page), [], 'the plans too');
    });
    assert.deepEqual(problems, []);
    await page.close();
  }
  {
    const { page, problems } = await open(lively, '/r/K7PWDZ?inviter=business');
    await page.waitForSelector('[data-testid="invite-from"]');
    await page.waitForTimeout(300);
    await shot(page, 'invite-business', { fullPage: true });
    await check('A business’s invitation, signed in: the business first with its plans open; no Log in; the home shop opens the account’s', async () => {
      const order = await page.$$eval('main h3, main h4', (els) => els.map((el) => el.textContent));
      assert.deepEqual(order.slice(0, 5), ['Run a business', 'Starter', 'Growth', 'Professional', 'Sell from home']);
      assert.equal(await page.$$eval('[data-testid="invite-trial"]', (els) => els.length), 3);
      assert.equal(await page.$('header a:has-text("Log in")'), null);
      assert.equal(await page.getAttribute('[data-testid="invite-home-shop-start"]', 'href'), '/Account?ref=K7PWDZ');
      assert.match(await page.textContent('[data-testid="invite-disclosure"]'), /earns a commission/);
    });
    assert.deepEqual(problems, []);
    await page.close();
  }
  // ── Get the Sellio app (an Android phone in a browser) ───────────────────────────────────────
  const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
  {
    // SHOTS_DPR=3: the badge's screenshots as sharp as a phone's screen (these checks measure CSS pixels)
    const android = await browser.newContext({ ...phone, deviceScaleFactor: Number(process.env.SHOTS_DPR) || 1, userAgent: ANDROID });
    const { page, problems } = await open(android, '/r/K7PWDZ?who=out');
    await page.waitForSelector('[data-testid="invite-app"]');
    await page.waitForTimeout(300);
    await shot(page, 'invite-get-app', { fullPage: true });
    await check('On an Android phone: "Get the Sellio app" under the stub, Google Play with the code passed along, the browser’s sign-up still below', async () => {
      const seen = await page.evaluate(() => {
        const card = document.querySelector('[data-testid="invite-app"]');
        const stub = document.querySelector('[data-testid="invite-from"]').closest('.sellio-ticket');
        const heading = document.getElementById('how-to-sell');
        const get = card.querySelector('[data-testid="invite-get-app"]');
        const after = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        return { order: after(stub, card) && after(card, heading), title: card.querySelector('h3').textContent, line: card.querySelector('p + p, div + p')?.textContent,
          href: get.getAttribute('href'), target: get.getAttribute('target'), words: get.textContent, alt: get.querySelector('img')?.alt,
          browser: [...document.querySelectorAll('a[href="#how-to-sell"]')].map((a) => a.closest('p').textContent),
          legal: document.querySelector('[data-testid="invite-play-legal"]')?.textContent };
      });
      assert.deepEqual(seen, {
        order: true, title: 'Get the Sellio app', line: 'Open your shop in the app. Your code K7PWDZ goes with you.',
        href: 'https://play.google.com/store/apps/details?id=com.base6985959ce9aaceadb8b7cc41.app&referrer=ref%3DK7PWDZ', target: '_blank', words: '', alt: 'Get it on Google Play',
        browser: ['or carry on in the browser below'], legal: PLAY_LEGAL,
      });
      await page.click('a[href="#how-to-sell"]');
      await page.waitForTimeout(400);
      const top = await page.$eval('#how-to-sell', (el) => Math.round(el.getBoundingClientRect().top));
      assert.ok(top >= 48 && top < 140, `"carry on in the browser" goes to How will you sell? (${top}px from the top, under the header)`);
      assert.deepEqual(await warmLeft(page), []);
    });
    await check('Google’s own badge, as Google asks: the file as provided, 48 px tall (at least 28), never stretched, a quarter of its height clear all round', async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      const badge = await page.evaluate(() => {
        const img = document.querySelector('[data-testid="invite-get-app"] img');
        const card = document.querySelector('[data-testid="invite-app"]').getBoundingClientRect();
        const r = img.getBoundingClientRect();
        const above = img.closest('a').previousElementSibling.getBoundingClientRect();
        return { src: img.getAttribute('src'), language: img.dataset.badge, natural: [img.naturalWidth, img.naturalHeight], height: r.height, ratio: r.width / r.height,
          clear: { above: r.top - above.bottom, below: card.bottom - r.bottom, left: r.left - card.left, right: card.right - r.right } };
      });
      assert.ok(badge.src === BADGE_FILES.en, 'the English badge file, as provided');
      assert.equal(badge.language, 'en');
      assert.deepEqual(badge.natural, [478, 142]);
      assert.equal(badge.height, 48);
      assert.ok(Math.abs(badge.ratio - 478 / 142) < 0.005, `not stretched (${badge.ratio.toFixed(4)} against ${(478 / 142).toFixed(4)})`);
      for (const [side, gap] of Object.entries(badge.clear)) assert.ok(gap >= 12, `clear space ${side}: ${gap.toFixed(1)}px, at least a quarter of 48`);
      assert.ok(Math.abs(badge.clear.left - badge.clear.right) <= 1, 'centred in the card');
    });
    assert.deepEqual(problems, []);
    await android.close();
  }
  await check('In 中文, Bahasa Melayu and Bahasa Indonesia: that language’s badge, its words as the badge’s text for screen readers', async () => {
    for (const language of ['zh', 'ms', 'id']) {
      const context = await browser.newContext({ ...phone, deviceScaleFactor: Number(process.env.SHOTS_DPR) || 1, userAgent: ANDROID });
      await context.addInitScript((chosen) => { localStorage.setItem('sellio_app_language', chosen); }, language);
      const { page, problems } = await open(context, '/r/K7PWDZ?who=out');
      await page.waitForSelector('[data-testid="invite-get-app"] img');
      await page.waitForFunction(() => document.querySelector('[data-testid="invite-get-app"] img').complete);
      const seen = await page.$eval('[data-testid="invite-get-app"] img', (img) => ({ language: img.dataset.badge, alt: img.alt, natural: [img.naturalWidth, img.naturalHeight], file: img.getAttribute('src') }));
      const words = JSON.parse(await readFile(path.join(app, 'src/locales', language, 'signup.json'), 'utf8'));
      assert.ok(seen.file === BADGE_FILES[language], `${language}: that language's badge file`);
      assert.deepEqual({ ...seen, file: undefined }, { language, alt: words['Get it on Google Play'], natural: [478, 142], file: undefined }, language);
      assert.equal(await page.$eval('[data-testid="invite-play-legal"]', (el) => el.textContent), PLAY_LEGAL, `${language}: Google's legal line`);
      await page.waitForTimeout(200);
      await shot(page, `invite-get-app-${language}`, { fullPage: true });
      assert.deepEqual(problems, [], language);
      await context.close();
    }
  });
  await check('Never on an iPhone (no App Store app yet), a computer, in Sellio’s app, or while it’s switched off', async () => {
    const cases = [['iPhone', { userAgent: IPHONE }, ''], ['computer', {}, ''], ['Android, switched off', { userAgent: ANDROID }, '?play=0']];
    for (const [name, options, query] of cases) {
      const context = await browser.newContext({ ...phone, ...options });
      const { page } = await open(context, `/r/K7PWDZ${query ? `${query}&who=out` : '?who=out'}`);
      await page.waitForSelector('[data-testid="invite-from"]');
      assert.equal(await page.$('[data-testid="invite-app"]'), null, name);
      assert.equal(await page.$('[data-testid="invite-play-legal"]'), null, `${name}: no Google Play line without the badge`);
      await context.close();
    }
    const inApp = await browser.newContext({ ...phone, userAgent: ANDROID });
    await inApp.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }; });
    const { page } = await open(inApp, '/r/K7PWDZ');
    await page.waitForSelector('[data-testid="invite-from"]');
    assert.equal(await page.$('[data-testid="invite-app"]'), null, 'in Sellio’s app');
    await inApp.close();
  });
  {
    const narrow = await browser.newContext({ ...phone, viewport: { width: 320, height: 640 } });
    const { page, problems } = await open(narrow, '/r/K7PWDZ?who=out');
    await page.waitForSelector('[data-testid="invite-from"]');
    await page.waitForTimeout(300);
    await shot(page, 'invite-320', { fullPage: true });
    await check('The invite page fits a 320 px phone: the code whole on the stub, nothing wider than the screen', async () => {
      const seen = await page.evaluate(() => {
        const stub = document.querySelector('[data-testid="invite-from"]').getBoundingClientRect();
        const code = document.querySelector('[data-testid="invite-code"]').getBoundingClientRect();
        return { wide: document.documentElement.scrollWidth, inside: code.right <= stub.right - 12 && code.left > stub.left };
      });
      assert.deepEqual(seen, { wide: 320, inside: true });
    });
    assert.deepEqual(problems, []);
    await narrow.close();
  }
  await lively.close();
} finally {
  await browser.close();
  server.close();
}
console.log(`\n${passed} refer ticket checks passed`);
