// Each listing's own collection, delivery and delivery charge (Alvin, 1 Jan 2027: "allow each item to
// change for the self collection/delivery rather than fixing it all the same under setting > Selling"),
// the seller's side, with Supabase as a stand-in:
//  - Collection & delivery on a home seller's listing (components/products/ProductFormDeal.jsx): it
//    starts as Settings → Selling; what's changed is saved with that listing only, and put back the
//    same as the shop it follows Settings again; a business's form has none of it;
//  - the delivery charge: the shop's usual one (and a warning when the price makes it free), or its own;
//  - what's wrong is said there and nothing is saved until it's right;
//  - a way the shop doesn't offer can't be picked, and an item left with none says so;
//  - Settings → Selling warns, before Save, when turning a way off leaves listings nobody can order.
// The buyer's side, and how it all looks in each language: item-delivery.browser.mjs. The database's
// rules: item-delivery.test.mjs.
// Run: node verification/item-delivery.dom.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, copyFile, writeFile, readFile, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { JSDOM, VirtualConsole } = require('jsdom');
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', (error) => { if (!/Not implemented/.test(error?.message)) console.error(error); });
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/explore/listings', pretendToBeVisual: true, virtualConsole });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLTextAreaElement', 'DocumentFragment', 'Node', 'Event',
  'CustomEvent', 'MouseEvent', 'KeyboardEvent', 'FocusEvent', 'MutationObserver', 'NodeFilter', 'SVGElement', 'sessionStorage', 'localStorage', 'navigator', 'getComputedStyle']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = win.requestAnimationFrame.bind(win);
globalThis.cancelAnimationFrame = win.cancelAnimationFrame.bind(win);
win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
win.scrollTo = () => {};
const scrolledTo = [];
win.HTMLElement.prototype.scrollIntoView = function scrollIntoView() { scrolledTo.push(this); };
globalThis.ResizeObserver = win.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.IntersectionObserver = win.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } };
Object.defineProperty(win.navigator, 'onLine', { get: () => true, configurable: true });
console.warn = () => {};

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
const { MemoryRouter } = await import('react-router-dom');
const act = React.act;
const h = React.createElement;

