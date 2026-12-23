// "Chat with Buyers", the owner's switch for each role (Alvin, 23 Dec 2026: "a setting for owners so
// that they can switch it on or off for staff to access the chats"):
// - User Management → Roles: off for a role until switched on; saving adds or removes chats.view and
//   nothing else; the Owner role shows it on; "Read and reply to buyers" in place of "View only".
// - A staff login's bottom bar: with it, Chat (and Orders on the screen's edge); without it, Orders in
//   Chat's place with its count, nothing on the edge; Inventory for a role without Orders either.
// The server's side: verification/chat-access.test.mjs. The menu, the header and the Chats page:
// verification/shop-menu.dom.mjs and one-chat.dom.mjs.
// Run: node verification/staff-chat-switch.dom.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, copyFile, writeFile, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';
const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/UserManagement', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLTextAreaElement', 'HTMLFormElement', 'DocumentFragment', 'Node', 'NodeFilter', 'Event',
  'MouseEvent', 'KeyboardEvent', 'FocusEvent', 'MutationObserver', 'sessionStorage', 'localStorage', 'navigator', 'getComputedStyle', 'CustomEvent', 'history', 'location']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = win.requestAnimationFrame.bind(win);
globalThis.cancelAnimationFrame = win.cancelAnimationFrame.bind(win);
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
win.ResizeObserver = globalThis.ResizeObserver;
win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
win.HTMLElement.prototype.scrollIntoView = () => {};
win.HTMLElement.prototype.hasPointerCapture = () => false;
console.warn = () => {};
console.error = () => {};

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
const { MemoryRouter } = await import('react-router-dom');
const act = React.act;
const h = React.createElement;

// ── The shop's roles, and what is saved ─────────────────────────────────────────────────────
const OWNER_LISTS = ['orders.view', 'orders.create', 'products.view', 'staff.view', 'roles.view', 'roles.edit']; // made before chats had a switch
const roles = [
  { id: 'r-owner', name: 'Owner', slug: 'owner', is_system: true, permissions: OWNER_LISTS },
  { id: 'r-cashier', name: 'Cashier', slug: 'cashier', is_system: false, permissions: ['products.view', 'orders.view', 'orders.create'] },
];
const saved = [];
globalThis.pendingOrders = 3;
globalThis.supabaseFixture = {
  from(table) {
    let change = null; let count = false;
    const q = {
      select(_c, o) { if (o?.count) count = true; return q; }, eq(column, value) { if (change && column === 'id') saved.push([table, value, change]); return q; }, order() { return q; }, limit() { return q; }, in() { return q; },
      update(values) { change = values; return q; }, insert(values) { saved.push([table, 'new', values]); return q; },
      then(ok) {
        if (change) { const role = roles.find((r) => r.id === saved.at(-1)?.[1]); if (role) Object.assign(role, change); }
        return Promise.resolve(count ? { data: null, count: globalThis.pendingOrders, error: null } : { data: change ? null : table === 'roles' ? structuredClone(roles) : [], error: null }).then(ok);
      },
    };
    return q;
  },
  channel() { const c = { on() { return c; }, subscribe() { return c; } }; return c; },
  removeChannel() {},
  auth: { getSession: async () => ({ data: { session: null } }) },
};

