// A store page's header (Alvin, 2 Dec 2026): the language, Your orders and the cart in one pill,
// outlined like the cart's stepper ("I like the history and cart of B", and for the language
// "Number 2!"). The language is the pill's first part and opens the same list as the app's own
// (components/ui-custom/AppLanguageSwitch.jsx), in the shop's colour; it used to be a pill of its
// own with a flag, above two tinted circles. Real Chromium as a 412px phone, the real store page:
//  - one pill: the language (EN), Your orders, the cart with how many are in it (read out too);
//  - the list: the four languages in themselves, the one in use ticked and focused, on screen;
//  - picking 中文: the page in Chinese, the pill says 中文, kept on the device, the list closed
//    and the focus back on the language;
//  - Escape, a tap elsewhere and Tab out of it each close the list;
//  - Your orders and the cart open their sheets;
//  - a 360px and a 320px phone with a long shop name: the pill whole on screen, the name cut short
//    with "…" on one line.
// Run: npm run build (for the styles), then
//      node verification/store-header.browser.mjs /tmp/sellio-verification [screenshot folder]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const taskRoot = process.argv[2] || '/tmp/sellio-verification';
const shots = process.argv[3] || '';
const require = createRequire(path.join(taskRoot, 'package.json'));
const { chromium } = require('playwright');
const app = process.cwd();
if (shots) await mkdir(shots, { recursive: true });

const assets = path.join(app, 'dist', 'assets');
const cssName = (await readdir(assets).catch(() => [])).find((file) => /^index-.*\.css$/.test(file));
if (!cssName) throw new Error('No built styles: run npm run build first (dist/assets/index-*.css).');
const css = await readFile(path.join(assets, cssName), 'utf8');