// ── Stand-ins ──
globalThis.calls = [];
const answer = (data, error = null) => ({ data, error });
// How the shop sells (get_shop_selling and my_shop_selling), and the ways its listings have of their own.
globalThis.shop = null;
globalThis.ownWays = [];
globalThis.supabaseFixture = {
  from(table) {
    const q = { _op: 'select', _fields: '' };
    for (const k of ['eq', 'order', 'limit', 'in', 'ilike', 'not', 'or']) q[k] = (...args) => { (q._filters ||= []).push([k, ...args]); return q; };
    q.select = (fields) => { q._fields = fields; return q; };
    q.update = (payload) => { q._op = 'update'; globalThis.calls.push(['update', table, payload]); return q; };
    q.insert = (payload) => { q._op = 'insert'; globalThis.calls.push(['insert', table, payload]); return q; };
    q.delete = () => { q._op = 'delete'; return q; };
    q.maybeSingle = () => Promise.resolve(answer(null));
    q.single = () => Promise.resolve(answer(table === 'products' && q._op === 'insert' ? { id: 'new-1', sku: 'SKU1', tenant_id: 't1' } : null));
    q.then = (resolve, reject) => {
      if (table === 'products' && q._fields === 'deal_methods') { globalThis.countFilters = q._filters; return Promise.resolve(answer(globalThis.ownWays.map((deal_methods) => ({ deal_methods })))).then(resolve, reject); }
      return Promise.resolve(answer([])).then(resolve, reject);
    };
    return q;
  },
  rpc: (name, args) => {
    globalThis.calls.push(['rpc', name, args]);
    if (name === 'get_shop_selling') return globalThis.shop === 'fails' ? Promise.resolve(answer(null, { message: 'no' })) : new Promise((resolve) => setTimeout(() => resolve(answer(globalThis.shop)), 20));
    if (name === 'my_shop_selling') return Promise.resolve(answer({ saved: true, ...globalThis.shop }));
    if (name === 'save_shop_selling') return Promise.resolve(answer(args.p_settings));
    return Promise.resolve(answer(null));
  },
  storage: { from: () => ({ remove: async () => answer([]), upload: async () => answer(null), getPublicUrl: (p) => answer({ publicUrl: p }) }) },
};
const stubs = {
  supabase: `export const getSupabase = async () => globalThis.supabaseFixture; export const SUPABASE_URL = 'https://gzktuteedbtnaxfdylyu.supabase.co';`,
  sonner: `const note = () => {}; export const toast = Object.assign(note, { success: note, error: note, info: note, message: note, dismiss() {} }); export const Toaster = () => null;`,
  tenant: `import { createContext } from 'react'; export const useTenant = () => globalThis.tenantFixture; export default createContext(null);`,
  user: `export const useAppUser = () => ({ appUser: { email: 'o@x.sg' } }); export const cookieUtils = { clear() {}, get() { return null; }, set() {} };`,
  db: `export default { entities: { Product: { delete: async () => {} } } };`,
  back: `export const useBackToClose = () => {}; export const handOverBackStep = () => false; export const removeBackStep = () => {};`,
  ai: `import React from 'react'; const AI = React.forwardRef(() => null); export default AI; export const cleanupDeletedImages = async () => {};`,
  editor: `export default function DescriptionEditor() { return null; }`,
  map: `export default function AddressMap() { return null; }`,
};
const plugin = { name: 'item-delivery-stubs', setup(b) {
  const route = (filter, key) => b.onResolve({ filter }, () => ({ path: key, namespace: 'stub' }));
  route(/lib\/supabaseClient$/, 'supabase');
  route(/^sonner$/, 'sonner');
  route(/tenant\/TenantContext$/, 'tenant');
  route(/lib\/AppUserContext$/, 'user');
  route(/^@\/lib\/db$/, 'db');
  route(/lib\/useBackToClose$/, 'back');
  route(/\.\/AIProductAssistant$/, 'ai');
  route(/\.\/DescriptionEditor$/, 'editor');
  route(/ui-custom\/AddressMap$/, 'map');
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ loader: 'jsx', resolveDir: process.cwd(), contents: stubs[args.path] }));
} };
const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-item-delivery-'));
const entry = path.join(tmp, 'entry.jsx');
await writeFile(entry, `
export { default as ProductFormDialog } from '@/components/products/ProductFormDialog';
export { default as SellingSettingsForm } from '@/components/shop/SellingSettingsForm';
`);
const outfile = path.join(tmp, 'form.mjs');
await build({ entryPoints: [entry], outfile, bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic',
  alias: { '@': path.join(process.cwd(), 'src') }, plugins: [plugin], logLevel: 'silent', loader: { '.js': 'jsx' } });
const local = path.join(process.cwd(), '.item-delivery-dom.mjs');
await copyFile(outfile, local);
const { ProductFormDialog, SellingSettingsForm } = await import(pathToFileURL(local));

let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = (ms = 60) => act(async () => { await sleep(ms); });
const click = (el) => act(async () => { assert.ok(el, 'it is there to tap'); el.click(); await sleep(30); });
const byText = (host, re) => [...host.querySelectorAll('button')].find((b) => re.test(b.textContent));
const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const type = (input, value) => act(async () => {
  Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
  await sleep(20);
});

// Apptelier's own settings that day: both ways, S$5, free from S$80.
const BOTH = {
  collection: { enabled: true, area: null, notes: null },
  delivery: { enabled: true, fee_mode: 'extra', fee: 5, free_above: 80, areas: null, notes: null },
  preorder: { enabled: false, min_days: 1 },
};
const only = (way, base = BOTH) => ({ ...base, collection: { ...base.collection, enabled: way === 'collection' }, delivery: { ...base.delivery, enabled: way === 'delivery' } });
const HOME = { id: 't1', seller_type: 'individual', industry: null, currency: 'SGD' };
const CAFE = { id: 't1', seller_type: 'merchant', industry: 'f&b', currency: 'SGD' };
const bike = (extra = {}) => ({ id: 'bike', name: 'Electric bike', price: 2000, sku: 'BIK', category_id: 'c1', explore_kind: 'goods', is_active: true, variants: [], tags: [], deal_methods: null, delivery_charge: null, ...extra });

