// The item form with a rich description (src/components/products/ProductFormDialog.jsx, 29 Nov
// 2026), with Supabase as a stand-in and the editor itself replaced by buttons that change the
// description the way DescriptionEditor.jsx does (rich-description.browser.mjs checks the editor):
//  • Save sends the rich description (the database writes its plain words) or, for plain
//    paragraphs, the words alone;
//  • a food and drinks shop's item has Food details, saved cleaned; other shops' items have none;
//  • Save waits while a photo is still uploading;
//  • a home seller says what each listing is (Food/drinks or Goods, for Explore): required, and
//    saved with it; a business isn't asked (its items follow its industry);
//  • photos taken out of the description, and uploads not kept, are removed from storage after
//    Save; Cancel removes uploads that weren't saved; nothing outside the shop's descriptions
//    folder is ever removed.
// Run: node verification/rich-description-form.dom.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, copyFile, writeFile, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { JSDOM, VirtualConsole } = require('jsdom');
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', (error) => { if (!/Not implemented/.test(error?.message)) console.error(error); });
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/Products', pretendToBeVisual: true, virtualConsole });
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
win.HTMLElement.prototype.scrollIntoView = () => {};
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

const PREFIX = 'https://gzktuteedbtnaxfdylyu.supabase.co/storage/v1/object/public/product-images/';
const photoUrl = (name, tenant = 't1') => `${PREFIX}${tenant}/descriptions/${name}`;
const photo = (name) => ({ type: 'photo', url: photoUrl(name), width: 100, ratio: 1 });
const para = (text, extra = {}) => ({ type: 'paragraph', text: [{ text, ...extra }] });

// ── Stand-ins ──
globalThis.calls = [];
globalThis.toasts = [];
const answer = (data) => ({ data, error: null });
globalThis.supabaseFixture = {
  from(table) {
    const q = {
      _op: 'select', _payload: null,
      select() { return q; }, eq() { return q; }, order() { return q; }, limit() { return q; }, in() { return q; }, ilike() { return q; },
      update(payload) { q._op = 'update'; q._payload = payload; globalThis.calls.push(['update', table, payload]); return q; },
      insert(payload) { q._op = 'insert'; globalThis.calls.push(['insert', table, payload]); return q; },
      delete() { q._op = 'delete'; return q; },
      maybeSingle() { return Promise.resolve(answer(null)); },
      single() { return Promise.resolve(answer(table === 'products' && q._op === 'insert' ? { id: 'new-1', sku: 'SKU1', tenant_id: 't1' } : null)); },
      then(resolve, reject) { return Promise.resolve(answer([])).then(resolve, reject); },
    };
    return q;
  },
  rpc: () => Promise.resolve(answer(null)),
  storage: {
    from: () => ({
      remove: async (paths) => { globalThis.calls.push(['remove', paths]); return { data: [], error: null }; },
      upload: async () => ({ error: null }),
      getPublicUrl: (p) => ({ data: { publicUrl: PREFIX + p } }),
    }),
  },
};
const stubs = {
  supabase: `export const getSupabase = async () => globalThis.supabaseFixture; export const SUPABASE_URL = 'https://gzktuteedbtnaxfdylyu.supabase.co';`,
  sonner: `const note = (m) => { globalThis.toasts.push(String(m)); }; export const toast = Object.assign(note, { success: note, error: note, info: note, message: note, dismiss() {} }); export const Toaster = () => null;`,
  tenant: `import { createContext } from 'react'; export const useTenant = () => globalThis.tenantFixture; export default createContext(null);`,
  user: `export const useAppUser = () => ({ appUser: { email: 'o@x.sg' } }); export const cookieUtils = { clear() {}, get() { return null; }, set() {} };`,
  db: `export default { entities: { Product: { delete: async () => {} } } };`,
  back: `export const useBackToClose = () => {}; export const handOverBackStep = () => false; export const removeBackStep = () => {};`,
  ai: `import React from 'react'; const AI = React.forwardRef(() => null); export default AI; export const cleanupDeletedImages = async () => {};`,
  // The editor: buttons doing what DescriptionEditor does (onChange, uploads, the photos it put in storage).
  editor: `import React from 'react';
export default function DescriptionEditor({ value, plainText, onChange, onUploadingChange, photos, editable, tenantId }) {
  globalThis.editorProps = { value, plainText, editable, tenantId, known: photos.known };
  return React.createElement('div', { 'data-testid': 'editor-stub' },
    React.createElement('button', { id: 'rich', onClick: () => { photos.uploaded(globalThis.newPhoto); onChange({ description_doc: globalThis.nextDoc, description: 'rich words' }); } }, 'rich'),
    React.createElement('button', { id: 'plain', onClick: () => onChange({ description_doc: null, description: 'Just words' }) }, 'plain'),
    React.createElement('button', { id: 'uploading', onClick: () => onUploadingChange(true) }, 'uploading'),
    React.createElement('button', { id: 'uploaded', onClick: () => { photos.uploaded(globalThis.newPhoto); onUploadingChange(false); } }, 'uploaded'));
}`,
};
const plugin = { name: 'form-stubs', setup(b) {
  const route = (filter, key) => b.onResolve({ filter }, () => ({ path: key, namespace: 'stub' }));
  route(/lib\/supabaseClient$/, 'supabase');
  route(/^sonner$/, 'sonner');
  route(/tenant\/TenantContext$/, 'tenant');
  route(/lib\/AppUserContext$/, 'user');
  route(/^@\/lib\/db$/, 'db');
  route(/lib\/useBackToClose$/, 'back');
  route(/\.\/AIProductAssistant$/, 'ai');
  route(/\.\/DescriptionEditor$/, 'editor');
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ loader: 'jsx', resolveDir: process.cwd(), contents: stubs[args.path] }));
} };
const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-rich-form-'));
const entry = path.join(tmp, 'entry.jsx');
await writeFile(entry, "export { default as ProductFormDialog } from '@/components/products/ProductFormDialog';");
const outfile = path.join(tmp, 'form.mjs');
await build({ entryPoints: [entry], outfile, bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic',
  alias: { '@': path.join(process.cwd(), 'src') }, plugins: [plugin], logLevel: 'silent', loader: { '.js': 'jsx' } });
