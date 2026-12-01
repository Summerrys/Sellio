// A free shop's checkout (Confirm order on its store page), its problems on the fields themselves
// (Alvin, 2 Dec 2026: "The validation should be on the textbox itself isn't it?"): it used to say
// one problem at a time, in a line above Place order, away from the field (and under the phone's
// keyboard). Now, as on the sign-in pages (UX state 9, components/ui-custom/FieldError.jsx):
//  - every field with a problem turns red and says so under itself, all at once;
//  - the first of them gets the focus (the keyboard opens on it); screen readers hear the
//    message with the field (aria-invalid, aria-describedby);
//  - changing a field takes its own message away, not the others';
//  - nothing is sent until they're all right, then the order goes as before.
// Real Chromium as a 412px phone, the real ShopCheckout in the store page's sheet.
// Run: npm run build (for the styles), then
//      node verification/shop-checkout-errors.browser.mjs /tmp/sellio-verification [screenshot folder] [before]
// With "before" it shows the checkout as it was (git's HEAD) for screenshots, and checks nothing.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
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

// "before": the checkout from git's HEAD, built from a folder of its own.
const temporary = await mkdtemp(path.join(os.tmpdir(), 'shop-checkout-'));
let checkout = path.join(app, 'src/components/shop/ShopStorefront.jsx');
if (before) {
  checkout = path.join(temporary, 'ShopStorefront.jsx');
  await writeFile(checkout, execFileSync('git', ['show', 'HEAD:src/components/shop/ShopStorefront.jsx'], { cwd: app }));
}

