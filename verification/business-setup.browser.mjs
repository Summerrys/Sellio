// A home shop on a business plan finishing a business's setup, in Chrome at phone width (Alvin,
// 29 Nov 2026): the business onboarding's own look (the progress header, its cards and gradient
// buttons) filled in from the shop: Business Theme with its name, logo and country, Branch Setup
// with the optional address and the shop's tax, Menu Setup ticked, the review with Finish; nothing
// wider than the screen.
// Run: node verification/business-setup.browser.mjs [/tmp/sellio-verification] [screenshot dir]
// (after npm run build: it uses the app's own styles from dist/).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm, writeFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const app = process.cwd();
const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const shots = process.argv[3] || '';
let chromium;
let executablePath;
try { ({ chromium } = require('playwright')); } catch {
  ({ chromium } = require('playwright-core'));
  executablePath = process.env.CHROME_PATH || '/usr/bin/google-chrome';
}
let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };

const LOGO = 'https://gzktuteedbtnaxfdylyu.supabase.co/storage/v1/object/public/product-images/t-up/logo/1.png';
const PAGE = String.raw`
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import BusinessSetup from '@/pages/BusinessSetup';

window.__writes = [];
const answers = {
  theme_configs: { data: { color_set_name: 'Default', primary_color: '#3b82f6', accent_color: '#9333ea' } },
  business_hours: { data: [] }, products: { count: 22 }, tables: { count: 0 }, tenants: { data: { slug: 'bake-house' } }, roles: { data: [] },
};
const from = (table) => {
  const q = { table, op: 'select' };
  const done = () => { if (q.op !== 'select') window.__writes.push(q); return Promise.resolve({ error: null, data: null, count: null, ...(q.op === 'select' ? answers[table] : {}) }); };
  const b = { select: () => b, eq: () => b, update: (p) => { q.op = 'update'; q.payload = p; return b; }, insert: (p) => { q.op = 'insert'; q.payload = p; return b; },
    upsert: (p) => { q.op = 'upsert'; q.payload = p; return b; }, delete: () => { q.op = 'delete'; return b; }, maybeSingle: done, then: (r, j) => done().then(r, j) };
  return b;
};
window.__client = { from, rpc: async () => ({ data: null, error: null }), storage: { from: () => ({}) },
  auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };
window.__tenant = {
  tenant: { id: 't-up', name: 'Bake House', slug: 'bake-house', seller_type: 'merchant', upgraded_from_home_at: '2026-11-15T03:10:17Z', industry: null,
    country: 'Singapore', currency: 'SGD', logo_url: '${LOGO}', address: null, settings: { tax_rate: 0, tax_inclusive: false } },
  tenantId: 't-up', isOwner: true, isLoading: false, subscription: { tier: 'pro', max_roles: null }, hasPermission: () => true,
};
createRoot(document.getElementById('root')).render(
  <BrowserRouter><Routes>
    <Route path="/BusinessSetup" element={<BusinessSetup />} />
    <Route path="*" element={<p id="elsewhere">Elsewhere</p>} />
  </Routes></BrowserRouter>,
);`;

const temporary = await mkdtemp(path.join(app, '.business-setup-browser-'));
const browser = await chromium.launch({ executablePath, headless: true });
try {
  const entry = path.join(temporary, 'page.jsx');
  await writeFile(entry, PAGE);
  const stubs = [
    [/lib\/supabaseClient$/, `export const getSupabase = async () => window.__client; export const SUPABASE_URL = 'https://gzktuteedbtnaxfdylyu.supabase.co';`],
    [/tenant\/TenantContext$/, `import { createContext } from 'react'; export const useTenant = () => window.__tenant; export default createContext(null);`],
    [/lib\/AppUserContext$/, `export const useAppUser = () => ({ appUser: { id: 'u1', email: 'owner@example.com' }, updateAppUser() {} }); export const cookieUtils = { clear() {}, get() { return null; }, set() {} };`],
    [/^@\/lib\/db$/, `export default { entities: {} };`],
    [/components\/home\/(ShopPlacePicker|PlaceGlimpse)$/, `export default function NoMap() { return null; }`], // (verification/signup-place.browser.mjs has the map)
  ];
  const plugin = { name: 'stand-ins', setup(b) {
    stubs.forEach(([filter], i) => b.onResolve({ filter }, () => ({ path: String(i), namespace: 'stub' })));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ loader: 'jsx', resolveDir: app, contents: stubs[Number(args.path)][1] }));
  } };
  const result = await build({
    entryPoints: [entry], write: false, bundle: true, format: 'esm', jsx: 'automatic', minify: false,
    alias: { '@': path.join(app, 'src') }, nodePaths: [path.join(app, 'node_modules')], loader: { '.js': 'jsx' }, plugins: [plugin],
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  });
  const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const appHtml = await readFile(path.join(app, 'dist/app.html'), 'utf8');
  const cssFiles = [...appHtml.matchAll(/href="\/(assets\/[^"]+\.css)"/g)].map((m) => m[1]);
  const css = (await Promise.all(cssFiles.map((f) => readFile(path.join(app, 'dist', f), 'utf8')))).join('\n').replace(/<\/style/gi, '<\\/style');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>${css}</style><style>body{margin:0;font-family:Inter,system-ui,sans-serif}</style></head>
