// Photos a seller uploads but doesn't use aren't kept (Alvin, 17 Dec 2026: "whichever images
// that are not being used will not be saved. Otherwise we will have lots of cleanups to do"):
//   1. lib/uploadSession.js: which addresses are this shop's pictures; after a save only the
//      unused uploads go; closed without saving they all go, and one that finishes uploading
//      after that goes as soon as it's in; another shop's or another bucket's never; dropUpload
//      (a new logo or payment QR whose save failed).
//   2. The real Add/Edit listing window (products/ProductFormDialog.jsx with the real
//      AIProductAssistant; stand-ins for the database, storage and the description editor),
//      for a business and a home seller: saved → only the photos the item doesn't use go (a
//      failed AI analysis's photo, a description photo taken out); closed with ✕, by Back (the
//      parent closes it) or by leaving the page → every upload of that opening goes; a photo
//      still uploading when it closes goes once it's in; a save that fails removes nothing; the
//      photos the item had before are never touched.
// Run from the app root: node verification/upload-session.dom.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, rm, copyFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/Products', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLButtonElement', 'HTMLSelectElement', 'DocumentFragment', 'Node',
  'Event', 'CustomEvent', 'KeyboardEvent', 'FocusEvent', 'NodeFilter', 'MouseEvent', 'PointerEvent', 'MutationObserver', 'sessionStorage', 'localStorage', 'navigator',
  'getComputedStyle', 'history', 'location', 'FileReader', 'File', 'Blob']) {
  if (win[key]) Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = win.requestAnimationFrame.bind(win);
globalThis.cancelAnimationFrame = win.cancelAnimationFrame.bind(win);
win.scrollTo = () => {};
win.HTMLElement.prototype.scrollIntoView = () => {};
win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.matchMedia = win.matchMedia;
class Quiet { observe() {} unobserve() {} disconnect() {} }
globalThis.ResizeObserver = win.ResizeObserver = Quiet;
globalThis.IntersectionObserver = win.IntersectionObserver = Quiet;
URL.createObjectURL ??= () => 'blob:sellio-test';
URL.revokeObjectURL ??= () => {};
const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { MemoryRouter } = await import('react-router-dom');
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
const act = React.act;
const h = React.createElement;

const app = process.cwd();
const SHOP = 'shop-1';
const BASE = 'https://project.example.invalid/storage/v1/object/public';
const urlOf = (p, bucket = 'product-images') => `${BASE}/${bucket}/${encodeURI(p)}`;

// Storage and the database, as the form uses them.
const storage = { files: new Set(), removed: [], uploads: [] };
const db = { log: [], failUpdate: false };
globalThis.uploadGate = null;
const builder = (table) => {
  const op = { table, kind: 'select', payload: null, single: false };
  const answer = () => {
    db.log.push(op);
    if (table === 'products' && op.kind === 'update' && db.failUpdate) return { data: null, error: { message: 'Network request failed' } };
    if (table === 'products' && op.kind === 'insert') return { data: { id: 'p-new', sku: 'SKU-NEW', tenant_id: SHOP, stock_quantity: 0, low_stock_threshold: 5 }, error: null };
    return { data: op.single ? null : [], error: null };
  };
  const chain = new Proxy({}, {
    get(_, prop) {
      if (prop === 'then') return (resolve, reject) => Promise.resolve(answer()).then(resolve, reject);
      if (prop === 'single' || prop === 'maybeSingle') return () => { op.single = true; return chain; };
      if (['update', 'insert', 'upsert', 'delete'].includes(prop)) return (payload) => { op.kind = prop; op.payload = payload; return chain; };
      return () => chain;
    },
  });
  return chain;
};
globalThis.fakeSupabase = {
  storage: {
    from: (bucket) => ({
      upload: async (p) => {
        if (globalThis.uploadGate) await globalThis.uploadGate;
        storage.files.add(`${bucket}/${p}`);
        storage.uploads.push(p);
        return { data: { path: p }, error: null };
      },
      getPublicUrl: (p) => ({ data: { publicUrl: urlOf(p, bucket) } }),
      remove: async (paths) => {
        for (const p of paths) { storage.removed.push(p); storage.files.delete(`${bucket}/${p}`); }
        return { data: paths.map((name) => ({ name })), error: null };
      },
    }),
  },
  from: builder,
  rpc: async () => ({ data: null, error: null }),
  functions: {
    // The AI can't make out a product: the photo it was sent stays uploaded and unused.
    invoke: async (name) => (name === 'analyzeProductImage' ? { data: { confidence: 0.1 }, error: null } : { data: null, error: null }),
  },
  auth: { getSession: async () => ({ data: { session: null } }) },
};

const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-upload-session-'));
const local = path.join(app, '.upload-session-bundle.mjs');
const mocks = {
  supabase: "export const getSupabase = async () => globalThis.fakeSupabase; export const SUPABASE_URL = 'https://project.example.invalid';",
  tenant: 'export const useTenant = () => globalThis.tenantState; export const TenantProvider = ({ children }) => children;',
  toast: [
    'const push = (kind) => (m) => (globalThis.toasts ||= []).push([kind, m]);',
    'export const toast = Object.assign(push("info"), { error: push("error"), success: push("success"), warning: push("warning"), info: push("info"), message: push("message"), dismiss() {} });',
    'export const Toaster = () => null;',
  ].join('\n'),
  // Photos are "shrunk" at once (jsdom draws nothing); the rest of imageShrink.js is the real one.
  shrink: [
    `export * from ${JSON.stringify(path.join(app, 'src/lib/imageShrink.js'))};`,
    "export async function shrinkImage() { return { blob: new globalThis.window.Blob(['photo'], { type: 'image/webp' }), type: 'image/webp', ext: 'webp', width: 800, height: 800 }; }",
  ].join('\n'),
  // The description editor: a photo kept in the words, or one uploaded and then taken out.
  editor: [
    "import { useRef } from 'react';",
    'export default function DescriptionEditor({ value, onChange, tenantId, photos }) {',
    '  const count = useRef(0);',
    '  const add = async (keep) => {',
    '    const bucket = globalThis.fakeSupabase.storage.from("product-images");',
    '    const p = `${tenantId}/descriptions/${keep ? "kept" : "dropped"}-${++count.current}-${globalThis.descriptionRun}.webp`;',
    '    await bucket.upload(p);',
    '    const url = bucket.getPublicUrl(p).data.publicUrl;',
    '    photos?.uploaded?.(url);',
    '    if (keep) onChange({ description_doc: { blocks: [...(value?.blocks || []), { type: "photo", url }] }, description: "" });',
    '  };',
    '  return (<div>',
    '    <button type="button" data-testid="description-keep" onClick={() => add(true)}>keep</button>',
    '    <button type="button" data-testid="description-drop" onClick={() => add(false)}>drop</button>',
    '  </div>);',
    '}',
  ].join('\n'),
};
const plugin = { name: 'upload-session-fixtures', setup(builder_) {
  for (const [filter, key] of [[/(^|\/)supabaseClient$/, 'supabase'], [/TenantContext$/, 'tenant'], [/^sonner$/, 'toast'], [/(^|\/)imageShrink$/, 'shrink'], [/(^|\/)DescriptionEditor$/, 'editor']]) {
    builder_.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
  }
  builder_.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'jsx', contents: mocks[args.path], resolveDir: app }));
} };