const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-staff-chat-'));
const entry = path.join(tmp, 'entry.jsx');
await writeFile(entry, [
  "export { default as UserManagement } from '@/pages/UserManagement';",
  "export { default as MerchantTabBar } from '@/components/navigation/MerchantTabBar';",
].join('\n'));
const stubs = {
  sonner: 'const n = () => {}; export const toast = Object.assign(n, { success: n, error: n, info: n, message: n });',
  supabase: 'export const getSupabase = async () => globalThis.supabaseFixture; export const SUPABASE_URL = "https://x.invalid";',
  tenant: `export { PERMISSION_GROUP_META, ROLE_TEMPLATES, INDUSTRY_ROLES } from '@/components/tenant/TenantContext.jsx';
    export const useTenant = () => globalThis.tenantFixture; export default {};`,
  chat: 'export const useChatUnread = (on) => (on ? { buying: 0, selling: 1, by_tenant: { "t-1": 1 } } : { buying: 0, selling: 0 });',
  subscription: "export const useSubscription = () => ({ tier: 'pro', isPro: true, roleCap: 99, staffCap: 99 });",
  db: 'const none = { filter: async () => [], create: async () => ({}), delete: async () => ({}) }; export default { entities: { Role: none, TenantUser: none } };',
  nothing: 'export default function Nothing() { return null; }',
};
await build({
  entryPoints: [entry], outfile: path.join(tmp, 'bundle.mjs'), bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic',
  alias: { '@': path.join(process.cwd(), 'src') }, logLevel: 'silent', loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl' }, define: { 'import.meta.env': '{}' },
  plugins: [{ name: 'staff-chat-fixtures', setup(b) {
    for (const [filter, key] of [[/^sonner$/, 'sonner'], [/(^|\/)supabaseClient$/, 'supabase'], [/tenant\/TenantContext$/, 'tenant'], [/lib\/chat$/, 'chat'],
      [/hooks\/useSubscription$/, 'subscription'], [/lib\/db$/, 'db'], [/staff\/(CreateStaffDialog|EditStaffDialog|StaffImportDialog|StaffTable|StaffCards)$/, 'nothing']]) {
      b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
    }
    b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'jsx', contents: stubs[args.path], resolveDir: process.cwd() }));
  } }],
});
const local = path.join(process.cwd(), '.staff-chat-bundle.mjs');
await copyFile(path.join(tmp, 'bundle.mjs'), local);

let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const wait = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const click = async (el) => { assert.ok(el, 'it is there'); await act(async () => { el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); }); await wait(30); };
const button = (label, root = document) => [...root.querySelectorAll('button')].find((b) => text(b) === label);