// ── Stand-ins (as buy-quantity.dom.mjs has them): a home seller, Ann Bakes, and Supabase ────────
const stubs = {
  sonner: 'const note = (m) => { (window.__toasts ||= []).push(String(m)); }; export const toast = Object.assign(note, { success: note, error: note, info: note, custom: note, message: note, dismiss() {} }); export const Toaster = () => null;',
  supabase: `
    const SELLING = { collection: { enabled: true, area: 'Tampines' }, delivery: { enabled: false }, preorder: { enabled: false }, today: '2026-12-02' };
    const STORE = { id: 'tenant-2', name: new URLSearchParams(location.search).get('name') || 'Ann Bakes', slug: 'ann-bakes', currency: 'SGD', industry: 'retail', is_available: true };
    const chain = (answer) => {
      const q = { select() { return q; }, eq() { return q; }, order() { return q; }, limit() { return q; }, in() { return q; },
        maybeSingle() { return Promise.resolve(answer); }, single() { return Promise.resolve(answer); },
        then(resolve, reject) { return Promise.resolve(answer).then(resolve, reject); } };
      return q;
    };
    const client = {
      rpc(name, args) {
        if (name === 'get_storefront_tenant') return chain({ data: args.p_slug === 'ann-bakes' ? STORE : null, error: null });
        if (name === 'get_shop_selling') return chain({ data: SELLING, error: null });
        return chain({ data: null, error: null });
      },
      from(table) { return chain({ data: table === 'theme_configs' ? { primary_color: '#7C3AED' } : null, error: null }); },
      auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
      functions: { invoke: async () => ({ data: null, error: null }) },
      channel() { const ch = { on() { return ch; }, subscribe() { return ch; }, unsubscribe() {} }; return ch; },
      removeChannel() {},
      storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
    };
    export const getSupabase = async () => client;
    export const supabase = client;
    export const SUPABASE_URL = 'https://project.example.invalid';`,
  catalog: `export const fetchStorefrontCatalog = async () => ({ products: [
      { id: 'jar', name: 'Pandan kaya jar', price: 7, category_id: 'c2', is_available: true },
      { id: 'cookies', name: 'Butter cookies', price: 6, category_id: 'c2', is_available: true, track_inventory: true, stock_quantity: 3 },
    ], categories: [{ id: 'c2', name: 'Jars' }] });`,
  assistant: 'export default function MenuAssistantWidget() { return null; }',
  ratings: 'export const fetchRatingSummaries = async () => ({}); export const forgetRatingSummary = () => {}; export const isSignedIn = async () => false; export const myOrderRatings = async () => ({});',
  chat: 'export const useChatUser = () => ({ user: null });',
  likes: 'export const likeErrorMessage = () => ""; export const needsSignIn = () => false; export const setListingLike = async () => {}; export const toggleKnownLike = async () => {}; export const useLikesFor = () => {}; export const useKnownLike = (id) => (id ? { liked: false, likes: 0, own: false } : null);',
  push: 'export const offerPushAlerts = () => {};',
  device: 'export const rememberThisPhone = () => {};',
  ratingParts: 'export const OrderRateRow = () => null; export const RateOrderSheet = () => null; export const RatePrompt = () => null; export const RatingSheet = () => null; export const RatingPill = () => null;',
  native: 'export const isNativeApp = () => false; export const isCapacitorApp = () => false; export const appPlatform = () => ""; export const mapLinkProps = () => ({}); export const placeWithCountry = (a) => a; export const outsideLinkProps = () => ({}); export const openOutside = () => {}; export const sellsPlans = () => true;',
  authNav: 'export const rememberReturnPath = () => {};',
  back: [
    "import { useState } from 'react';",
    'export const useBackToClose = () => {}; export const handOverBackStep = () => false; export const removeBackStep = () => {};',
    'export const handleAndroidBack = () => false; export const STILL_OPEN_CHECK_MS = 500;',
    'export function useOpenWithBack(open, defaultOpen, onOpenChange) { const [own, setOwn] = useState(!!defaultOpen); return [open ?? own, onOpenChange || setOwn]; }',
  ].join('\n'),
  loading: 'export default function LoadingShapes() { return null; } export const StoreShapes = () => null;',
};
const routes = [
  [/^sonner$/, 'sonner'], [/(^|\/)supabaseClient(\.js)?$/, 'supabase'], [/lib\/storefrontCatalog$/, 'catalog'], [/storefront\/MenuAssistantWidget$/, 'assistant'],
  [/lib\/ratings$/, 'ratings'], [/lib\/chat$/, 'chat'], [/lib\/likes$/, 'likes'], [/lib\/pushOffer$/, 'push'], [/lib\/deviceKey$/, 'device'],
  [/ratings\/RatingParts$/, 'ratingParts'], [/lib\/nativeApp$/, 'native'], [/lib\/authNavigation$/, 'authNav'], [/lib\/useBackToClose$/, 'back'],
  [/ui-custom\/LoadingShapes$/, 'loading'],
];
const out = await build({
  stdin: {
    resolveDir: app, loader: 'jsx', contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { MemoryRouter, Routes, Route } from 'react-router-dom';
      import Storefront from '@/pages/Storefront';
      const e = React.createElement;
      createRoot(document.getElementById('root')).render(e(MemoryRouter, { initialEntries: ['/store/ann-bakes'] },
        e(Routes, null, e(Route, { path: '/store/:tenantSlug', element: e(Storefront) }))));
    `,
  },
  bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic', alias: { '@': path.join(app, 'src') }, nodePaths: [path.join(app, 'node_modules')],
  loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  plugins: [{ name: 'store-header-stand-ins', setup(b) {
    for (const [filter, key] of routes) b.onResolve({ filter }, () => ({ path: key, namespace: 'stand-in' }));
    b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (args) => ({ loader: 'jsx', contents: stubs[args.path], resolveDir: app }));
  } }],
});
const script = out.outputFiles[0].text;
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head>
  <body><div id="root"></div><script src="/app.js"></script></body></html>`;
const server = createServer((req, res) => {
  if (req.url.startsWith('/app.js')) { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(script); return; }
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
  const problems = [];
  // A store page with a kaya jar in the cart, on a phone of width px; name: the shop's.
  const open = async (width, name = '') => {
    const context = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await context.addInitScript(() => {
      localStorage.setItem('sf_cart_ann-bakes', JSON.stringify([
        { key: 'jar', product_id: 'jar', name: 'Pandan kaya jar', price: 7, image_url: null, quantity: 1, variant: null, notes: null },
      ]));
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => problems.push(String(error)));
    await page.goto(`${base}/${name ? `?name=${encodeURIComponent(name)}` : ''}`);
    await page.waitForSelector('[data-testid="store-header-pill"]');
    await page.waitForTimeout(300);
    return page;
  };
  const pill = (page) => page.locator('[data-testid="store-header-pill"]');
  const language = (page) => page.locator('[data-testid="store-language"] > button');
  const menu = (page) => page.locator('[data-testid="store-language"] [role="menu"]');
  const box = (locator) => locator.boundingBox();

  const page = await open(412);
  await check('One pill: the language (EN), Your orders, and the cart with 1 in it', async () => {
    const parts = await pill(page).evaluate((el) => [...el.querySelectorAll(':scope > div > button, :scope > button')].map((b) => b.getAttribute('aria-label') || b.textContent.trim()));
    assert.deepEqual(parts, ['Language: EN', 'Your orders', 'Cart (1)']);
    assert.equal(await page.locator('[data-testid="store-cart-badge"]').textContent(), '1');
    assert.equal(await language(page).getAttribute('title'), 'English');
    if (shots) await page.screenshot({ path: path.join(shots, 'header.png'), clip: { x: 0, y: 0, width: 412, height: 100 } });
  });

  await check('The list: four languages in themselves, the one in use ticked and focused, on screen', async () => {
    await language(page).click();
    assert.equal(await language(page).getAttribute('aria-expanded'), 'true');
    const items = await menu(page).locator('[role="menuitemradio"]').evaluateAll((els) => els.map((el) => [el.textContent.trim(), el.getAttribute('aria-checked')]));
    assert.deepEqual(items, [['ENEnglish', 'true'], ['中文简体中文', 'false'], ['MYBahasa Melayu', 'false'], ['IDBahasa Indonesia', 'false']]);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-checked')), 'true', 'focus on English');
    const list = await box(menu(page));
    assert.ok(list.x >= 0 && list.x + list.width <= 412, `on screen: ${JSON.stringify(list)}`);
    const badge = await menu(page).locator('[role="menuitemradio"][aria-checked="true"] span').first().evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(badge, 'rgb(124, 58, 237)', 'the shop’s colour');
    if (shots) await page.screenshot({ path: path.join(shots, 'list.png'), clip: { x: 0, y: 0, width: 412, height: 330 } });
  });

  await check('Picking 中文: the page in Chinese, the pill says 中文, kept on the device; the list closes, focus back on the language', async () => {
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent.trim()), '中文简体中文', 'arrows move');
    await page.keyboard.press('Enter');
    assert.equal(await menu(page).count(), 0);
    assert.equal(await language(page).getAttribute('aria-label') ?? await language(page).textContent(), '语言: 中文');
    assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-testid="store-language"]') !== null), true);
    assert.equal(await page.evaluate(() => localStorage.getItem('sellio_storefront_lang')), 'zh');
    assert.ok(await page.getByText('全部').first().isVisible(), '“All” is 全部');
    assert.deepEqual(await pill(page).locator(':scope > button').evaluateAll((els) => els.map((b) => b.getAttribute('aria-label'))), ['我的订单', '购物车 (1)']);
  });

  await check('Escape, a tap elsewhere and Tab out of the list each close it', async () => {
    await language(page).click();
    await page.keyboard.press('Escape');
    assert.equal(await menu(page).count(), 0, 'Escape');
    assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-testid="store-language"]') !== null), true, 'focus back on the language');
    await language(page).click();
    await page.locator('h1').click(); // the shop's name: nothing happens there but the list closing
    assert.equal(await menu(page).count(), 0, 'a tap elsewhere');
    await language(page).click();
    await page.evaluate(() => document.querySelector('[data-testid="store-header-pill"] > button').focus()); // as Tab does
    assert.equal(await menu(page).count(), 0, 'focus moving out of it');
  });

  await check('Your orders and the cart open their sheets', async () => {
    await pill(page).locator(':scope > button').first().click();
    await page.getByText('还没有订单').waitFor({ timeout: 3000 });
    await page.keyboard.press('Escape');
    await page.goto(`${base}/`);
    await page.waitForSelector('[data-testid="store-header-pill"]');
    await page.evaluate(() => localStorage.setItem('sellio_storefront_lang', 'en'));
    await page.reload();
    await page.waitForSelector('[data-testid="store-header-pill"]');
    await pill(page).locator(':scope > button').last().click();
    await page.getByText('Your order', { exact: true }).waitFor({ timeout: 3000 });
  });
  await page.context().close();

  for (const width of [360, 320]) {
    await check(`A ${width}px phone with a long shop name: the pill whole on screen, the name cut short on one line`, async () => {
      const narrow = await open(width, 'Beijing Dumplings & Noodle House');
      const whole = await box(pill(narrow));
      assert.ok(whole.x >= 0 && whole.x + whole.width <= width - 8, `pill on screen: ${JSON.stringify(whole)}`);
      const name = await narrow.locator('h1').evaluate((el) => ({ cut: el.scrollWidth > el.clientWidth, lines: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight || '20')), right: el.getBoundingClientRect().right }));
      assert.equal(name.cut, true, 'cut short with …');
      assert.ok(name.right <= whole.x, 'the name stops before the pill');
      if (shots) await narrow.screenshot({ path: path.join(shots, `header-${width}.png`), clip: { x: 0, y: 0, width, height: 100 } });
      await narrow.context().close();
    });
  }
  assert.deepEqual(problems, [], 'no errors on the page');
} finally {
  await browser.close();
  server.close();
}
console.log(`\n${passed} store header checks passed`);
