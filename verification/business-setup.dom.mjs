// A home shop that moved to a business plan finishes a business's setup (Alvin, 29 Nov 2026:
// "users who have already went through the free home seller and whatever config they have setup
// before, should show up on the merchants onboarding follow by what's not being set yet").
// Covers: which shops need it, the onboarding's steps filled in from the shop (its name, logo and
// country; Menu Setup ticked and passed when it has items), the business type it must pick, the
// optional address, the tax it has (never 9% it didn't choose), what Finish saves (the shop with
// its other settings kept, opening hours, no colours it didn't change, the Kitchen Staff role in
// place of the unused Inventory Staff, and last the note that it's done), tables with the shop's
// link, the staff role in each case, the Dashboard card, the one-time opening, and only owners.
// Run: node verification/business-setup.dom.mjs   (jsdom installed in /tmp/sellio-verification)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, rm, copyFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire('/tmp/sellio-verification/package.json');
const { JSDOM, VirtualConsole } = require('jsdom');
const virtualConsole = new VirtualConsole();
const navigations = [];
virtualConsole.on('jsdomError', (error) => {
  if (/Not implemented: navigation/.test(error?.message)) { navigations.push(error.message); return; }
  if (!/Not implemented: (HTMLCanvasElement|window\.scrollTo)/.test(error?.message)) console.error(error);
});
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/BusinessSetup', pretendToBeVisual: true, virtualConsole });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLTextAreaElement', 'HTMLSelectElement', 'DocumentFragment',
  'Node', 'Event', 'CustomEvent', 'KeyboardEvent', 'FocusEvent', 'MouseEvent', 'MutationObserver', 'SVGElement', 'sessionStorage', 'localStorage', 'navigator', 'getComputedStyle']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = win.requestAnimationFrame.bind(win);
globalThis.cancelAnimationFrame = win.cancelAnimationFrame.bind(win);
win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
win.ResizeObserver = globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
win.scrollTo = () => {};
win.HTMLElement.prototype.scrollIntoView = () => {};
console.warn = () => {};

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { MemoryRouter, Routes, Route } = await import('react-router-dom');
const act = React.act;
const h = React.createElement;
globalThis.__h = h;

// ── A small Supabase: every call written down, answers by table ──────────────────────────
const DEFAULT_INVENTORY = ['products.view', 'inventory.view', 'inventory.adjust', 'categories.view'];
function fixture({ roles, roleUsers = 0, slug = 'bake-house', items = 22, tables = 0, theme, hours = [], place = null } = {}) {
  const calls = [];
  const answer = (q) => {
    if (q.op === 'select') {
      if (q.table === 'theme_configs') return { data: theme ?? { color_set_name: 'Default', primary_color: '#3b82f6', accent_color: '#9333ea' } };
      if (q.table === 'business_hours') return { data: hours };
      if (q.table === 'products') return { count: items };
      if (q.table === 'tables') return { count: tables };
      if (q.table === 'tenants') return { data: { slug } };
      if (q.table === 'roles') return { data: roles ?? [] };
      if (q.table === 'tenant_users') return { count: roleUsers };
    }
    return { data: null };
  };
  const builder = (table) => {
    const q = { table, op: null, payload: null, options: null, filters: [] };
    const done = () => { calls.push(q); return Promise.resolve({ error: null, count: null, ...answer(q) }); };
    const b = {
      select(cols, opts) { if (!q.op) { q.op = 'select'; q.options = opts || null; } return b; },
      update(payload) { q.op = 'update'; q.payload = payload; return b; },
      insert(payload) { q.op = 'insert'; q.payload = payload; return b; },
      upsert(payload, opts) { q.op = 'upsert'; q.payload = payload; q.options = opts || null; return b; },
      delete() { q.op = 'delete'; return b; },
      eq(col, value) { q.filters.push([col, value]); return b; },
      maybeSingle: () => done(),
      then: (resolve, reject) => done().then(resolve, reject),
    };
    return b;
  };
  // (its place on Sellio's map: not theirs to set, unless a check says so)
  const rpc = async (name, args) => { calls.push({ op: 'rpc', table: name, payload: args, filters: [] }); return { data: name === 'my_shop_place' ? place : null, error: null }; };
  return { calls, client: { from: builder, rpc } };
}