async function open(product, { shop = BOTH, tenant = HOME } = {}) {
  globalThis.tenantFixture = { tenant, tenantId: tenant.id, hasPermission: () => true, isOwner: true };
  globalThis.shop = shop;
  globalThis.calls = [];
  scrolledTo.length = 0;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  let closed = false;
  function Host() {
    const [isOpen, setOpen] = React.useState(true);
    return h(ProductFormDialog, { open: isOpen, product, tenantId: tenant.id, onOpenChange: (v) => { setOpen(v); if (!v) closed = true; }, onSaved() {} });
  }
  await act(async () => { root.render(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, null, h(Host)))); });
  await settle(120);
  const find = (sel) => host.querySelector(sel);
  const form = {
    host,
    closed: () => closed,
    part: () => find('[data-testid="listing-deal"]'),
    ways: () => Object.fromEntries([...host.querySelectorAll('[data-testid="listing-deal"] [role="checkbox"]')].map((b) => [text(b), b.getAttribute('aria-checked') === 'true' ? (b.disabled ? 'on, fixed' : 'on') : (b.disabled ? 'off, fixed' : 'off')])),
    way: (name) => [...host.querySelectorAll('[data-testid="listing-deal"] [role="checkbox"]')].find((b) => text(b) === name),
    charges: () => [...host.querySelectorAll('[data-testid="listing-deal"] input[type="radio"]')].map((r) => [text(r.closest('label')), r.checked]),
    charge: (re) => [...host.querySelectorAll('[data-testid="listing-deal"] input[type="radio"]')].find((r) => re.test(text(r.closest('label')))),
    amount: () => find('[data-testid="listing-deal-charge"]'),
    price: () => [...host.querySelectorAll('input[type="number"]')][0],
    save: async () => { await click(byText(host, /^(Save Changes|Add listing|Create Product)$/)); await settle(120); },
    saved: () => globalThis.calls.filter((c) => (c[0] === 'update' || c[0] === 'insert') && c[1] === 'products').map((c) => c[2]).pop(),
    unmount: async () => { await act(async () => root.unmount()); host.remove(); },
  };
  return form;
}
const own = (payload) => ({ deal_methods: payload.deal_methods, delivery_charge: payload.delivery_charge });

