// Explore's bottom bar, real Chromium, the real ExploreTabBar (and BottomTabBar) over stand-in
// pages: a tab tapped on one of its other pages goes back to the tab's own page (Alvin's Back log,
// 2 Dec 2026: on My likes, Me did nothing, six taps in a row). Under Me those pages are My likes,
// My purchases, Refer & earn and the admin pages.
//  - Home → Me → My likes → Me: back on Me, where it was in history (no entry added), so the
//    phone's Back from Me still goes Home;
//  - the same from Refer & earn, and from two pages deep;
//  - Me on Me itself: back to the top of the page, nothing else;
//  - opened straight on My likes (nothing known of Me): Me takes My likes' place;
//  - a Me left behind (Home, then My likes from there): Me takes My likes' place rather than
//    going back to wherever that old entry now is;
//  - a business's bar (MerchantTabBar) goes through the same tap.
// Run: node verification/explore-tabs.browser.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import path from 'node:path';
import { build } from 'esbuild';

const taskRoot = process.argv[2] || '/tmp/sellio-verification';
const require = createRequire(path.join(taskRoot, 'package.json'));
const { chromium } = require('playwright');
const app = process.cwd();

const mocks = {
  appUser: `export const useAppUser = () => ({ appUser: { id: 'u1', tenant_id: window.__business ? 't1' : null } });`,
  chat: `export const useChatUnread = () => ({ buying: 0, selling: 0 });`,
  sell: `export const useSell = () => ({ openSell() {} });`,
  shared: `export const BOTTOM_INSET = '0px';`,
  // A business's bar, as far as the taps go: Home and Me run Explore's own steps
  merchant: `import React from 'react';
    export const useBusinessBar = () => !!window.__business;
    export default function MerchantTabBar({ homeClick, meClick }) {
      const e = React.createElement;
      return e('nav', { 'data-testid': 'business-bar', style: { position: 'fixed', bottom: 0, left: 0, right: 0 } },
        e('a', { href: '/explore', onClick: homeClick }, 'Home'), e('a', { href: '/explore/me', onClick: meClick }, 'Me'));
    }`,
};
const map = [
  [/(^|\/)AppUserContext$/, 'appUser'], [/lib\/chat$/, 'chat'], [/lib\/sell$/, 'sell'], [/^\.\/shared$/, 'shared'],
  [/navigation\/MerchantTabBar$/, 'merchant'],
];
const out = await build({
  stdin: {
    resolveDir: app, loader: 'jsx', contents: `
      import React, { useEffect } from 'react';
      import { createRoot } from 'react-dom/client';
      import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
      import ExploreTabBar, { markExploreHome } from '@/components/explore/ExploreTabBar';
      const e = React.createElement;
      // A stand-in page: its name, links to other pages, room to scroll, and the bar
      function Page({ name, active, links = [] }) {
        useEffect(() => { if (name === 'home') markExploreHome(); }, [name]);
        return e('main', null,
          e('h1', { 'data-testid': 'page' }, name),
          links.map(([to, label]) => e(Link, { key: to, to, style: { display: 'block', padding: 12 } }, label)),
          e('div', { style: { height: 2400 } }),
          e(ExploreTabBar, { active }));
      }
      createRoot(document.getElementById('root')).render(e(BrowserRouter, null, e(Routes, null,
        e(Route, { path: '/explore', element: e(Page, { name: 'home', active: 'home', links: [['/explore/likes', 'Likes from Home']] }) }),
        e(Route, { path: '/explore/me', element: e(Page, { name: 'me', active: 'me', links: [['/explore/likes', 'My likes'], ['/refer', 'Refer & earn'], ['/explore/purchases', 'My purchases']] }) }),
        e(Route, { path: '/explore/likes', element: e(Page, { name: 'likes', active: 'me' }) }),
        e(Route, { path: '/explore/purchases', element: e(Page, { name: 'purchases', active: 'me', links: [['/explore/purchases/o1', 'An order']] }) }),
        e(Route, { path: '/explore/purchases/o1', element: e(Page, { name: 'order', active: 'me' }) }),
        e(Route, { path: '/refer', element: e(Page, { name: 'refer', active: 'me' }) }),
        e(Route, { path: '/explore/chats', element: e(Page, { name: 'chats', active: 'chats' }) }),
        e(Route, { path: '/explore/listings', element: e(Page, { name: 'listings', active: 'listings' }) }))));
    `,
  },
  bundle: true, write: false, format: 'iife', platform: 'browser', alias: { '@': path.join(app, 'src') },
  loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl', '.webp': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  plugins: [{ name: 'explore-tabs-mocks', setup(b) {
    for (const [filter, key] of map) b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
    b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'jsx', contents: mocks[args.path], resolveDir: app }));
  } }],
});
const script = out.outputFiles[0].text;
const html = '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script src="/app.js"></script></body></html>';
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
  const context = await browser.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error)));
  const where = () => page.evaluate(() => ({ page: document.querySelector('[data-testid="page"]')?.textContent, path: location.pathname, idx: history.state?.idx ?? null, length: history.length }));
  const on = (name) => page.waitForFunction((n) => document.querySelector('[data-testid="page"]')?.textContent === n, name, { timeout: 4000 });
  const tab = (label) => page.locator('nav').getByRole('link', { name: label, exact: true }).click();
  const link = async (label, name) => { await page.getByRole('link', { name: label, exact: true }).click(); await on(name); };

  await page.goto(`${base}/explore`);
  await on('home');

  await check('Home → Me → My likes → Me: back on Me where it was in history (nothing added); Back from Me goes Home', async () => {
    await tab('Me');
    await on('me');
    const me = await where();
    await link('My likes', 'likes');
    await tab('Me');
    await on('me');
    const back = await where();
    assert.equal(back.idx, me.idx, 'the same entry as before, not a new one');
    assert.equal(back.path, '/explore/me');
    await page.goBack();
    await on('home');
  });

  await check('From Refer & earn, and from two pages deep (My purchases → an order), Me goes back to Me', async () => {
    await tab('Me');
    await on('me');
    const me = await where();
    await link('Refer & earn', 'refer');
    await tab('Me');
    await on('me');
    assert.equal((await where()).idx, me.idx);
    await link('My purchases', 'purchases');
    await link('An order', 'order');
    await tab('Me');
    await on('me');
    assert.equal((await where()).idx, me.idx, 'two steps back in one');
  });

  await check('Me on Me: back to the top of the page, nothing else', async () => {
    const before = await where();
    await page.evaluate(() => window.scrollTo(0, 1200));
    await tab('Me');
    await page.waitForFunction(() => window.scrollY === 0, null, { timeout: 4000 });
    assert.deepEqual(await where(), before);
  });

  await check('A Me left behind (Home, then My likes from Home): Me takes My likes’ place, not a trip back through history', async () => {
    await tab('Home');
    await on('home');
    const home = await where();
    await link('Likes from Home', 'likes');
    const likes = await where();
    await tab('Me');
    await on('me');
    const now = await where();
    assert.equal(now.idx, likes.idx, 'in My likes’ place');
    assert.equal(now.length, likes.length, 'history no longer');
    await page.goBack();
    await on('home');
    assert.equal((await where()).idx, home.idx);
  });

  await check('Opened straight on My likes (nothing known of Me): Me takes its place', async () => {
    const fresh = await context.newPage();
    fresh.on('pageerror', (error) => problems.push(String(error)));
    await fresh.goto(`${base}/explore/likes`);
    await fresh.waitForFunction(() => document.querySelector('[data-testid="page"]')?.textContent === 'likes');
    const before = await fresh.evaluate(() => ({ idx: history.state?.idx ?? null, length: history.length }));
    await fresh.locator('nav').getByRole('link', { name: 'Me', exact: true }).click();
    await fresh.waitForFunction(() => document.querySelector('[data-testid="page"]')?.textContent === 'me');
    const after = await fresh.evaluate(() => ({ idx: history.state?.idx ?? null, length: history.length, path: location.pathname }));
    assert.deepEqual(after, { ...before, path: '/explore/me' });
    await fresh.close();
  });

  await check('A business’s bar goes through the same tap: Me on My likes goes back to Me', async () => {
    const shop = await context.newPage();
    shop.on('pageerror', (error) => problems.push(String(error)));
    await shop.addInitScript(() => { window.__business = true; });
    await shop.goto(`${base}/explore`);
    await shop.waitForSelector('[data-testid="business-bar"]');
    const bar = (label) => shop.locator('[data-testid="business-bar"]').getByRole('link', { name: label, exact: true }).click();
    const at = (n) => shop.waitForFunction((x) => document.querySelector('[data-testid="page"]')?.textContent === x, n, { timeout: 4000 });
    await bar('Me');
    await at('me');
    const me = await shop.evaluate(() => history.state?.idx);
    await shop.getByRole('link', { name: 'My likes', exact: true }).click();
    await at('likes');
    await bar('Me');
    await at('me');
    assert.equal(await shop.evaluate(() => history.state?.idx), me);
    await shop.close();
  });

  assert.deepEqual(problems, [], 'no errors on the pages');
} finally {
  await browser.close();
  server.close();
}
console.log(`\n${passed} explore tab checks passed`);
