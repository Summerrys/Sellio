// A listing with something missing says what, where the person can see it (Alvin, 2 Jan 2027: adding a
// listing without a price did nothing when Add listing was tapped, with no message), in Chrome as a
// phone on the real form with the real AI helper and Supabase as a stand-in:
//  - no price: "Price is required" under the field, brought into view however far down the form the
//    person is, and nothing is saved; typing a price takes the message away;
//  - a price that's cleared is no price: it's asked for, where it used to be saved as S$0.00; a 0 that's
//    typed stays and is saved (a free item), and "0.50" can be typed;
//  - an AI suggestion without a price leaves the price alone, where it used to become 0;
//  - the first problem from the top comes into view, in a folded part too, each time Save is tapped;
//  - a business's product the same; in English, 中文, Malay and Indonesian, with nothing cut off.
// Run: npm run build (for the styles), then
//      node verification/listing-problems.browser.mjs /tmp/sellio-verification [screenshot folder]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { chromium } = require('playwright');
const shots = process.argv[3] || '';
const app = process.cwd();
if (shots) await mkdir(shots, { recursive: true });
let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };

const PAGE = String.raw`
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ProductFormDialog from '@/components/products/ProductFormDialog';

const setup = window.__setup;
window.__saved = [];
const answer = (data, error = null) => { const p = Promise.resolve({ data, error }); return Object.assign(p, { maybeSingle: () => p, single: () => p }); };
const table = (name) => {
  const q = { op: 'select' };
  for (const k of ['eq', 'order', 'limit', 'in', 'or', 'not', 'ilike', 'select']) q[k] = () => q;
  q.insert = (row) => { q.op = 'insert'; if (name === 'products') window.__saved.push(row); return q; };
  q.update = (row) => { q.op = 'update'; if (name === 'products') window.__saved.push(row); return q; };
  q.delete = () => q;
  q.maybeSingle = () => Promise.resolve({ data: null, error: null });
  q.single = () => Promise.resolve({ data: name === 'products' && q.op === 'insert' ? { id: 'new-1', sku: 'SKU1', tenant_id: 't1' } : null, error: null });
  q.then = (resolve, reject) => Promise.resolve({ data: name === 'categories' ? [{ id: 'c1', name: 'Things' }] : [], error: null }).then(resolve, reject);
  return q;
};
window.__client = {
  from: table,
  rpc: (name) => {
    if (name === 'get_shop_selling') return answer({ collection: { enabled: true }, delivery: { enabled: true, fee_mode: 'extra', fee: 5, free_above: 80 }, preorder: { enabled: false, min_days: 1 } });
    if (name === 'my_ai_allowance') return answer(setup.ai ? { last_analysis: { result: setup.ai, image_path: null, created_at: new Date().toISOString() } } : {});
    return answer(null);
  },
  functions: { invoke: async () => ({ data: null, error: null }) },
  storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }), remove: async () => ({ data: [], error: null }), upload: async () => ({ data: null, error: null }) }) },
  channel() { const ch = { on() { return ch; }, subscribe() { return ch; }, unsubscribe() {} }; return ch; },
  removeChannel() {},
  auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
};
function Page() {
  const [open, setOpen] = React.useState(true);
  return open ? <ProductFormDialog open onOpenChange={setOpen} product={setup.product || null} tenantId="t1" /> : <p id="closed">Closed</p>;
}
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><BrowserRouter><Page /></BrowserRouter></QueryClientProvider>);
`;
const stubs = [
  [/(^|\/)supabaseClient(\.js)?$/, `export const getSupabase = async () => window.__client; export const SUPABASE_URL = 'https://project.example.invalid'; export const supabase = window.__client;`],
  [/tenant\/TenantContext$/, `import { createContext } from 'react'; const s = window.__setup; const tenant = { id: 't1', name: 'Apptelier', seller_type: s.business ? 'merchant' : 'individual', industry: s.business ? 'f&b' : 'retail', currency: s.currency || 'SGD', country: 'SG' }; export const useTenant = () => ({ tenant, tenantId: 't1', user: null, hasPermission: () => true }); export default createContext(null);`],
  [/lib\/AppUserContext$/, `export const useAppUser = () => ({ appUser: { email: 'o@x.sg' } }); export const cookieUtils = { clear() {}, get() { return null; }, set() {} };`],
  [/^@\/lib\/db$/, `export default { entities: { Product: {} } };`],
];
const built = await build({
  stdin: { contents: PAGE, resolveDir: app, loader: 'jsx' }, write: false, bundle: true, format: 'esm', jsx: 'automatic', alias: { '@': path.join(app, 'src') }, nodePaths: [path.join(app, 'node_modules')],
  loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl', '.mp3': 'dataurl' }, define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  plugins: [{ name: 'stand-ins', setup(b) {
    stubs.forEach(([filter], i) => b.onResolve({ filter }, () => ({ path: String(i), namespace: 'stub' })));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ loader: 'jsx', resolveDir: app, contents: stubs[Number(args.path)][1] }));
  } }],
});
const js = built.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const appHtml = await readFile(path.join(app, 'dist/app.html'), 'utf8');
const css = (await Promise.all([...appHtml.matchAll(/href="\/(assets\/[^"]+\.css)"/g)].map((m) => readFile(path.join(app, 'dist', m[1]), 'utf8')))).join('\n').replace(/<\/style/gi, '<\\/style');
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><style>body{margin:0;font-family:Inter,system-ui,sans-serif}</style></head><body><div id="root"></div><script type="module">${js}</script></body></html>`;
const server = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html); });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' }); }

const problems = [];
const BIKE = { id: 'bike', name: 'Electric bike', price: 2000, category_id: 'c1', explore_kind: 'goods', is_active: true, variants: [], tags: [], images: [], sku: 'BIK' };
async function open({ product = null, business = false, ai = null, lang = 'en', width = 360, height = 740 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-SG', timezoneId: 'Asia/Singapore' });
  await context.route('**/*', (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
  await context.addInitScript(({ setup, lang }) => { window.__setup = setup; localStorage.setItem('sellio_app_language', lang); }, { setup: { product, business, ai }, lang });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`${lang}: ${error.message}`));
  await page.goto(`${base}/Products`);
  await page.getByText(/^(Pricing|定价|价格|Harga|Penetapan harga)$/).first().waitFor();
  await page.waitForTimeout(150);
  const body = page.locator('.overflow-y-auto').first();
  const form = {
    page,
    price: page.locator('input[type="number"]').first(),
    name: page.locator('input.mt-1\\.5').first(),
    // As a person does: down the whole form, then the button that's always there.
    save: async () => { await body.evaluate((el) => { el.scrollTop = el.scrollHeight; }); await page.locator('button.flex-1.text-white').last().click(); await page.waitForTimeout(650); },
    saved: () => page.evaluate(() => window.__saved),
    // The messages on the form, and which of them the person can see.
    messages: () => page.evaluate(() => {
      const box = document.querySelector('.overflow-y-auto')?.getBoundingClientRect();
      if (!box) return []; // saved, and closed
      return [...document.querySelectorAll('[data-problem]')].map((el) => { const r = el.getBoundingClientRect(); return { says: el.textContent, seen: r.top >= box.top && r.bottom <= box.bottom, alert: el.getAttribute('role') === 'alert' }; });
    }),
    close: () => context.close(),
  };
  return form;
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };

try {
  // ── No price ──
  let form = await open();
  await form.name.fill('Sofa');
  await form.page.locator('[data-kind="goods"]').click();
  await form.save();
  assert.deepEqual(await form.messages(), [{ says: 'Price is required', seen: true, alert: true }], 'said, and on screen');
  assert.deepEqual(await form.saved(), [], 'nothing saved');
  assert.equal(await form.price.getAttribute('aria-invalid'), 'true');
  const [message, field] = [await form.page.locator('[data-problem]').boundingBox(), await form.price.boundingBox()];
  assert.ok(message.y >= field.y + field.height && message.y - field.y - field.height < 12, 'right under the Price');
  await shot(form.page, 'no-price');
  await form.price.pressSequentially('18');
  assert.deepEqual(await form.messages(), [], 'typing one takes the message away');
  await form.save();
  assert.deepEqual((await form.saved()).map((p) => [p.name, p.price]), [['Sofa', 18]]);
  await form.close();
  passed('A new listing without a price says “Price is required” under the field, on screen from the foot of the form; with a price it’s saved');

  // ── A price that's cleared; a 0 that's typed ──
  form = await open({ product: BIKE });
  assert.equal(await form.price.inputValue(), '2000');
  await form.price.fill('');
  await form.save();
  assert.deepEqual([await form.messages(), await form.saved()], [[{ says: 'Price is required', seen: true, alert: true }], []], 'the bike isn’t saved at S$0.00');
  for (const key of ['0', '.', '5', '0']) await form.price.press(key === '.' ? 'Period' : key);
  assert.equal(await form.price.inputValue(), '0.50', 'typed as it’s written');
  await form.save();
  assert.deepEqual((await form.saved()).map((p) => p.price), [0.5]);
  await form.close();
  form = await open({ product: BIKE });
  await form.price.fill('');
  await form.price.press('0');
  assert.equal(await form.price.inputValue(), '0', 'a 0 stays where it’s typed');
  await form.save();
  assert.deepEqual([await form.messages(), (await form.saved()).map((p) => p.price)], [[], [0]], 'a free item, on purpose');
  await form.close();
  form = await open({ product: { ...BIKE, price: 0 } });
  assert.equal(await form.price.inputValue(), '0', 'and shows as 0 when it’s opened again');
  await form.close();
  passed('A price that’s cleared is asked for (it was saved as S$0.00); 0 and 0.50 can be typed and are saved as they are');

  // ── The AI's suggestion ──
  const suggestion = { name: 'Corner sofa', description: 'Grey, three seats.', price: null, tags: ['sofa'], confidence: 0.9 };
  form = await open({ ai: suggestion });
  await form.page.locator('[data-kind="goods"]').click();
  await form.price.fill('250');
  await form.page.getByTestId('ai-last-suggestion').click();
  await form.page.getByRole('button', { name: 'Apply to Form' }).click();
  await form.page.waitForTimeout(250);
  assert.deepEqual([await form.name.inputValue(), await form.price.inputValue()], ['Corner sofa', '250'], 'no price suggested: the one typed stays');
  await form.close();
  form = await open({ ai: suggestion });
  await form.page.locator('[data-kind="goods"]').click();
  await form.save();
  assert.deepEqual((await form.messages()).map((m) => m.says), ['Listing name is required', 'Price is required']);
  await form.page.getByTestId('ai-last-suggestion').click();
  await form.page.getByRole('button', { name: 'Apply to Form' }).click();
  await form.page.waitForTimeout(250);
  assert.deepEqual((await form.messages()).map((m) => m.says), ['Price is required'], 'the name came with it, the price didn’t');
  await form.save();
  assert.deepEqual(await form.saved(), [], 'so it isn’t added at S$0.00');
  await form.close();
  form = await open({ ai: { ...suggestion, price: 320 } });
  await form.page.locator('[data-kind="goods"]').click();
  await form.save();
  await form.page.getByTestId('ai-last-suggestion').click();
  await form.page.getByRole('button', { name: 'Apply to Form' }).click();
  await form.page.waitForTimeout(250);
  assert.deepEqual([await form.messages(), await form.price.inputValue()], [[], '320'], 'a suggested price goes in, and answers the message');
  await form.close();
  passed('An AI suggestion without a price leaves the price as it is, and a listing with none is still asked for one');

  // ── The first thing to fix is the one brought into view ──
  form = await open();
  await form.save();
  assert.deepEqual((await form.messages()).map((m) => [m.says, m.seen]), [['Listing name is required', true], ['Choose Food/drinks or Goods', true], ['Price is required', false]], 'from the top');
  await shot(form.page, 'nothing-filled');
  await form.name.fill('Sofa');
  await form.page.locator('[data-kind="goods"]').click();
  // Its part folded away: each try opens it.
  for (let i = 0; i < 2; i += 1) {
    await form.page.getByRole('button', { name: 'Pricing', exact: true }).click();
    assert.equal(await form.page.locator('[data-problem]').count(), 0);
    await form.save();
    assert.deepEqual(await form.messages(), [{ says: 'Price is required', seen: true, alert: true }], `folded, try ${i + 1}`);
  }
  // Then the delivery charge of its own, lower down.
  await form.price.fill('300');
  await form.page.getByText('A charge for this listing').click();
  await form.save();
  assert.deepEqual(await form.messages(), [{ says: 'Enter the delivery charge', seen: true, alert: true }]);
  assert.deepEqual(await form.saved(), []);
  await form.close();
  passed('Each Save brings the first thing to fix into view, from the top, and opens the part it’s in if that was folded away');

  // ── A business's product ──
  form = await open({ business: true });
  await form.name.fill('Kopi');
  await form.save();
  assert.deepEqual((await form.messages()).map((m) => [m.says, m.seen, m.alert]), [['Choose or type a category', true, true], ['Price is required', false, true]]);
  await form.close();
  form = await open({ business: true, product: { ...BIKE, explore_kind: null, name: 'Kopi', price: 1.6 } });
  await form.price.fill('');
  await form.save();
  assert.deepEqual([await form.messages(), await form.saved()], [[{ says: 'Price is required', seen: true, alert: true }], []]);
  await form.close();
  passed('A business’s product asks for its category and price the same way');

  // ── Four languages on a 360px phone ──
  for (const [lang, says] of [['en', 'Price is required'], ['zh', '请填写价格'], ['ms', 'Harga diperlukan'], ['id', 'Harga wajib diisi']]) {
    form = await open({ product: BIKE, lang });
    await form.price.fill('');
    await form.save();
    assert.deepEqual(await form.messages(), [{ says, seen: true, alert: true }], lang);
    const wide = await form.page.evaluate(() => { const col = document.querySelector('[data-problem]').parentElement.getBoundingClientRect(); const r = document.createRange(); r.selectNodeContents(document.querySelector('[data-problem]')); return [r.getBoundingClientRect().right <= col.right + 1, r.getClientRects().length]; });
    assert.deepEqual(wide, [true, 1], `${lang}: on one line, inside its column`);
    await shot(form.page, `no-price-${lang}`);
    await form.close();
  }
  passed('In English, 中文, Malay and Indonesian, on one line under the field on a 360px phone');

  assert.deepEqual(problems, [], 'no errors on any page');
  console.log(`\n${passes} checks passed`);
} finally {
  await browser.close();
  server.close();
}