const local = path.join(process.cwd(), '.rich-description-form.mjs');
await copyFile(outfile, local);
const { ProductFormDialog } = await import(pathToFileURL(local));

let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = (ms = 60) => act(async () => { await sleep(ms); });
const click = (el) => act(async () => { el.click(); await sleep(30); });
const byText = (host, re) => [...host.querySelectorAll('button')].find((b) => re.test(b.textContent));
// Typing into a React input: its value set the browser's way, then the input event.
const type = (input, value) => act(async () => {
  Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
  await sleep(20);
});

async function open(product, tenant) {
  globalThis.tenantFixture = { tenant, tenantId: tenant.id, hasPermission: () => true, isOwner: true };
  globalThis.calls = [];
  globalThis.toasts = [];
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  let closed = false;
  // Closing closes it, as every page that opens the form does (its uploads go as it closes).
  function Host() {
    const [isOpen, setOpen] = React.useState(true);
    return h(ProductFormDialog, { open: isOpen, product, tenantId: tenant.id, onOpenChange: (v) => { setOpen(v); if (!v) closed = true; }, onSaved() {} });
  }
  await act(async () => {
    root.render(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, null, h(Host))));
  });
  await settle(200);
  return { host, closed: () => closed, unmount: async () => { await act(async () => root.unmount()); host.remove(); } };
}
const FNB = { id: 't1', seller_type: 'merchant', industry: 'f&b', currency: 'SGD' };
const RETAIL = { id: 't1', seller_type: 'individual', industry: null, currency: 'SGD' };
// A home shop that was a food and drinks business once: it keeps its industry.
const HOME_BAKER = { id: 't1', seller_type: 'individual', industry: 'f&b', currency: 'SGD' };
const product = (extra = {}) => ({ id: 'p1', name: 'Kaya toast', price: 3, sku: 'KT', category_id: 'c1', is_active: true, variants: [], tags: [], ...extra });