try {
  const app = await import(pathToFileURL(local).href);
  const mount = async (element) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => { root.render(h(QueryClientProvider, { client }, h(MemoryRouter, null, element))); });
    await wait(40);
    return { host, close: async () => { await act(async () => root.unmount()); host.remove(); } };
  };

  // ── 1. The owner's switch ───────────────────────────────────────────────────────────────
  globalThis.tenantFixture = { tenantId: 't-1', tenant: { id: 't-1', name: 'Kopi Corner', seller_type: 'merchant', industry: 'fnb' }, isOwner: true, hasPermission: () => true, user: {} };
  let page = await mount(h(app.UserManagement));
  await click(button('Roles'));
  await wait(40);
  const card = (name) => [...page.host.querySelectorAll('h3')].find((x) => text(x) === name)?.closest('.p-5');
  const edit = (name) => click(card(name).querySelector('svg.lucide-pencil').closest('button'));
  const dialog = () => document.querySelector('[role="dialog"]');
  const row = () => [...dialog().querySelectorAll('.rounded-2xl')].find((r) => /Chat with Buyers/.test(text(r)));
  const lever = () => row().querySelector('[role="switch"]');

  await edit('Cashier');
  assert.equal(lever().getAttribute('aria-checked'), 'false', 'off for a role that sees orders, until switched on');
  assert.equal(text(row()), 'Chat with Buyers');
  const labels = [...dialog().querySelectorAll('.rounded-2xl span.truncate')].map(text);
  assert.equal(labels.indexOf('Chat with Buyers'), labels.indexOf('Manage Orders') + 1, 'right after Orders');
  await click(lever());
  assert.equal(lever().getAttribute('aria-checked'), 'true');
  assert.equal(text(row()), 'Chat with BuyersRead and reply to buyers', 'says what it gives, not "View only"');
  await click(button('Update Role', dialog()));
  await wait(40);
  assert.deepEqual(saved.at(-1).slice(0, 2), ['roles', 'r-cashier']);
  assert.deepEqual([...saved.at(-1)[2].permissions].sort(), ['chats.view', 'orders.create', 'orders.view', 'products.view'], 'only chats added');
  passed('a role starts without Chat with Buyers; switching it on saves that and nothing else');

  await click(card('Cashier'));
  const summary = () => [...page.host.querySelectorAll('.rounded-xl.border')].filter((x) => /Chat with Buyers/.test(text(x))).map(text);
  assert.ok(summary().includes('Chat with BuyersRead and reply to buyers'), "in the role's summary too");
  await edit('Cashier');
  assert.equal(lever().getAttribute('aria-checked'), 'true');
  await click(lever());
  await click(button('Update Role', dialog()));
  await wait(40);
  assert.deepEqual([...saved.at(-1)[2].permissions].sort(), ['orders.create', 'orders.view', 'products.view'], 'off again: gone, the rest stays');
  passed('and off again takes it away');

  await edit('Owner');
  assert.equal(lever().getAttribute('aria-checked'), 'true', 'the owner always has the chats, so the Owner role shows them on');
  await click(button('Cancel', dialog()));
  await page.close();
  passed('the Owner role shows it on');

  // ── 2. A staff login's bottom bar ───────────────────────────────────────────────────────
  const bar = async (permissions, staff = true) => {
    globalThis.tenantFixture = { ...globalThis.tenantFixture, isOwner: !staff, hasPermission: (p) => permissions === '*' || permissions.includes(p) };
    const { host, close } = await mount(h(app.MerchantTabBar, { staff, active: 'Orders', onTab() {} }));
    await wait(30);
    const nav = host.querySelector('nav');
    const tabs = [...nav.querySelectorAll('a')].map((a) => [text(a).replace(/^\d+/, ''), a.getAttribute('href'), /^\d+/.exec(text(a))?.[0] || '']);
    const lit = [...nav.querySelectorAll('a[aria-current="page"]')].map((a) => text(a).replace(/^\d+/, ''));
    const edge = [...document.querySelectorAll('*')].filter((x) => !nav.contains(x) && /^\d*\s*Orders$/.test(text(x)) && !x.children.length).length;
    await close();
    return { tabs, lit, edge };
  };
  let seen = await bar(['orders.view', 'products.view', 'chats.view']);
  assert.deepEqual(seen.tabs.map(([name]) => name), ['Home', 'Products', 'Counter', 'Chat', 'Me']);
  assert.deepEqual(seen.tabs[3], ['Chat', '/Chats', '1'], "the shop's chats, with their count");
  assert.ok(seen.edge > 0, "Orders on the screen's edge");
  passed('staff with Chat with Buyers: Chat in the bottom bar, Orders on the edge, as before');

  seen = await bar(['orders.view', 'products.view']);
  assert.deepEqual(seen.tabs.map(([name]) => name), ['Home', 'Products', 'Counter', 'Orders', 'Me'], 'no Chat');
  assert.deepEqual(seen.tabs[3], ['Orders', '/Orders', '3'], 'new orders counted');
  assert.deepEqual(seen.lit, ['Orders'], 'lit up on the Orders page');
  assert.equal(seen.edge, 0, 'and not on the edge as well');
  passed("staff without it: Orders takes Chat's place, with the count of new orders, and leaves the edge");

  seen = await bar(['products.view', 'inventory.view']);
  assert.deepEqual(seen.tabs[3], ['Inventory', '/Inventory', '']);
  seen = await bar('*', false);
  assert.deepEqual(seen.tabs[3], ['Chat', '/explore/chats', '1'], "an owner's one Chat is unchanged");
  passed('a role without Orders either gets Inventory there; an owner keeps the one Chat');

  console.log(passes + ' staff chat switch checks passed');
} finally {
  await rm(local, { force: true });
  await rm(tmp, { recursive: true, force: true });
  dom.window.close();
}
process.exit(0);