<body><div id="root"></div><script type="module">${js}</script></body></html>`;

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-SG' });
  const maker = await context.newPage();
  await maker.setContent('<div id="p" style="width:300px;height:300px;background:linear-gradient(135deg,#f97316,#db2777)"></div>');
  const logo = await maker.locator('#p').screenshot({ type: 'png' });
  await maker.close();
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'shop.test') return route.fulfill({ status: 200, contentType: 'text/html', body: html });
    if (u.href === LOGO) return route.fulfill({ status: 200, contentType: 'image/png', body: logo });
    return route.abort();
  });
  if (shots) await mkdir(shots, { recursive: true });
  const errors = [];
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const shoot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); };
  const fits = async (what) => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(wide <= 390, `${what}: nothing wider than the screen (${wide}px)`);
  };

  await page.goto('https://shop.test/BusinessSetup');
  await page.getByTestId('business-setup').waitFor();
  await page.locator('input[name="businessName"]').waitFor();
  assert.equal(await page.locator('input[name="businessName"]').inputValue(), 'Bake House');
  assert.ok(await page.locator('img[alt="Logo preview"]').evaluate((img) => img.complete && img.naturalWidth > 0), 'its logo shows');
  const header = await page.getByTestId('business-setup').locator(':scope > div').first().textContent();
  assert.match(header, /Your Progress.*Business\s*Theme.*Branch\s*Setup.*Menu\s*Setup.*Review\s*&\s*Launch/s);
  assert.match(header, /1 \/ 4 Complete/, 'Menu Setup already ticked');
  assert.equal(await page.getByTestId('setup-country').isDisabled(), true, 'the country stays as it is');
  await fits('Business Theme');
  await shoot('1-business-theme');
  passed('Business Theme: the onboarding’s look, the shop’s name and logo, its country kept, Menu Setup ticked');

  // Business type: Food & Beverage (Radix Select, as the onboarding has it).
  await page.getByRole('combobox').first().click();
  await page.getByRole('option', { name: /F&B/ }).click();
  await page.getByRole('button', { name: /Continue/ }).click();
  await page.getByText('Set up your first branch').waitFor();
  assert.match(await page.getByTestId('business-setup').locator(':scope > div').first().textContent(), /Tables\s*&\s*QR/);
  assert.equal(await page.getByTestId('setup-tax-rate').inputValue(), '0');
  assert.ok(await page.getByText('Address (optional)').isVisible() && await page.getByText('Leave it empty if you sell from home.').isVisible());
  await fits('Branch Setup');
  await shoot('2-branch-setup');
  passed('Branch Setup: Tables & QR joins the steps for food and drinks; the optional address; the shop’s tax (none)');

  await page.locator('input[name="branchName"]').fill('Tampines');
  await page.getByRole('button', { name: /Next/ }).click();
  await page.getByText('Tables & QR Codes').first().waitFor();
  await page.getByText('Skip — I\'ll set this up later').click();
  await page.getByText('Setup Checklist').waitFor();
  assert.ok(await page.getByRole('button', { name: /^Finish$/ }).isVisible());
  await fits('Review & Launch');
  await shoot('3-review');
  passed('The review: its checklist and Finish');
  assert.deepEqual(errors, [], 'no errors on the page');
  console.log(`\n${passes} business setup browser checks passed`);
} finally {
  await browser.close();
  await rm(temporary, { recursive: true, force: true });
}