try {
  // 1. A rich description and its photos.
  const before = { version: 1, blocks: [para('Toasted'), photo('a.webp'), photo('b.webp')] };
  let form = await open(product({ description: 'Toasted', description_doc: before, food_info: { allergens: ['egg'], spice: 0, portion: ' ' } }), FNB);
  assert.deepEqual(globalThis.editorProps.value, before, 'the editor starts from the saved description');
  assert.equal(globalThis.editorProps.tenantId, 't1');
  assert.ok(globalThis.editorProps.known(photoUrl('a.webp')), 'the item’s own photos can be pasted back');
  assert.ok(!globalThis.editorProps.known(photoUrl('x.webp', 't2')), 'another item’s photos can’t');
  assert.ok(form.host.querySelector('[data-testid="food-details"]'), 'a food and drinks shop’s item has Food details');
  assert.equal(form.host.querySelector('[data-testid="listing-kind"]'), null, 'a business isn’t asked What is it?');
  globalThis.newPhoto = photoUrl('c.webp');
  globalThis.nextDoc = { version: 1, blocks: [para('Toasted', { bold: true }), photo('a.webp'), photo('c.webp')] };
  await click(form.host.querySelector('#rich'));
  await click(byText(form.host, /^Save Changes$/));
  await settle(150);
  const update = globalThis.calls.find((c) => c[0] === 'update' && c[1] === 'products')[2];
  assert.deepEqual(update.description_doc, globalThis.nextDoc);
  assert.ok(!('description' in update), 'with a rich description the database writes the plain words');
  assert.deepEqual(update.food_info, { allergens: ['egg'], spice: 0 }, 'food details saved cleaned');
  assert.ok(!('explore_kind' in update), 'a business’s item follows its industry: no kind saved');
  assert.deepEqual(globalThis.calls.filter((c) => c[0] === 'remove').map((c) => c[1]), [['t1/descriptions/b.webp']], 'the photo taken out goes; a and the new c stay');
  assert.ok(form.closed(), 'the form closes after saving');
  await form.unmount();
  passed('Save sends the rich description (not its words), cleaned food details, and removes the photo taken out of it');

  // 2. Plain paragraphs save as words.
  form = await open(product({ description: 'Old', description_doc: { version: 1, blocks: [para('Old', { italic: true })] } }), FNB);
  await click(form.host.querySelector('#plain'));
  await click(byText(form.host, /^Save Changes$/));
  await settle(150);
  const plain = globalThis.calls.find((c) => c[0] === 'update' && c[1] === 'products')[2];
  assert.equal(plain.description, 'Just words');
  assert.equal(plain.description_doc, null);
  await form.unmount();
  passed('Plain paragraphs save as plain words, with no rich description');

  // 3. Save waits for a photo still uploading.
  form = await open(product({ explore_kind: 'goods' }), RETAIL);
  assert.equal(form.host.querySelector('[data-testid="food-details"]'), null, 'no Food details for a shop that isn’t food and drinks');
  await click(form.host.querySelector('#uploading'));
  await click(byText(form.host, /^Save Changes$/));
  await settle(80);
  assert.equal(globalThis.calls.filter((c) => c[0] === 'update').length, 0, 'nothing saved while uploading');
  assert.ok(globalThis.toasts.some((m) => /still uploading/.test(m)), globalThis.toasts.join());
  globalThis.newPhoto = photoUrl('d.webp');
  await click(form.host.querySelector('#uploaded'));
  await click(byText(form.host, /^Save Changes$/));
  await settle(150);
  const retail = globalThis.calls.find((c) => c[0] === 'update' && c[1] === 'products')[2];
  assert.ok(!('food_info' in retail), 'other shops’ items leave food details alone');
  assert.deepEqual(globalThis.calls.filter((c) => c[0] === 'remove').map((c) => c[1]), [['t1/descriptions/d.webp']], 'an upload the description didn’t keep goes');
  await form.unmount();
  passed('Save waits while a photo uploads; an upload not kept is removed; no Food details outside food and drinks');

  // 3b. Home sellers don't get Food details (Alvin, 29 Nov 2026), even with a food industry left
  // from a business plan; an item with food details from then keeps the section to change them.
  form = await open(product({ explore_kind: 'food' }), HOME_BAKER);
  assert.equal(form.host.querySelector('[data-testid="food-details"]'), null, 'no Food details for a home seller');
  await click(byText(form.host, /^Save Changes$/));
  await settle(150);
  const baker = globalThis.calls.find((c) => c[0] === 'update' && c[1] === 'products')[2];
  assert.ok(!('food_info' in baker), 'a home seller’s save leaves food details alone');
  await form.unmount();
  form = await open(product({ food_info: { allergens: ['milk'] } }), HOME_BAKER);
  assert.ok(form.host.querySelector('[data-testid="food-details"]'), 'an item that has food details still shows them, to change or clear');
  await form.unmount();
  passed('Home sellers get no Food details (an item that already has them keeps the section)');

  // 3c. What is it? (Alvin, 11 Dec 2026, "option 1"): a home seller says what each listing is,
  // for Explore's Food/drinks and Goods. Save waits until it's picked.
  form = await open(product(), RETAIL);
  const kindBox = form.host.querySelector('[data-testid="listing-kind"]');
  assert.ok(kindBox && /What is it\? \*/.test(kindBox.textContent), 'a home seller is asked What is it?');
  assert.deepEqual([...kindBox.querySelectorAll('[role="radio"]')].map((b) => [b.dataset.kind, b.textContent, b.getAttribute('aria-checked')]),
    [['food', 'Food/drinks', 'false'], ['goods', 'Goods', 'false']]);
  assert.match(kindBox.textContent, /Buyers find it under this on Explore\./);
  await click(byText(form.host, /^Save Changes$/));
  await settle(80);
  assert.equal(globalThis.calls.filter((c) => c[0] === 'update').length, 0, 'nothing saved until it is picked');
  assert.match(kindBox.textContent, /Choose Food\/drinks or Goods/);
  await click(kindBox.querySelector('[data-kind="goods"]'));
  assert.equal(kindBox.querySelector('[data-kind="goods"]').getAttribute('aria-checked'), 'true');
  assert.doesNotMatch(kindBox.textContent, /Choose Food\/drinks or Goods/, 'picking one clears the message');
  await click(byText(form.host, /^Save Changes$/));
  await settle(150);
  assert.equal(globalThis.calls.find((c) => c[0] === 'update' && c[1] === 'products')[2].explore_kind, 'goods', 'saved with the listing');
  await form.unmount();
  // A new listing goes in with its kind.
  form = await open(null, RETAIL);
  await type(form.host.querySelector('input[placeholder*="Pandan chiffon cake"]'), 'Pandan chiffon cake');
  await type(form.host.querySelector('input[type="number"]'), '18');
  await click(form.host.querySelector('[data-testid="listing-kind"] [data-kind="food"]'));
  await click(byText(form.host, /^Add listing$/));
  await settle(1500); // the form shows the new SKU for 1.2 s before closing
  const added = globalThis.calls.find((c) => c[0] === 'insert' && c[1] === 'products')?.[2];
  assert.equal(added?.explore_kind, 'food', 'a new listing is saved with its kind');
  assert.equal(added?.name, 'Pandan chiffon cake');
  await form.unmount();
  passed('Home sellers say what each listing is (Food/drinks or Goods): required and saved with it; businesses aren’t asked');

  // 4. Cancel removes uploads that weren't saved (and nothing the item already had).
  form = await open(product({ description_doc: { version: 1, blocks: [photo('a.webp')] } }), FNB);
  globalThis.newPhoto = photoUrl('e.webp');
  globalThis.nextDoc = { version: 1, blocks: [photo('a.webp'), photo('e.webp')] };
  await click(form.host.querySelector('#rich'));
  await click(byText(form.host, /^Cancel$/));
  await settle(80);
  assert.deepEqual(globalThis.calls.filter((c) => c[0] === 'remove').map((c) => c[1]), [['t1/descriptions/e.webp']]);
  assert.equal(globalThis.calls.filter((c) => c[0] === 'update').length, 0);
  await form.unmount();
  passed('Cancel removes the photos uploaded and not saved, and keeps the item’s own');

  // 5. Only the shop's own descriptions folder is ever tidied.
  form = await open(product({ description_doc: { version: 1, blocks: [{ type: 'photo', url: `${PREFIX}t2/descriptions/z.webp`, width: 100, ratio: 1 }, { type: 'photo', url: `${PREFIX}t1/products/cover.webp`, width: 100, ratio: 1 }] } }), FNB);
  globalThis.newPhoto = photoUrl('f.webp');
  globalThis.nextDoc = { version: 1, blocks: [para('Nothing else')] };
  await click(form.host.querySelector('#rich'));
  await click(byText(form.host, /^Save Changes$/));
  await settle(150);
  assert.deepEqual(globalThis.calls.filter((c) => c[0] === 'remove').map((c) => c[1]), [['t1/descriptions/f.webp']], 'another shop’s or a product photo is never removed');
  await form.unmount();
  passed('Only photos in the shop’s own descriptions folder are removed');

  console.log(`\n${passes} checks passed`);
} finally {
  await rm(local, { force: true });
  await rm(tmp, { recursive: true, force: true });
}