let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const settle = async (ms = 0) => { await act(async () => { await sleep(ms); }); };
const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const click = async (el, what = 'button') => {
  assert.ok(el, `${what} there`);
  await act(async () => { el.dispatchEvent(new win.MouseEvent('click', { bubbles: true })); });
  await settle(20);
};
const button = (label) => [...document.body.querySelectorAll('button')].find((b) => text(b) === label);
const typeInto = async (field, value) => {
  assert.ok(field, 'field there');
  const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set;
  await act(async () => { setter.call(field, value); field.dispatchEvent(new win.Event('input', { bubbles: true })); });
};
// A photo chosen in one of the window's photo buttons (their file inputs carry the label).
const pick = async (label, name = 'photo.jpg', { wait = true } = {}) => {
  const input = document.body.querySelector(`input[type="file"][aria-label="${label}"]`);
  assert.ok(input, `"${label}" there`);
  Object.defineProperty(input, 'files', { value: [new win.File(['photo'], name, { type: 'image/jpeg' })], configurable: true });
  await act(async () => { input.dispatchEvent(new win.Event('change', { bubbles: true })); });
  if (wait) await settle(30);
};
const closeX = () => document.body.querySelector('.lucide-x')?.closest('button');
const newUploads = (from) => storage.uploads.slice(from);
const removedSince = (from) => [...new Set(storage.removed.slice(from))].sort();
const sorted = (list) => [...new Set(list)].sort();
const lastWrite = (kind) => db.log.filter((op) => op.table === 'products' && op.kind === kind).at(-1);

