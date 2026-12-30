// A store page's cart (Your order), its stepper like Explore's Cart (Alvin, 2 Dec 2026: "I want to
// have the delete icon when item is only 1"): at 1, the button left of the number is a bin, said
// as Remove, and it takes the item out; at more than 1 it's a minus, said as One less. The + stops
// at what the seller has left, as before. Real Chromium as a 412px phone, the real store page (a
// home seller's), with Supabase as a stand-in.
// Run: npm run build (for the styles), then
//      node verification/store-cart-bin.browser.mjs /tmp/sellio-verification [screenshot folder] [before]
// With "before" it shows the cart as it was (git's HEAD) for screenshots, and checks nothing.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';

const taskRoot = process.argv[2] || '/tmp/sellio-verification';
const shots = process.argv[3] || '';
const before = process.argv[4] === 'before';
const require = createRequire(path.join(taskRoot, 'package.json'));
const { chromium } = require('playwright');
const app = process.cwd();
if (shots) await mkdir(shots, { recursive: true });

const assets = path.join(app, 'dist', 'assets');
const cssName = (await readdir(assets).catch(() => [])).find((file) => /^index-.*\.css$/.test(file));
if (!cssName) throw new Error('No built styles: run npm run build first (dist/assets/index-*.css).');
const css = await readFile(path.join(assets, cssName), 'utf8');

// "before": the store page from git's HEAD, in a folder of its own.
const temporary = await mkdtemp(path.join(os.tmpdir(), 'store-cart-'));
let storePage = path.join(app, 'src/pages/Storefront.jsx');
if (before) {
  storePage = path.join(temporary, 'Storefront.jsx');
  await writeFile(storePage, execFileSync('git', ['show', 'HEAD:src/pages/Storefront.jsx'], { cwd: app }));
}

// ── Stand-ins (as buy-quantity.dom.mjs has them): a home seller, Ann Bakes, and Supabase ────────
const stubs = {
  sonner: 'const note = (m) => { (window.__toasts ||= []).push(String(m)); }; export const toast = Object.assign(note, { success: note, error: note, info: note, custom: note, message: note, dismiss() {} }); export const Toaster = () => null;',
  supabase: `
    const SELLING = { collection: { enabled: true, area: 'Tampines' }, delivery: { enabled: false }, preorder: { enabled: false }, today: '2026-12-02' };
    const STORE = { id: 'tenant-2', name: 'Ann Bakes', slug: 'ann-bakes', currency: 'SGD', industry: 'retail', is_available: true };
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
      from() { return chain({ data: null, error: null }); },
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
  chat: 'export const useChatUser = () => ({ user: null }); export const useChatUnread = () => ({ data: null });',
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
      import Storefront from ${JSON.stringify(storePage)};
      const e = React.createElement;
      createRoot(document.getElementById('root')).render(e(MemoryRouter, { initialEntries: ['/store/ann-bakes'] },
        e(Routes, null, e(Route, { path: '/store/:tenantSlug', element: e(Storefront) }))));
    `,
  },
  bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic', alias: { '@': path.join(app, 'src') }, nodePaths: [path.join(app, 'node_modules')],
  loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  plugins: [{ name: 'store-cart-stand-ins', setup(b) {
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
  if (before) return;
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' }); }
try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error)));
  // In the cart: a kaya jar (1) and butter cookies (2 of the 3 the seller has).
  await page.addInitScript(() => {
    if (sessionStorage.getItem('cart-set')) return;
    sessionStorage.setItem('cart-set', '1');
    localStorage.setItem('sf_cart_ann-bakes', JSON.stringify([
      { key: 'jar', product_id: 'jar', name: 'Pandan kaya jar', price: 7, image_url: null, quantity: 1, variant: null, notes: null },
      { key: 'cookies', product_id: 'cookies', name: 'Butter cookies', price: 6, image_url: null, quantity: 2, variant: null, notes: null },
    ]));
  });
  await page.goto(`${base}/`);
  await page.getByRole('button', { name: /S\$19\.00/ }).click();
  await page.getByText('Your order').waitFor();
  await page.waitForTimeout(300);
  const sheet = page.locator('div[style*="border-radius: 20px 20px 0px 0px"]').last();
  if (shots) await sheet.screenshot({ path: path.join(shots, `${before ? 'before-' : ''}cart.png`) });
  // Each line: its name, the button left of the number (what it's called, what it shows), the number.
  const lines = () => page.$$eval('[data-testid="store-cart-less"]', (buttons) => buttons.map((b) => ({
    label: b.getAttribute('aria-label'), bin: !!b.querySelector('.lucide-trash2, .lucide-trash-2'), minus: !!b.querySelector('.lucide-minus'),
    count: b.parentElement.querySelector('[data-testid="store-cart-count"]')?.textContent,
  })));

  await check('At 1 the button left of the number is a bin (said as Remove); at 2 it’s a minus (One less)', async () => {
    assert.deepEqual(await lines(), [
      { label: 'Remove', bin: true, minus: false, count: '1' },
      { label: 'One less', bin: false, minus: true, count: '2' },
    ]);
  });
  await check('One less takes the cookies to 1, and their button turns into the bin', async () => {
    await page.locator('[data-testid="store-cart-less"]').nth(1).click();
    assert.deepEqual((await lines())[1], { label: 'Remove', bin: true, minus: false, count: '1' });
  });
  await check('The + stops at what the seller has left (3 cookies)', async () => {
    const more = page.locator('[data-testid="store-cart-more"]').nth(1);
    await more.click();
    await more.click();
    assert.equal((await lines())[1].count, '3');
    assert.ok(await more.isDisabled());
  });
  await check('The bin takes the item out of the cart', async () => {
    await page.locator('[data-testid="store-cart-less"]').first().click();
    assert.deepEqual((await lines()).map((l) => l.count), ['3']);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('sf_cart_ann-bakes')).map((l) => l.product_id)), ['cookies']);
  });
  assert.deepEqual(problems, [], 'no errors on the page');
} finally {
  await browser.close();
  server.close();
  await rm(temporary, { recursive: true, force: true });
}
if (!before) console.log(`\n${passed} cart stepper checks passed`);