const UPGRADED = {
  id: 't-up', name: 'Bake House', slug: 'bake-house', seller_type: 'merchant', upgraded_from_home_at: '2026-11-15T03:10:17Z',
  industry: null, country: 'Singapore', currency: 'SGD', logo_url: 'https://cdn.example/logo.png', address: null,
  settings: { branch_name: null, tax_rate: 0, tax_inclusive: false, kept: 'as it was' },
};
const SHOP_ROLES = [
  { id: 'r-owner', name: 'Owner', slug: 'owner', permissions: ['orders.view'] },
  { id: 'r-mgr', name: 'Manager', slug: 'manager', permissions: [] },
  { id: 'r-staff', name: 'Staff', slug: 'staff', permissions: [] },
  { id: 'r-cash', name: 'Cashier', slug: 'cashier', permissions: [] },
  { id: 'r-inv', name: 'Inventory Staff', slug: 'inventory-staff', permissions: DEFAULT_INVENTORY },
];
globalThis.supabaseFixture = fixture({ roles: SHOP_ROLES });
globalThis.tenantFixture = { tenant: UPGRADED, tenantId: UPGRADED.id, isOwner: true, isLoading: false, subscription: { tier: 'growth', max_roles: 5 }, hasPermission: () => true };
globalThis.backSteps = [];
globalThis.toasts = [];

// ── The app's files, with stand-ins for what needs a browser or a server ────────────────
const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-business-setup-'));
const entry = path.join(tmp, 'entry.jsx');
await writeFile(entry, [
  "export { default as BusinessSetup } from '@/pages/BusinessSetup';",
  "export { default as BusinessSetupCard } from '@/components/shop/BusinessSetupCard';",
  "export * as setup from '@/lib/businessSetup';",
].join('\n'));
const stubs = {
  sonner: 'const note = (kind) => (m) => { globalThis.toasts.push([kind, String(m)]); }; export const toast = Object.assign(note("toast"), { success: note("success"), error: note("error"), info: note("info"), dismiss() {} }); export const Toaster = () => null;',
  supabase: 'export const getSupabase = async () => globalThis.supabaseFixture.client;',
  back: 'export const useBackToClose = () => {}; export const handOverBackStep = () => false; export const removeBackStep = async () => { globalThis.backSteps.push("removed"); };',
  tenant: "import { createContext } from 'react'; export const useTenant = () => globalThis.tenantFixture; export default createContext(null);",
  user: 'export const useAppUser = () => ({ appUser: { id: "u1", email: "owner@example.com" }, updateAppUser() {} }); export const cookieUtils = { get: () => null, set() {}, clear() {} };',
  select: [
    'const h = (...a) => globalThis.__h(...a);',
    'export const Select = ({ value, onValueChange, disabled, children }) => h("select", { value: value ?? "", disabled: !!disabled, "data-select": "1", onChange: (e) => onValueChange(e.target.value) }, h("option", { value: "" }, ""), children);',
    'export const SelectTrigger = () => null; export const SelectValue = () => null;',
    'export const SelectContent = ({ children }) => children;',
    'export const SelectItem = ({ value, disabled }) => h("option", { value, disabled: !!disabled }, value);',
  ].join('\n'),
  motion: [
    'const h = (...a) => globalThis.__h(...a);',
    'const strip = ({ initial, animate, exit, transition, whileHover, whileTap, layout, ...rest }) => rest;',
    'export const motion = new Proxy({}, { get: (_, tag) => (props) => h(tag, strip(props)) });',
    'export const AnimatePresence = ({ children }) => children;',
  ].join('\n'),
  confetti: 'export default function confetti() {}',
  install: 'export const offerInstall = () => {}; export const OFFER_INSTALL_EVENT = "x"; export const installPromptSeen = () => true;',
  map: 'export default function NoMap() { return null; }',
  loader: 'const h = (...a) => globalThis.__h(...a); export default function AppLoader() { return h("div", { "data-testid": "loader" }, "Loading"); }',
};
const mock = { name: 'business-setup-fixtures', setup(b) {
  const route = (filter, key) => b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
  route(/^sonner$/, 'sonner');
  route(/lib\/supabaseClient$/, 'supabase');
  route(/lib\/useBackToClose$/, 'back');
  route(/tenant\/TenantContext$/, 'tenant');
  route(/lib\/AppUserContext$/, 'user');
  route(/components\/ui\/select$/, 'select');
  route(/^framer-motion$/, 'motion');
  route(/^canvas-confetti$/, 'confetti');
  route(/lib\/pwaInstall$/, 'install');
  route(/ui-custom\/AppLoader$/, 'loader');
  route(/components\/home\/(ShopPlacePicker|PlaceGlimpse)$/, 'map'); // (verification/signup-place.browser.mjs has the map)
  b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'js', resolveDir: process.cwd(), contents: stubs[args.path] }));
} };
const outfile = path.join(tmp, 'bundle.mjs');
await build({ entryPoints: [entry], outfile, bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic',
  alias: { '@': path.join(process.cwd(), 'src') }, plugins: [mock], logLevel: 'silent', loader: { '.js': 'jsx' } });