try {
  await build({
    stdin: {
      resolveDir: app, loader: 'js',
      contents: "export { default as ProductFormDialog } from '@/components/products/ProductFormDialog'; export * as lib from '@/lib/uploadSession';",
    },
    outfile: path.join(tmp, 'bundle.mjs'), bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic',
    alias: { '@': path.join(app, 'src') }, plugins: [plugin], logLevel: 'silent',
  });
  await copyFile(path.join(tmp, 'bundle.mjs'), local);
  const { ProductFormDialog, lib } = await import(pathToFileURL(local));

  // ── 1. lib/uploadSession.js ──
  {
    const { picturePath, uploadSession, dropUpload } = lib;
    assert.equal(picturePath(urlOf('shop-1/products/a b.webp') + '?v=2#x'), 'shop-1/products/a b.webp');
    assert.equal(picturePath(urlOf('shop-1/products/c.webp')), 'shop-1/products/c.webp');
    assert.equal(picturePath(urlOf('shop-1/x.webp', 'chat-images')), '', 'another bucket');
    assert.equal(picturePath(`${BASE}/product-images/shop-1/../shop-2/products/a.webp`), '', 'no way out of the folder');
    assert.equal(picturePath(`${BASE}/product-images/shop-1/%E0%A4%A.webp`), '', 'a broken address');
    assert.equal(picturePath(''), '');
    assert.equal(picturePath(null), '');
    assert.equal(picturePath('data:image/png;base64,AAAA'), '');
    passed('picturePath: this bucket only, decoded, without ?/#, never out of its folder');

    const calls = [];
    const remove = (list) => { if (list.length) calls.push([...list]); };
    const s = uploadSession(SHOP, { remove });
    s.add(urlOf('shop-1/products/kept.webp'));
    s.add(urlOf('shop-1/products/unused.webp'));
    s.add(urlOf('shop-1/descriptions/unused.webp'));
    s.add(urlOf('shop-2/products/theirs.webp')); // another shop's: never this session's
    s.add(urlOf('shop-1/products/chat.webp', 'chat-images'));
    s.add('https://cdn.pixabay.com/photo/1.jpg');
    assert.equal(s.size, 3);
    s.settle([urlOf('shop-1/products/kept.webp'), null, '']);
    assert.deepEqual(calls, [['shop-1/products/unused.webp', 'shop-1/descriptions/unused.webp']]);
    assert.equal(s.size, 0);
    s.add(urlOf('shop-1/products/after-save.webp')); // still open after a save
    assert.equal(calls.length, 1);
    s.discard();
    assert.deepEqual(calls.at(-1), ['shop-1/products/after-save.webp']);
    s.add(urlOf('shop-1/products/late.webp')); // in after closing: goes at once
    assert.deepEqual(calls.at(-1), ['shop-1/products/late.webp']);
    s.add(urlOf('shop-2/products/late.webp'));
    assert.equal(calls.length, 3);
    const none = uploadSession(undefined, { remove });
    none.add(urlOf('undefined/products/a.webp'));
    none.discard();
    assert.equal(calls.length, 3, 'no shop, nothing');
    passed('uploadSession: settle keeps the saved ones, discard and late uploads go, only this shop');

    dropUpload(SHOP, urlOf('shop-1/logo/1.webp'), { remove });
    assert.deepEqual(calls.at(-1), ['shop-1/logo/1.webp']);
    dropUpload(SHOP, urlOf('shop-2/logo/1.webp'), { remove });
    assert.equal(calls.length, 4);
    passed('dropUpload: a logo or QR whose save failed goes, never another shop\'s');
  }

  // ── 2. The real Add/Edit listing window ──
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const saved = [];
  function Harness({ product }) {
    const [open, setOpen] = React.useState(true);
    globalThis.setFormOpen = setOpen;
    return h(ProductFormDialog, { open, onOpenChange: setOpen, product, tenantId: SHOP, onSaved: (id) => saved.push(id) });
  }
  let run = 0;
  const show = async (product) => {
    globalThis.descriptionRun = ++run;
    await act(async () => {
      root.render(h(QueryClientProvider, { client: queryClient }, h(MemoryRouter, null, h(Harness, { key: run, product }))));
    });
    await settle(30);
  };
  const business = { tenant: { id: SHOP, seller_type: 'business', industry: 'retail', currency: 'SGD' }, hasPermission: () => true };
  const home = { tenant: { id: SHOP, seller_type: 'individual', currency: 'SGD' }, hasPermission: () => true };
  const savedCover = 'shop-1/products/saved-cover.webp';
  const savedSecond = 'shop-1/products/saved-second.webp';
  const existing = { id: 'p1', name: 'Kaya toast', price: 4.5, sku: 'KT1', category_id: 'c1', image_url: urlOf(savedCover), images: [urlOf(savedSecond)], description_doc: null };
  storage.files.add(`product-images/${savedCover}`);
  storage.files.add(`product-images/${savedSecond}`);

  // A business edits an item: a new photo and a description photo kept, one description photo
  // taken out. Saved: only that one goes; the item's photos, old and new, stay.
  {
    globalThis.tenantState = business;
    const up = storage.uploads.length; const rm0 = storage.removed.length;
    await show(existing);
    await pick('Add another photo', 'side.jpg');
    await click(document.querySelector('[data-testid="description-keep"]'), 'description keep');
    await click(document.querySelector('[data-testid="description-drop"]'), 'description drop');
    const [added, kept, dropped] = newUploads(up);
    assert.match(added, /^shop-1\/products\/\d+-side\.webp$/);
    assert.match(kept, /^shop-1\/descriptions\/kept-/);
    assert.match(dropped, /^shop-1\/descriptions\/dropped-/);
    assert.deepEqual(removedSince(rm0), [], 'nothing goes before Save');
    await click(button('Save Changes'), 'Save Changes');
    await settle(50);
    const write = lastWrite('update');
    assert.ok(write, 'the item was saved');
    assert.deepEqual(write.payload.images, [urlOf(savedSecond), urlOf(added)]);
    assert.equal(write.payload.image_url, urlOf(savedCover));
    assert.deepEqual(write.payload.description_doc.blocks.map((b) => b.url), [urlOf(kept)]);
    assert.deepEqual(removedSince(rm0), [dropped]);
    assert.deepEqual(saved, ['p1']);
    assert.equal(document.body.querySelector('h2'), null, 'the window closed');
    assert.deepEqual(removedSince(rm0), [dropped], 'closing after a save takes nothing more');
    for (const p of [savedCover, savedSecond, added, kept]) assert.ok(storage.files.has(`product-images/${p}`), `${p} kept`);
    passed('business, edit and save: the item\'s photos stay, only the description photo taken out goes');
  }

  // A home seller starts a listing: the AI can't make out the first photo, then a photo, another
  // photo and a description photo. Closed with ✕ without saving: all four go.
  {
    globalThis.tenantState = home;
    const up = storage.uploads.length; const rm0 = storage.removed.length;
    await show(null);
    await pick('Choose photo for AI analysis', 'blurry.jpg');
    await settle(30);
    assert.ok(text(document.body).includes('Analysis failed'), 'the analysis failed');
    await click(document.body.querySelector('.border-red-200 button'), 'the failed analysis\'s ✕');
    await pick('Upload product photo', 'cover.jpg');
    await pick('Add another photo', 'second.jpg');
    await click(document.querySelector('[data-testid="description-keep"]'), 'description keep');
    const made = newUploads(up);
    assert.equal(made.length, 4, made.join(', '));
    assert.match(made[0], /blurry\.webp$/);
    await click(closeX(), 'the window\'s ✕');
    assert.equal(document.body.querySelector('h2'), null, 'the window closed');
    await settle(20);
    assert.deepEqual(removedSince(rm0), sorted(made));
    assert.equal(lastWrite('insert'), undefined, 'nothing was saved');
    passed('home seller, closed with ✕: the failed analysis\'s photo, both photos and the description photo go');
  }

  // A home seller saves a new listing after the AI failed on a photo: the listing keeps its photo,
  // the failed analysis's photo goes; the window closing 1.2 s later takes nothing more.
  {
    globalThis.tenantState = home;
    const up = storage.uploads.length; const rm0 = storage.removed.length;
    await show(null);
    await pick('Choose photo for AI analysis', 'blurry2.jpg');
    await settle(30);
    await click(document.body.querySelector('.border-red-200 button'), 'the failed analysis\'s ✕');
    await pick('Upload product photo', 'cake.jpg');
    const [blurry, cake] = newUploads(up);
    await typeInto(document.body.querySelector('input[placeholder^="e.g., Pandan chiffon cake"]'), 'Pandan chiffon cake');
    await typeInto(document.body.querySelector('input[type="number"]'), '18');
    await click(document.body.querySelector('[data-kind="food"]'), 'Food/drinks');
    await click(button('Add listing'), 'Add listing');
    await settle(50);
    const write = lastWrite('insert');
    assert.ok(write, 'the listing was saved');
    assert.equal(write.payload.image_url, urlOf(cake));
    assert.deepEqual(removedSince(rm0), [blurry]);
    await settle(1400); // the new SKU shows for 1.2 s, then the window closes
    assert.deepEqual(saved.at(-1), 'p-new');
    assert.equal(document.body.querySelector('h2'), null, 'the window closed');
    assert.deepEqual(removedSince(rm0), [blurry]);
    assert.ok(storage.files.has(`product-images/${cake}`));
    passed('home seller, new listing saved: its photo stays, the failed analysis\'s photo goes');
  }

  // Back (the page closes the window) and leaving the page (the window goes with it).
  {
    globalThis.tenantState = home;
    let up = storage.uploads.length; let rm0 = storage.removed.length;
    await show(null);
    await pick('Upload product photo', 'back.jpg');
    const [back] = newUploads(up);
    await act(async () => { globalThis.setFormOpen(false); });
    await settle(20);
    assert.deepEqual(removedSince(rm0), [back]);
    passed('closed by Back: the photo goes');

    up = storage.uploads.length; rm0 = storage.removed.length;
    await act(async () => { globalThis.setFormOpen(true); });
    await settle(30);
    await pick('Upload product photo', 'leave.jpg');
    const [leave] = newUploads(up);
    await act(async () => { root.render(null); });
    await settle(20);
    assert.deepEqual(removedSince(rm0), [leave]);
    passed('left for another page: the photo goes');
  }

  // A photo still uploading when the window closes goes once it's in.
  {
    globalThis.tenantState = home;
    const up = storage.uploads.length; const rm0 = storage.removed.length;
    await show(null);
    let release;
    globalThis.uploadGate = new Promise((resolve) => { release = resolve; });
    await pick('Upload product photo', 'slow.jpg', { wait: false });
    await settle(20);
    await click(closeX(), 'the window\'s ✕');
    assert.deepEqual(newUploads(up), [], 'still uploading');
    globalThis.uploadGate = null;
    release();
    await settle(30);
    const [slow] = newUploads(up);
    assert.match(slow || '', /slow\.webp$/);
    assert.deepEqual(removedSince(rm0), [slow]);
    assert.ok(!storage.files.has(`product-images/${slow}`));
    passed('a photo still uploading when the window closes goes once it\'s in');
  }

  // A save that fails removes nothing (the photo is still on the form); closed, it goes.
  {
    globalThis.tenantState = business;
    const up = storage.uploads.length; const rm0 = storage.removed.length;
    await show(existing);
    await pick('Add another photo', 'again.jpg');
    const [again] = newUploads(up);
    db.failUpdate = true;
    await click(button('Save Changes'), 'Save Changes');
    await settle(50);
    db.failUpdate = false;
    assert.ok(text(document.body).includes('Couldn’t save your changes'), 'the save failed and says so');
    assert.deepEqual(removedSince(rm0), [], 'nothing removed while the item may still be saved');
    await click(closeX(), 'the window\'s ✕');
    await settle(20);
    assert.deepEqual(removedSince(rm0), [again]);
    for (const p of [savedCover, savedSecond]) assert.ok(storage.files.has(`product-images/${p}`), `${p} never touched`);
    passed('a failed save removes nothing; closed afterwards, its new photo goes');
  }

  assert.ok(storage.removed.every((p) => p.startsWith('shop-1/')), 'only this shop\'s pictures');
  assert.ok(![savedCover, savedSecond].some((p) => storage.removed.includes(p)), 'the saved photos were never removed');
  passed('only this shop\'s pictures were ever removed, and never a saved one');
  await act(async () => { root.unmount(); });
  console.log(`\n${passes} passed`);
} finally {
  await rm(local, { force: true });
  await rm(tmp, { recursive: true, force: true });
}
process.exit(0);