const out = await build({
  stdin: {
    resolveDir: app, loader: 'jsx', contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { ShopCheckout } from ${JSON.stringify(checkout)};
      const e = React.createElement;
      const q = new URLSearchParams(location.search);
      // A home seller's shop: self-collect, or delivery for S$5; pre-orders when ?pre=1.
      const selling = {
        collection: { enabled: true, area: '', notes: '' },
        delivery: { enabled: true, fee_mode: 'extra', fee: 5, free_above: null, areas: '', notes: '' },
        preorder: q.get('pre') ? { enabled: true, earliest: '2026-12-05', latest: '2026-12-20' } : null,
      };
      // What this phone saved from its last order (the form starts with it), or nothing.
      if (q.get('saved')) localStorage.setItem('sellio_buyer_details', q.get('saved'));
      else localStorage.removeItem('sellio_buyer_details');
      const purple = '#7C3AED';
      function Sheet() {
        return e('div', { style: { position: 'fixed', inset: 0, background: '#e2e8f0' } },
          e('div', { style: { position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)' } }),
          e('div', { 'data-testid': 'sheet', style: { position: 'absolute', bottom: 0, left: 0, right: 0, background: '#fff', borderRadius: '20px 20px 0 0', padding: '20px 16px', maxHeight: '85vh', overflowY: 'auto' } },
            e('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 } },
              e('p', { style: { fontWeight: 700, fontSize: 17, margin: 0 } }, 'Confirm order'),
              e('button', { style: { background: 'none', border: 'none', color: '#94a3b8', fontSize: 22 } }, '✕')),
            e('div', { style: { marginBottom: 14, display: 'flex', justifyContent: 'space-between', fontSize: 13, borderBottom: '0.5px solid #f1f5f9', paddingBottom: 10 } },
              e('div', null, e('p', { style: { fontWeight: 600, margin: 0 } }, 'App consultation'), e('p', { style: { fontSize: 12, color: '#64748b', margin: '2px 0 0' } }, '× 1')),
              e('span', { style: { fontWeight: 700, color: purple } }, 'S$100.00')),
            e(ShopCheckout, { selling, cartTotal: 100, currency: 'SGD', primaryColor: purple, lang: 'en', isSubmitting: false, isStoreOpen: true,
              closedText: 'Ordering unavailable', placeText: 'Place order', placingText: 'Placing order…',
              onSubmit: (order) => { window.__sent = order; } })));
      }
      createRoot(document.getElementById('root')).render(e(Sheet));
    `,
  },
  bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic', alias: { '@': path.join(app, 'src') }, nodePaths: [path.join(app, 'node_modules')],
  loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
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
  const problems = [];
  const open = async (query = '') => {
    const page = await context.newPage();
    page.on('pageerror', (error) => problems.push(String(error)));
    await page.goto(`${base}/${query}`);
    await page.waitForSelector('[data-testid="shop-checkout"]');
    return page;
  };
  const place = (page) => page.click('[data-testid="shop-place-order"]');
  // Each field: red or not, its message, whether it has the focus, what screen readers are told.
  const fields = (page) => page.evaluate(() => Object.fromEntries(['name', 'phone', 'address', 'date'].map((f) => {
    const el = document.getElementById(`shop-${f}`);
    if (!el) return [f, null];
    const message = document.getElementById(`shop-${f}-error`)?.textContent || null;
    return [f, { red: getComputedStyle(el).borderTopColor === 'rgb(248, 113, 113)', message, focused: document.activeElement === el,
      invalid: el.getAttribute('aria-invalid'), describedBy: el.getAttribute('aria-describedby') }];
  })));
  const lineAboveButton = (page) => page.evaluate(() => document.querySelector('[data-testid="shop-checkout"] [role="alert"]')?.textContent || null);
  const shot = async (page, name) => { if (shots) await page.locator('[data-testid="sheet"]').screenshot({ path: path.join(shots, `${before ? 'before-' : ''}${name}.png`) }); };
  const typeInto = async (page, field, text) => { await page.fill(`#shop-${field}`, text); };

  // As in Alvin's screenshot: a saved number, no name, Self-collect.
  {
    const page = await open(`?saved=${encodeURIComponent(JSON.stringify({ phone: '82228103', method: 'collection' }))}`);
    await place(page);
    await page.waitForTimeout(400);
    await shot(page, 'name-missing');
    await check('No name: the name field turns red and says "Please enter your name." under itself, and gets the focus', async () => {
      const seen = await fields(page);
      assert.deepEqual(seen.name, { red: true, message: 'Please enter your name.', focused: true, invalid: 'true', describedBy: 'shop-name-error' });
      assert.deepEqual(seen.phone, { red: false, message: null, focused: false, invalid: null, describedBy: null }, 'the good number is left as it is');
      assert.equal(await lineAboveButton(page), null, 'no line above Place order any more');
      assert.equal(await page.evaluate(() => window.__sent ?? null), null, 'nothing sent');
    });
    await check('Typing a name takes its message away; Place order then sends the order as before', async () => {
      await typeInto(page, 'name', 'Alvin');
      assert.deepEqual((await fields(page)).name, { red: false, message: null, focused: true, invalid: null, describedBy: null });
      await place(page);
      const sent = await page.evaluate(() => window.__sent);
      assert.deepEqual(sent, { method: 'collection', name: 'Alvin', phone: '+6582228103', address: null, date: null, notes: null });
    });
    await page.close();
  }

  // Nothing filled in, Delivery, a pre-order: every problem at once.
  {
    const page = await open('?pre=1');
    await page.click('[data-testid="shop-method-delivery"]');
    await typeInto(page, 'phone', '1234');
    await typeInto(page, 'address', 'Blk');
    await place(page);
    await page.waitForTimeout(400);
    await page.evaluate(() => document.querySelector('[data-testid="sheet"]').scrollTo(0, 0));
    await shot(page, 'all-at-once');
    await check('Every field with a problem says so at once (name, number, address, date); the first gets the focus', async () => {
      const seen = await fields(page);
      assert.equal(seen.name.message, 'Please enter your name.');
      assert.equal(seen.phone.message, 'Please enter a valid mobile number.');
      assert.equal(seen.address.message, 'Please enter the delivery address.');
      assert.equal(seen.date.message, 'Please choose a date.');
      assert.ok(['name', 'phone', 'address', 'date'].every((f) => seen[f].red && seen[f].invalid === 'true'));
      assert.equal(seen.name.focused, true, 'the first one, as they are on screen');
    });
    await check('Changing one field takes only its own message away', async () => {
      await typeInto(page, 'phone', '9123 4567');
      const seen = await fields(page);
      assert.equal(seen.phone.message, null);
      assert.equal(seen.phone.red, false);
      assert.equal(seen.name.message, 'Please enter your name.');
      assert.equal(seen.address.message, 'Please enter the delivery address.');
    });
    await check('A tap with the name still missing moves the focus to it, from wherever the person is', async () => {
      await page.focus('#shop-notes');
      await place(page);
      assert.equal((await fields(page)).name.focused, true);
    });
    await page.close();
  }
  assert.deepEqual(problems, [], 'no errors on the page');
} finally {
  await browser.close();
  server.close();
  await rm(temporary, { recursive: true, force: true });
}
if (!before) console.log(`\n${passed} checkout field checks passed`);