const local = path.join(process.cwd(), '.business-setup.mjs');
await copyFile(outfile, local);
const app = await import(pathToFileURL(local));
const { setup } = app;

let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const settle = (ms = 60) => act(async () => { await sleep(ms); });
const text = (node) => (node?.textContent || '').replace(/\s+/g, ' ').trim();
const click = async (el) => { assert.ok(el, 'something to tap'); await act(async () => { el.click(); }); await settle(); };
const button = (host, re) => [...host.querySelectorAll('button')].find((b) => re.test(text(b)));
const setValue = async (el, value) => {
  const proto = el instanceof win.HTMLSelectElement ? win.HTMLSelectElement.prototype : el instanceof win.HTMLTextAreaElement ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new win.Event(el instanceof win.HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
  await settle(20);
};
async function mount(element, at = '/BusinessSetup') {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(h(MemoryRouter, { initialEntries: [at] }, h(Routes, null,
      h(Route, { path: '/BusinessSetup', element }),
      h(Route, { path: '/Dashboard', element: h('div', { 'data-testid': 'dashboard' }, 'Dashboard') }))));
  });
  await settle(150);
  return { host, unmount: async () => { await act(async () => root.unmount()); host.remove(); } };
}

try {
  // 1. Which shops it's for.
  assert.equal(setup.needsBusinessSetup(UPGRADED), true, 'a business shop that came from a home shop');
  assert.equal(setup.needsBusinessSetup({ ...UPGRADED, settings: { ...UPGRADED.settings, business_setup_done_at: '2026-11-29T10:00:00Z' } }), false, 'not once it is done');
  assert.equal(setup.needsBusinessSetup({ ...UPGRADED, upgraded_from_home_at: null }), false, 'not a business that went through the business sign-up');
  assert.equal(setup.needsBusinessSetup({ ...UPGRADED, seller_type: 'individual' }), false, 'not a home shop (its plan ended)');
  assert.equal(setup.claimBusinessSetupOpen('t-up'), true, 'opens by itself the first time');
  assert.equal(setup.claimBusinessSetupOpen('t-up'), false, 'and not again on this phone or computer');
  passed('For a business shop that came from a home shop, until it is done; it opens by itself once per phone or computer');

  // 2. The onboarding's steps, filled in from the shop.
  let page = await mount(h(app.BusinessSetup));
  let host = page.host;
  const progress = text(host.querySelector('[data-testid="business-setup"] > div'));
  assert.ok(/Business\s*Theme/.test(progress) && /Branch\s*Setup/.test(progress) && /Menu\s*Setup/.test(progress) && /Review\s*&\s*Launch/.test(progress), `the onboarding's steps: ${progress}`);
  assert.ok(!/Tables/.test(progress), 'no Tables & QR before it is a food and drinks shop');
  assert.equal(host.querySelector('input[name="businessName"]').value, 'Bake House', 'its name');
  assert.equal(host.querySelector('img[alt="Logo preview"]')?.getAttribute('src'), 'https://cdn.example/logo.png', 'its logo');
  const [industry, country] = host.querySelectorAll('select[data-select]');
  assert.equal(industry.value, '', 'no business type yet');
  assert.equal(country.value, 'Singapore', 'its country');
  assert.equal(country.disabled, true, 'which stays as it is (its currency and prices come with it)');
  passed('Business Theme opens with the shop’s name, logo and country (kept as it is); Menu Setup is in the steps');

  await click(button(host, /^Continue/));
  assert.ok(text(host).includes('Please select a business type'), 'a business type is needed');
  await setValue(industry, 'f&b');
  await click(button(host, /^Continue/));
  assert.ok(text(host).includes('Set up your first branch'), 'on to Branch Setup');
  const progress2 = text(host.querySelector('[data-testid="business-setup"] > div'));
  assert.ok(/Tables\s*&\s*QR/.test(progress2), `a food and drinks shop gets Tables & QR: ${progress2}`);
  passed('The business type must be picked; food and drinks adds Tables & QR, as a new business gets');

  // 3. Branch Setup: the branch is needed, the address isn't, and the tax is what the shop has.
  assert.equal(host.querySelector('[data-testid="setup-tax-rate"]').value, '0', 'its tax: none, not 9% it didn’t choose');
  assert.ok(text(host).includes('Address (optional)') && text(host).includes('Leave it empty if you sell from home.'));
  await click(button(host, /^Next/));
  assert.ok(text(host).includes('Branch name is required'));
  await setValue(host.querySelector('input[name="branchName"]'), 'Tampines');
  await click(button(host, /^Next/));
  assert.ok(text(host).includes('Tables & QR Codes'), 'Menu Setup is passed (it has items); Tables & QR is next');
  passed('Branch Setup: the branch is needed, the address can stay empty (a home-run business), the tax is the shop’s own');

  // 4. Tables later; the review counts its items; Finish saves it all.
  await click(button(host, /^Skip — I'll set this up later/));
  const review = text(host);
  assert.ok(review.includes('Setup Checklist') && review.includes('Menu/Services'), 'the review');
  assert.ok(button(host, /^Finish$/), 'Finish, not Go Live: the shop is live already');
  const fx = globalThis.supabaseFixture;
  fx.calls.length = 0;
  await click(button(host, /^Finish$/));
  await settle(1700);
  const writes = fx.calls.filter((c) => c.op !== 'select');
  const [shopUpdate] = writes;
  assert.equal(shopUpdate.table, 'tenants');
  assert.deepEqual(shopUpdate.payload, {
    name: 'Bake House', industry: 'f&b', logo_url: 'https://cdn.example/logo.png', address: null,
    settings: { branch_name: 'Tampines', tax_rate: 0, tax_inclusive: false, kept: 'as it was' },
  }, 'the shop: its business type and branch, its other settings kept');
  assert.ok(!writes.some((c) => c.table === 'theme_configs'), 'its colours are left as they were');
  const hoursInsert = writes.find((c) => c.table === 'business_hours' && c.op === 'insert');
  assert.ok(writes.some((c) => c.table === 'business_hours' && c.op === 'delete'), 'opening hours replaced as Settings does');
  assert.deepEqual(hoursInsert.payload.map((r) => [r.day_of_week, r.open_time, r.close_time, r.is_closed]), [
    ['monday', '09:00', '22:00', false], ['tuesday', '09:00', '22:00', false], ['wednesday', '09:00', '22:00', false],
    ['thursday', '09:00', '22:00', false], ['friday', '09:00', '22:00', false], ['saturday', null, null, true], ['sunday', null, null, true]]);
  assert.ok(!writes.some((c) => c.table === 'tables'), 'no tables (set up later)');
  const roleUpdate = writes.find((c) => c.table === 'roles');
  assert.equal(roleUpdate.op, 'update');
  assert.deepEqual(roleUpdate.filters, [['id', 'r-inv'], ['tenant_id', 't-up']]);
  assert.deepEqual(roleUpdate.payload, { name: 'Kitchen Staff', slug: 'kitchen-staff', description: 'View and update order preparation status',
    permissions: ['products.view', 'orders.view', 'orders.edit', 'inventory.view', 'orders.print_chit'] }, 'the unused Inventory Staff becomes Kitchen Staff');
  const last = writes[writes.length - 1];
  assert.equal(last.table, 'tenants');
  assert.ok(last.payload.settings.business_setup_done_at && last.payload.settings.branch_name === 'Tampines' && last.payload.settings.kept === 'as it was', 'last, the note that it is done');
  assert.deepEqual(globalThis.backSteps, ['removed'], 'then a fresh Dashboard that Back doesn’t leave for the setup');
  assert.ok(navigations.length >= 1, 'the Dashboard opens');
  await page.unmount();
  passed('Finish saves the shop (its other settings kept), opening hours, no colours it didn’t change, Kitchen Staff in place of the unused Inventory Staff, then the note that it is done');

  // 5. Tables: each with its own id (none added twice) and the shop's link as it is now.
  const tablesFx = fixture({ roles: [], slug: 'bake-house-2' });
  globalThis.supabaseFixture = tablesFx;
  const form = setup.setupFormFrom({ tenant: UPGRADED, existingItems: 3 });
  await setup.finishBusinessSetup({ tenant: UPGRADED, tier: 'starter', formData: { ...form, businessType: 'f&b', branchName: 'Main',
    tables: [{ id: 'tb-1', name: 'Table 1', capacity: 4, zone: 'Indoor' }, { id: 'tb-2', name: 'Table 2', capacity: 2, zone: 'Indoor' }] } });
  const upsert = tablesFx.calls.find((c) => c.table === 'tables');
  assert.deepEqual(upsert.options, { onConflict: 'id', ignoreDuplicates: true });
  assert.deepEqual(upsert.payload.map((r) => [r.id, r.name, r.capacity, r.zone, r.qr_code_url]), [
    ['tb-1', 'Table 1', 4, 'Indoor', 'https://sellio.sg/order/bake-house-2/tb-1'],
    ['tb-2', 'Table 2', 2, 'Indoor', 'https://sellio.sg/order/bake-house-2/tb-2']]);
  assert.ok(!tablesFx.calls.some((c) => c.table === 'roles'), 'Starter has no such roles');
  passed('Tables are saved with their own ids (a retry adds none twice) and the shop’s link as it is after a new name');

  // 6. The staff role in each case.
  const role = async (opts, roles, roleUsers = 0) => {
    const f = fixture({ roles, roleUsers });
    const result = await setup.matchStaffRole(f.client, 't-up', opts);
    return { result, writes: f.calls.filter((c) => c.op !== 'select') };
  };
  const kitchen = { id: 'r-k', name: 'Kitchen Staff', slug: 'kitchen_staff', permissions: [] };
  let r = await role({ food: true, tier: 'pro' }, [...SHOP_ROLES, kitchen]);
  assert.equal(r.result, 'kept'); assert.equal(r.writes.length, 0, 'a Kitchen Staff role it has (any spelling) stays');
  r = await role({ food: true, tier: 'growth', maxRoles: 5 }, SHOP_ROLES, 1);
  assert.equal(r.result, 'full', 'Inventory Staff someone has stays; Growth’s 5 roles are full'); assert.equal(r.writes.length, 0);
  r = await role({ food: true, tier: 'pro', maxRoles: null }, SHOP_ROLES, 1);
  assert.equal(r.result, 'added'); assert.equal(r.writes[0].op, 'insert'); assert.equal(r.writes[0].payload.slug, 'kitchen-staff');
  const edited = SHOP_ROLES.map((x) => (x.id === 'r-inv' ? { ...x, permissions: [...DEFAULT_INVENTORY, 'orders.view'] } : x));
  r = await role({ food: true, tier: 'pro' }, edited);
  assert.equal(r.result, 'added', 'an Inventory Staff role the owner changed is left as it is');
  r = await role({ food: true, tier: 'starter' }, SHOP_ROLES);
  assert.equal(r.result, 'none');
  passed('The staff role: kept when there, switched only when unused and unchanged, added when the plan has room, none on Starter');

  // 7. The Dashboard card, the colours it reads, and only the owner.
  globalThis.supabaseFixture = fixture({ roles: SHOP_ROLES });
  page = await mount(h(app.BusinessSetupCard));
  assert.ok(text(page.host).includes('Finish setting up your business') && page.host.querySelector('[data-testid="business-setup-continue"]'), 'the Dashboard card');
  await page.unmount();
  globalThis.tenantFixture = { ...globalThis.tenantFixture, tenant: { ...UPGRADED, settings: { business_setup_done_at: '2026-11-29T10:00:00Z' } } };
  page = await mount(h(app.BusinessSetupCard));
  assert.equal(text(page.host), '', 'no card once it is done');
  await page.unmount();
  globalThis.tenantFixture = { ...globalThis.tenantFixture, tenant: UPGRADED, isOwner: false };
  page = await mount(h(app.BusinessSetupCard));
  assert.equal(text(page.host), '', 'no card for the staff');
  await page.unmount();
  page = await mount(h(app.BusinessSetup));
  assert.ok(page.host.querySelector('[data-testid="dashboard"]'), 'staff opening the setup go to the Dashboard');
  await page.unmount();
  const coloured = setup.setupFormFrom({ tenant: UPGRADED, theme: { color_set_name: 'Custom', primary_color: '#111111', accent_color: '#eeeeee' },
    hours: [{ day_of_week: 'saturday', open_time: '10:00:00', close_time: '16:00:00', is_closed: false }] });
  assert.deepEqual([coloured.theme, coloured.customPrimary, coloured.customSecondary], ['Custom', '#111111', '#eeeeee'], 'its own colours show');
  assert.deepEqual(coloured.operatingHours.Saturday, { start: '10:00', end: '16:00', enabled: true }, 'and its opening hours');
  assert.equal(coloured.operatingHours.Monday.enabled, false, 'a day it has no hours for shows closed');
  passed('The Dashboard card until it is done (owners only); the setup shows the shop’s own colours and hours; staff are sent to the Dashboard');

  console.log(`\n${passes} business setup checks passed`);
} finally {
  await rm(tmp, { recursive: true, force: true });
  await rm(local, { force: true });
}