try {
  // 1. A listing starts as the shop, and stays so when nothing is changed.
  let form = await open(bike());
  assert.deepEqual(globalThis.calls.filter((c) => c[1] === 'get_shop_selling').map((c) => c[2]), [{ p_tenant_id: 't1' }], 'the shop’s settings, read once');
  assert.deepEqual(form.ways(), { 'Self-collect': 'on', Delivery: 'on' });
  assert.match(text(form.part()), /How do buyers get it\? \*/);
  assert.match(text(form.part()), /Starts from Settings › Selling\. Changing it here is for this listing only\./);
  assert.deepEqual(form.charges(), [['My usual chargeS$5.00, free from S$80.00', true], ['A charge for this listingFor big or heavy items. Charged for each one, and never free.', false]]);
  assert.equal(text(form.host.querySelector('[data-testid="listing-deal-free"]')), 'At S$2,000.00, buyers get free delivery on this one.');
  await form.save();
  assert.deepEqual(own(form.saved()), { deal_methods: null, delivery_charge: null }, 'nothing of its own: it follows Settings');
  assert.ok(form.closed());
  await form.unmount();
  passed('A listing starts as Settings › Selling (S$5, free from S$80), warns that a S$2,000 item is delivered free, and saves nothing of its own when nothing is changed');

  // 2. One tap: collection only. Back to both: the shop's again.
  form = await open(bike());
  await click(form.way('Delivery'));
  assert.deepEqual(form.ways(), { 'Self-collect': 'on', Delivery: 'off' });
  assert.match(text(form.part()), /Buyers can only collect this one\. Your other listings stay the same\./);
  assert.deepEqual(form.charges(), [], 'no delivery charge to set');
  await form.save();
  assert.deepEqual(own(form.saved()), { deal_methods: ['collection'], delivery_charge: null });
  await form.unmount();
  form = await open(bike({ deal_methods: ['collection'] }));
  assert.deepEqual(form.ways(), { 'Self-collect': 'on', Delivery: 'off' }, 'opened again, as it was saved');
  await click(form.way('Delivery'));
  assert.deepEqual(form.ways(), { 'Self-collect': 'on', Delivery: 'on' });
  await form.save();
  assert.deepEqual(own(form.saved()), { deal_methods: null, delivery_charge: null }, 'both again: it follows Settings from now on');
  await form.unmount();
  form = await open(bike());
  await click(form.way('Self-collect'));
  assert.match(text(form.part()), /This one is delivery only\. Your other listings stay the same\./);
  await form.save();
  assert.deepEqual(own(form.saved()), { deal_methods: ['delivery'], delivery_charge: null });
  await form.unmount();
  passed('One tap makes a listing collection only (or delivery only), saved with it; both again and it follows Settings');

  // 3. A delivery charge of its own.
  form = await open(bike());
  await click(form.charge(/A charge for this listing/));
  assert.equal(form.host.querySelector('[data-testid="listing-deal-free"]'), null, 'its own charge is never free: no warning');
  assert.equal(form.amount().value, '');
  await form.save();
  assert.equal(form.saved(), undefined, 'no amount: nothing saved');
  assert.match(text(form.part()), /Enter the delivery charge/);
  assert.equal(form.amount().getAttribute('aria-invalid'), 'true');
  assert.ok(scrolledTo.some((el) => form.part().contains(el) && /Enter the delivery charge/.test(text(el))), 'and it comes into view');
  await type(form.amount(), '500.01');
  assert.doesNotMatch(text(form.part()), /Enter the delivery charge/, 'typing takes the message away');
  await form.save();
  assert.equal(form.saved(), undefined);
  assert.match(text(form.part()), /The delivery charge can be at most S\$500\.00/);
  await type(form.amount(), '50');
  await form.save();
  assert.deepEqual(own(form.saved()), { deal_methods: null, delivery_charge: 50 });
  await form.unmount();
  form = await open(bike({ delivery_charge: 50 }));
  assert.equal(form.charge(/A charge for this listing/).checked, true);
  assert.equal(form.amount().value, '50');
  await click(form.way('Delivery'));
  await form.save();
  assert.deepEqual(own(form.saved()), { deal_methods: ['collection'], delivery_charge: null }, 'collection only: no charge is kept');
  await form.unmount();
  form = await open(bike({ delivery_charge: 50 }));
  await click(form.charge(/My usual charge/));
  await form.save();
  assert.deepEqual(own(form.saved()), { deal_methods: null, delivery_charge: null }, 'the usual charge again');
  await form.unmount();
  // An empty amount left behind on a listing that isn't delivered doesn't hold the save up.
  form = await open(bike());
  await click(form.charge(/A charge for this listing/));
  await click(form.way('Delivery'));
  await form.save();
  assert.deepEqual(own(form.saved()), { deal_methods: ['collection'], delivery_charge: null });
  await form.unmount();
  passed('A delivery charge of its own: an amount is needed, at most S$500, saved with the listing; gone when it’s collection only or back on the usual one');

  // 4. No way at all.
  form = await open(bike());
  await click(form.way('Delivery'));
  await click(form.way('Self-collect'));
  assert.deepEqual(form.ways(), { 'Self-collect': 'off', Delivery: 'off' });
  assert.match(text(form.part()), /Choose at least one way/);
  assert.equal(form.part().querySelector('[role="alert"]'), null, 'a word of help while they choose, not an error');
  // With its part folded away, Save opens it to show what's wrong.
  await click(byText(form.host, /^Collection & delivery$/));
  assert.equal(form.part(), null);
  await form.save();
  assert.equal(form.saved(), undefined);
  assert.equal(text(form.part().querySelector('[role="alert"]')), 'Choose at least one way');
  await click(form.way('Self-collect'));
  assert.equal(form.part().querySelector('[role="alert"]'), null);
  await form.save();
  assert.deepEqual(own(form.saved()), { deal_methods: ['collection'], delivery_charge: null });
  await form.unmount();
  passed('With no way chosen nothing is saved, and it says so (its part opens if it was folded away)');

  // 5. Only what the shop offers.
  form = await open(bike(), { shop: only('collection') });
  assert.deepEqual(form.ways(), { 'Self-collect': 'on, fixed', Delivery: 'off, fixed' });
  assert.match(text(form.part()), /Your shop only offers self-collection\. To deliver too, turn on delivery in Settings › Selling\./);
  await form.save();
  assert.deepEqual(own(form.saved()), { deal_methods: null, delivery_charge: null });
  await form.unmount();
  form = await open(bike(), { shop: only('delivery') });
  assert.deepEqual(form.ways(), { 'Self-collect': 'off, fixed', Delivery: 'on, fixed' });
  assert.match(text(form.part()), /Your shop only offers delivery\. For self-collection too, turn it on in Settings › Selling\./);
  assert.equal(form.charges().length, 2, 'its charge can still be its own');
  await form.unmount();
  // A listing whose way the shop turned off since: nobody can order it, one tap puts it right.
  form = await open(bike({ deal_methods: ['delivery'], delivery_charge: 50 }), { shop: only('collection') });
  assert.deepEqual(form.ways(), { 'Self-collect': 'off', Delivery: 'off, fixed' });
  assert.match(text(form.host.querySelector('[data-testid="listing-deal-off"]')), /Buyers can’t order this one now: the way you chose for it is turned off in Settings › Selling\./);
  await form.save();
  assert.deepEqual(own(form.saved()), { deal_methods: ['delivery'], delivery_charge: 50 }, 'saved for another reason: kept as it was');
  await form.unmount();
  form = await open(bike({ deal_methods: ['delivery'], delivery_charge: 50 }), { shop: only('collection') });
  await click(form.way('Self-collect'));
  assert.equal(form.host.querySelector('[data-testid="listing-deal-off"]'), null);
  await form.save();
  assert.equal(form.saved().deal_methods, null, 'as the shop');
  await form.unmount();
  passed('A way the shop doesn’t offer can’t be picked and says where to turn it on; a listing left with none says buyers can’t order it');

  // 6. Delivery in the shop's prices, no free amount, and rupiah.
  form = await open(bike(), { shop: { ...BOTH, delivery: { ...BOTH.delivery, fee_mode: 'included', fee: 0, free_above: null } } });
  assert.deepEqual(form.charges()[0], ['My usual chargeIncluded in my prices', true]);
  assert.equal(form.host.querySelector('[data-testid="listing-deal-free"]'), null);
  await form.unmount();
  form = await open(bike(), { shop: { ...BOTH, delivery: { ...BOTH.delivery, free_above: null } } });
  assert.deepEqual(form.charges()[0], ['My usual chargeS$5.00', true]);
  await form.unmount();
  form = await open(bike({ price: 79.99 }));
  assert.equal(form.host.querySelector('[data-testid="listing-deal-free"]'), null, 'S$79.99: not free yet');
  await type(form.price(), '80');
  assert.equal(text(form.host.querySelector('[data-testid="listing-deal-free"]')), 'At S$80.00, buyers get free delivery on this one.', 'follows the price as it’s typed');
  await form.unmount();
  form = await open(bike({ price: 9000000 }), { tenant: { ...HOME, currency: 'IDR' }, shop: { ...BOTH, delivery: { ...BOTH.delivery, fee: 15000, free_above: null } } });
  assert.deepEqual(form.charges()[0], ['My usual chargeRp15.000', true]);
  await click(form.charge(/A charge for this listing/));
  assert.match(text(form.part()), /Rp$/, 'the amount is in rupiah');
  assert.equal(form.amount().step, '1');
  await type(form.amount(), '5000001');
  await form.save();
  assert.match(text(form.part()), /The delivery charge can be at most Rp5\.000\.000/);
  await type(form.amount(), '250000');
  await form.save();
  assert.equal(form.saved().delivery_charge, 250000);
  await form.unmount();
  passed('The usual charge as the shop has it (in its prices, S$5, free from S$80); rupiah whole, at most Rp5.000.000');

  // 7. The settings can't be read: the listing keeps what it has.
  form = await open(bike({ deal_methods: ['collection'] }), { shop: 'fails' });
  assert.equal(text(form.part()), 'Couldn’t load your selling settings, so this part stays as it is.');
  await form.save();
  assert.deepEqual(own(form.saved()), { deal_methods: ['collection'], delivery_charge: null });
  await form.unmount();
  passed('When the shop’s settings can’t be read it says so, and Save keeps what the listing has');

  // 8. A new listing goes in with its own; a business's form has none of this.
  form = await open(null);
  await type(form.host.querySelector('input[placeholder*="Pandan chiffon cake"]'), 'Sofa');
  await type(form.price(), '300');
  await click(form.host.querySelector('[data-testid="listing-kind"] [data-kind="goods"]'));
  await click(form.charge(/A charge for this listing/));
  await type(form.amount(), '45.5');
  await form.save();
  await settle(1300);
  assert.deepEqual(own(form.saved()), { deal_methods: null, delivery_charge: 45.5 });
  await form.unmount();
  form = await open(bike({ explore_kind: null, deal_methods: ['collection'], delivery_charge: 9 }), { tenant: CAFE });
  assert.equal(form.part(), null);
  assert.equal(byText(form.host, /^Collection & delivery$/), undefined);
  assert.equal(globalThis.calls.filter((c) => c[1] === 'get_shop_selling').length, 0, 'nothing asked');
  await form.save();
  assert.ok(form.saved() && !('deal_methods' in form.saved()) && !('delivery_charge' in form.saved()), 'a business’s save leaves both alone');
  await form.unmount();
  passed('A new listing is saved with its own; a business’s form has no such part and leaves it alone');

  // 9. Settings → Selling: turning a way off that some listings depend on.
  const settings = async (shop, ownWays, props = {}) => {
    globalThis.shop = shop;
    globalThis.ownWays = ownWays;
    globalThis.calls = [];
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(h(SellingSettingsForm, { tenantId: 't1', currencySymbol: 'S$', country: '', ...props })); });
    await settle(80);
    return {
      host,
      warnings: () => [...host.querySelectorAll('[data-testid="selling-collection-only"], [data-testid="selling-delivery-only"]')].map(text),
      flip: (name) => click(host.querySelector(`[role="switch"][aria-label="${name}"]`)),
      unmount: async () => { await act(async () => root.unmount()); host.remove(); },
    };
  };
  let page = await settings(BOTH, [['collection'], ['delivery'], ['collection'], ['collection', 'delivery']], { intro: 'For all your listings.' });
  assert.ok(globalThis.countFilters.some(([k, a, b, c]) => k === 'not' && a === 'deal_methods' && b === 'is' && c === null) && globalThis.countFilters.some(([k, a]) => k === 'or' && /is_active/.test(a)),
    'only the listings on sale that have ways of their own are asked for');
  assert.match(text(page.host), /^For all your listings\./);
  assert.deepEqual(page.warnings(), [], 'both on: nothing to warn about');
  await page.flip('Delivery (postage & courier)');
  assert.deepEqual(page.warnings(), ['1 listing is delivery only. Buyers can’t order it while delivery is off.'], 'before Save');
  assert.equal(globalThis.calls.filter((c) => c[1] === 'save_shop_selling').length, 0);
  await page.flip('Delivery (postage & courier)');
  await page.flip('Self-collection');
  assert.deepEqual(page.warnings(), ['2 listings are collection only. Buyers can’t order them while self-collection is off.']);
  await page.unmount();
  page = await settings(only('collection'), []);
  assert.deepEqual(page.warnings(), [], 'no listing depends on it');
  assert.doesNotMatch(text(page.host), /all your listings/, 'setting up a shop has no such line');
  await page.unmount();
  const settingsPage = await readFile(path.join(process.cwd(), 'src/pages/TenantSettings.jsx'), 'utf8');
  assert.match(settingsPage, /<SellingSettingsForm [^>]*intro=\{t\('Self-collection and delivery here are for all your listings\. To change them for just one, edit that listing\.'\)\}/);
  passed('Settings › Selling says it’s for all the listings and where to change just one, and warns before Save how many can’t be ordered once a way is off');

  console.log(`\n${passes} checks passed`);
} finally {
  await rm(local, { force: true });
  await rm(tmp, { recursive: true, force: true });
}
