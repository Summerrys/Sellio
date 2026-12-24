// Explore's tab headers (Alvin, 30 Nov 2026: "The explore page top header bar where the notification
// icon is, the listing, chat and Me should be the same as the explore page ... The spot are not the
// same now"; then "The color don't have to be the same ... the placing of the icons etc should be
// consistent"). Real Chromium, the app's built styles, the real pages (Explore, My listings, Chats,
// Archived chats, Me, Cart, My likes) with a home seller's stand-in data:
//  - the bell sits on exactly the same spot on Explore, My listings, Chats, Archived chats and Me,
//    on a 360 px phone, on a 320 px phone with the text at 130% (two ways), and on a computer;
//  - every tab header's top row is Explore's (the shared HeaderRow): at the top, 48 px tall;
//  - each header keeps its own colour: the tabs' white with the line under it, Explore's wash;
//  - My listings' select bar (press and hold a listing) sits right under the shorter header.
// The tabs' row was 56 px tall before, with the bell 4 px lower: this fails on that version.
// Screenshots go to SHOTS (a folder), when it is set; they are taken before the checks.
// Run: npm run build (for the styles), then
//      node verification/explore-tab-headers.browser.mjs /tmp/sellio-verification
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

// ── Stand-ins: the database, the signed-in home seller and their shop ──────────────────────────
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
      image_url: pic(i), shop_id: 's' + (i % 3), shop_name: shops[i % 3][0], shop_slug: 's' + (i % 3), shop_type: 'individual' }));
    const shopRows = shops.map(([name, currency], i) => ({ shop_id: 's' + i, shop_name: name, shop_slug: 's' + i, item_count: 3 + i * 3, currency,
      shop_type: 'individual', picks: feed.filter((r) => r.shop_id === 's' + i).slice(0, 3).map((r, k) => ({ id: r.product_id, name: r.product_name, price: r.price, image_url: pic(i + k) })) }));
    const mine = [['Pandan chiffon cake', 18], ['Burnt Basque cheesecake', 32], ['Kuih lapis (box of 10)', 12], ['Butter cookies tin', 15], ['Ondeh ondeh (12 pcs)', 9], ['Banana loaf', 14]]
      .map(([name, price], i) => ({ id: 'm' + i, tenant_id: 't1', name, price, compare_at_price: null, image_url: pic(i + 1), is_active: true, track_inventory: false,
        stock_quantity: null, category_id: null, sort_order: i + 1, created_date: at(i * 20 + 2), description: '' }));
    const tables = { products: mine, categories: [], tenants: [{ id: 't1', name: "Mei's Bakes", slug: 'meis-bakes', seller_type: 'individual', currency: 'SGD' }] };
    const chats = [
      { id: 'c1', box: 'selling', buyer_name: 'Jason Lim', product_name: 'Pandan chiffon cake', product_image_url: pic(1), last_message_preview: 'Can I collect at 6pm today?', last_message_at: at(0.15), unread: 2, online: true },
      { id: 'c2', box: 'buying', shop_name: 'Bake Habit', product_name: 'Glass cake stand', product_image_url: pic(3), last_message_preview: 'Yes, it’s still available!', last_message_at: at(1.2), unread: 1 },
      { id: 'c3', box: 'selling', buyer_name: 'Aisha', product_name: 'Kuih lapis (box of 10)', product_image_url: pic(3), last_message_preview: 'Thank you! See you tomorrow', from_me: true, last_message_at: at(26), unread: 0 },
      { id: 'c4', box: 'buying', shop_name: 'Kuih Mak Teh', product_name: 'Kuih seri muka', product_image_url: pic(2), last_message_preview: 'Order received, thanks', last_message_at: at(75), unread: 0 },
    ];
    const archived = [{ id: 'c9', box: 'selling', buyer_name: 'Daniel', product_name: 'Banana loaf', product_image_url: pic(2), last_message_preview: 'No worries, maybe next time', last_message_at: at(240), unread: 0 }];
    const liked = ['Lemon tart', 'Brownies', 'Kuih seri muka', 'Glass cake stand'].map((name, i) => ({ product_id: 'l' + i, product_name: name, price: 5 + i * 3,
      currency: 'SGD', image_url: pic(i + 2), shop_name: shops[i % 3][0], available: true }));
    const answers = {
      explore_feed: (a) => feed.slice(a.p_offset || 0, (a.p_offset || 0) + (a.p_limit || 24)),
      explore_search: (a) => feed.map((r) => ({ ...r, total_count: feed.length })).slice(a.p_offset || 0, (a.p_offset || 0) + (a.p_limit || 24)),
      explore_shops: () => shopRows,
      explore_suggest: () => ({ suggestion: null, popular: [] }),
      chat_unread: () => ({ buying: 1, selling: 2, by_tenant: { t1: 2 }, archived: { buying: { chats: 0, unread: 0 }, selling: { chats: 1, unread: 0 }, by_tenant: {} } }),
      chat_list: (a) => (a.p_archived ? archived : chats).filter((c) => a.p_box === 'all' || c.box === a.p_box),
      my_purchase_summary: () => [{ ongoing: 1, total: 4 }],
      am_i_moderator: () => false,
      am_i_sellio_admin: () => false,
      shop_rating_overview: () => [{ rating: 4.8, rating_count: 12, last_7_days: 2 }],
      referral_overview: () => ({ code: 'MEIBAKES', invited: { waiting: 0, sellers: 1, businesses: 0 } }),
      my_liked_listings: () => liked,
      my_profile_photo: () => null,
    };
    const query = (table) => {
      let single = false;
      const rows = () => tables[table] || [];
      const chain = new Proxy({}, { get(_, key) {
        if (key === 'then') return (ok, no) => Promise.resolve(single ? { data: rows()[0] || null, error: null } : { data: rows(), error: null, count: rows().length }).then(ok, no);
        if (key === 'single' || key === 'maybeSingle') return () => { single = true; return chain; };
        return () => chain;
      } });
      return chain;
    };
    const channel = { on() { return channel; }, subscribe() { return channel; }, unsubscribe() {}, send() {} };
    const session = { user: { id: 'u1', email: 'mei.tan@example.com' }, access_token: 'x' };
    const client = {
      rpc: async (name, args = {}) => {
        if (answers[name]) return { data: answers[name](args), error: null };
        console.log('stand-in: no answer for ' + name);
        return { data: null, error: null };
      },
      from: query,
      auth: { getSession: async () => ({ data: { session } }), getUser: async () => ({ data: { user: session.user } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
      storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
      channel: () => channel, removeChannel() {},
    };
    export const getSupabase = async () => client;
    export const supabase = client;`,
  appUser: `
    import React from 'react';
    const appUser = { id: 'u1', tenant_id: 't1', full_name: 'Mei Tan', email: 'mei.tan@example.com' };
    const AppUserContext = React.createContext(null);
    export const useAppUser = () => ({ appUser, clearAppUser() {} });
    export function AppUserProvider({ children }) { return children; }
    export default AppUserContext;`,
  tenant: `
    import React from 'react';
    const tenant = { id: 't1', name: "Mei's Bakes", slug: 'meis-bakes', seller_type: 'individual', currency: 'SGD', status: 'active' };
    const state = { user: { email: 'mei.tan@example.com', has_seen_tour: true, tour_progress: {} }, tenantUser: { role: 'owner', status: 'active' }, tenantId: 't1', tenant,
      noStore: false, isOwner: true, subscription: null, hasPermission: () => true, canUseFeature: () => true, loading: false };
    const TenantContext = React.createContext(state);
    export const useTenant = () => state;
    export function TenantProvider({ children }) { return children; }
    export default TenantContext;`,
  notifications: `
    export const useNotifications = () => ({ notifications: [], unreadCount: 2, markAsRead() {}, markAllAsRead() {} });
    export function NotificationProvider({ children }) { return children; }
    export const chatOnScreen = () => false;`,
  sell: `export const useSell = () => ({ openSell() {} }); export function SellProvider({ children }) { return children; }`,
  // The shop's Products page inside My listings, without its windows and tour.
  permission: 'export default function RequirePermission({ children }) { return children; }',
  nothing: 'export default function Nothing() { return null; }',
  tour: 'const tour = { eligible: false, completeStage() {} }; export const useProductTour = () => tour; export const getProductsSteps = () => [];',
  appFiles: 'export const inAppFiles = () => false; export const saveFileInApp = () => {};',
  subscription: 'export const useSubscription = () => ({ maxProducts: null });',
};
const map = [
  [/^mock-data$/, 'data'], [/(^|\/)supabaseClient$/, 'supabase'], [/(^|\/)AppUserContext$/, 'appUser'], [/(^|\/)tenant\/TenantContext$|^\.\/TenantContext$/, 'tenant'],
  [/(^|\/)NotificationProvider$/, 'notifications'], [/lib\/sell$/, 'sell'], [/auth\/RequirePermission$/, 'permission'],
  [/products\/(ProductFormDialog(\.jsx)?|ProductImportDialog)$|subscription\/PricingModal$|tour\/(TourGuide|DummyProductCard)$|onboarding\/ImageEditModal$|profile\/AccountProfileModal$|world\/WorldHome$/, 'nothing'],
  [/hooks\/useProductTour$|tour\/tourSteps$/, 'tour'], [/lib\/appFiles$/, 'appFiles'], [/hooks\/useSubscription$/, 'subscription'],
];
// The menu button before the title shows where Layout offers the shop's side menu: a free home
// shop's owner, as here.
const out = await build({
  stdin: {
    resolveDir: app, loader: 'jsx', contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { BrowserRouter, Routes, Route } from 'react-router-dom';
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import { ShopMenuContext } from '@/components/navigation/ShopMenu';
      import Explore from '@/pages/Explore';
      import ExploreListings from '@/components/explore/ExploreListings';
      import ExploreChats, { ExploreArchivedChats } from '@/components/explore/ExploreChats';
      import ExploreMe from '@/components/explore/ExploreMe';
      import ExploreCart from '@/components/explore/ExploreCart';
      import ExploreLikes from '@/components/explore/ExploreLikes';
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
      const e = React.createElement;
      const pages = [['/explore', Explore], ['/explore/listings', ExploreListings], ['/explore/chats', ExploreChats], ['/explore/chats/archived', ExploreArchivedChats],
        ['/explore/me', ExploreMe], ['/explore/cart', ExploreCart], ['/explore/likes', ExploreLikes]];
      createRoot(document.getElementById('root')).render(e(QueryClientProvider, { client }, e(ShopMenuContext.Provider, { value: () => {} },
        e(BrowserRouter, null, e(Routes, null, ...pages.map(([path, Page]) => e(Route, { key: path, path, element: e(Page) })))))));
    `,
  },
  bundle: true, write: false, format: 'iife', platform: 'browser', alias: { '@': path.join(app, 'src') },
  loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  plugins: [{ name: 'explore-tab-headers-mocks', setup(b) {
    for (const [filter, key] of map) b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
    b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'jsx', contents: mocks[args.path], resolveDir: app }));
  } }],
});
const script = out.outputFiles[0].text;
// main.jsx's: a photo (class sellio-photo) shows once it has loaded.
const photos = `const mark = (e) => { const img = e.target; if (img instanceof HTMLImageElement && img.classList.contains('sellio-photo')) img.dataset.loaded = '1'; };
  document.addEventListener('load', mark, true); document.addEventListener('error', mark, true);`;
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
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`PASS ${name}`); };
// The header's top row, the bell, the buttons at the row's right end, and the header's colours.
const measure = () => {
  const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) }; };
  const header = document.querySelector('header');
  const row = header.querySelector('[data-testid="header-row"]');
  const style = getComputedStyle(header);
  return {
    row: box(row), bell: box(document.querySelector('button[aria-label^="Notifications"]')),
    actions: box(row && row.lastElementChild), overflow: row ? Math.round(row.scrollWidth - row.clientWidth) : null,
    backgroundColor: style.backgroundColor, backgroundImage: style.backgroundImage, borderBottom: style.borderBottomWidth,
    width: window.innerWidth,
  };
};
const PAGES = [
  ['explore', '/explore', '[data-testid="item-card"]'],
  ['listings', '/explore/listings', '[data-reorder-id]'],
  ['chats', '/explore/chats', 'a[href^="/explore/chats/c"]'],
  ['archived', '/explore/chats/archived', 'a[href^="/explore/chats/c"]'],
  ['me', '/explore/me', '[data-testid="refer-row"]'],
  ['cart', '/explore/cart', '[data-testid="cart-empty"]'],
  ['likes', '/explore/likes', '[data-testid="liked-card"]'],
];
try {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error)));
  page.on('console', (message) => {
    if (/stand-in: no answer/.test(message.text()) || (process.env.DEBUG && message.type() === 'error')) console.log('  (' + message.text() + ')');
  });
  const seen = {};
  for (const [key, url, ready] of PAGES) {
    await page.goto(base + url);
    await page.waitForSelector(ready, { timeout: 15000 }).catch((error) => { throw new Error(`${key}: ${error.message.split('\n')[0]}; errors: ${problems.join(' | ') || 'none'}`); });
    // The photos on screen have shown (those further down wait to be scrolled to: loading="lazy").
    await page.waitForFunction(() => [...document.querySelectorAll('img.sellio-photo')]
      .filter((img) => { const r = img.getBoundingClientRect(); return r.top < window.innerHeight && r.left < window.innerWidth && r.right > 0; })
      .every((img) => img.dataset.loaded), null, { timeout: 15000 });
    await page.waitForTimeout(400);
    seen[key] = await page.evaluate(measure);
    if (shots) await page.screenshot({ path: path.join(shots, `${key}.png`) });
  }
  if (shots) {
    await writeFile(path.join(shots, 'measurements.json'), JSON.stringify(seen, null, 2));
  }
  assert.deepEqual(problems, [], 'no errors on the pages');

  const BELL_TABS = ['listings', 'chats', 'archived', 'me'];
  await check('The bell sits on the same spot on Explore, My listings, Chats, Archived chats and Me', async () => {
    assert.ok(seen.explore.bell, 'Explore: a bell');
    for (const key of BELL_TABS) {
      assert.ok(seen[key].bell, `${key}: a bell`);
      assert.deepEqual(seen[key].bell, seen.explore.bell, `${key}: the bell where Explore has it`);
    }
  });
  await check('Every tab header\'s top row is Explore\'s: at the top, 48 px tall, the same width', async () => {
    assert.deepEqual(seen.explore.row, { top: 0, left: 0, width: 360, height: 48, bottom: 48, right: 360 }, 'Explore');
    for (const key of [...BELL_TABS, 'cart', 'likes']) {
      assert.deepEqual(seen[key].row, seen.explore.row, `${key}: Explore's row`);
      assert.equal(seen[key].overflow, 0, `${key}: nothing past the row's end`);
    }
  });
  await check('Each header keeps its own colour: the tabs white with the line under them, Explore its wash', async () => {
    assert.match(seen.explore.backgroundImage, /linear-gradient/, 'Explore: the wash');
    for (const key of [...BELL_TABS, 'cart', 'likes']) {
      assert.equal(seen[key].backgroundColor, 'rgba(255, 255, 255, 0.95)', `${key}: white`);
      assert.equal(seen[key].backgroundImage, 'none', `${key}: no wash`);
      assert.equal(seen[key].borderBottom, '1px', `${key}: the line under it`);
    }
  });
  await check('Select mode in My listings (press and hold a listing): the select bar sits right under the header, no gap', async () => {
    await page.goto(base + '/explore/listings');
    await page.waitForSelector('[data-reorder-id]');
    const cdp = await context.newCDPSession(page);
    const at = await page.$eval('[data-reorder-id]', (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 40) }; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(650);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForSelector('[data-testid="select-bar"]');
    await page.waitForTimeout(200);
    const [bar, header] = await page.evaluate(() => [document.querySelector('[data-testid="select-bar"]'), document.querySelector('header')]
      .map((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }));
    if (shots) await page.screenshot({ path: path.join(shots, 'listings-select.png'), clip: { x: 0, y: 0, width: 360, height: 160 } });
    assert.ok(bar.top <= header.bottom && bar.top >= header.bottom - 1, `the bar's top at ${bar.top}, the header ends at ${header.bottom}`);
  });
  // Larger text, two ways (as verification/explore-header.browser.mjs): 'text' makes the words
  // larger and nothing else; 'rem' makes the root size larger, so everything sized in rem grows.
  const scaleCss = (mode, scale) => (mode === 'text'
    ? `.text-xs { font-size: calc(0.75rem * ${scale}) !important; } .text-sm { font-size: calc(0.875rem * ${scale}) !important; } .text-lg { font-size: calc(1.125rem * ${scale}) !important; }`
    : `html { font-size: calc(16px * ${scale}) !important; }`);
  await check('A 320 px phone with the text at 130%: the bell still on Explore\'s spot on every tab, the row inside the screen (the title gives way)', async () => {
    const narrow = await browser.newContext({ viewport: { width: 320, height: 700 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const small = await narrow.newPage();
    for (const mode of ['text', 'rem']) {
      const got = {};
      for (const [key, url, ready] of PAGES.filter(([key]) => key === 'explore' || BELL_TABS.includes(key))) {
        await small.goto(base + url);
        await small.waitForSelector(ready);
        await small.addStyleTag({ content: scaleCss(mode, 1.3) });
        await small.waitForTimeout(150);
        got[key] = await small.evaluate(measure);
        if (shots) await small.screenshot({ path: path.join(shots, `${key}-320-${mode}.png`), clip: { x: 0, y: 0, width: 320, height: 120 } });
      }
      for (const [key, m] of Object.entries(got)) {
        assert.equal(m.overflow, 0, `${mode}: ${key}: nothing past the row's end`);
        assert.ok(m.actions.right <= 320 - 16 + 0.5, `${mode}: ${key}: the buttons inside the row's padding (${m.actions.right})`);
        if (key !== 'explore') assert.deepEqual(m.bell, got.explore.bell, `${mode}: ${key}: the bell where Explore has it`);
      }
    }
    await narrow.close();
  });
  await check('On a computer (1280 px, the tabs in the header) the bell sits on the same spot on Explore, My listings, Chats and Me', async () => {
    const wide = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    const desk = await wide.newPage();
    const bells = {};
    for (const [key, url, ready] of PAGES.filter(([key]) => ['explore', 'listings', 'chats', 'me'].includes(key))) {
      await desk.goto(base + url);
      // On a computer a chat opens beside the list (/explore/chats?c=…), not on a page of its own.
      await desk.waitForSelector(key === 'chats' ? 'a[href^="/explore/chats?c="]' : ready);
      await desk.waitForTimeout(300);
      bells[key] = await desk.$eval('button[aria-label^="Notifications"]', (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; });
      if (shots) await desk.screenshot({ path: path.join(shots, `${key}-computer.png`), clip: { x: 0, y: 0, width: 1280, height: 200 } });
    }
    await wide.close();
    for (const key of ['listings', 'chats', 'me']) assert.deepEqual(bells[key], bells.explore, `${key} on a computer`);
  });
  console.log(`\n${passed} checks passed`);
} finally {
  await browser.close();
  server.close();
}
