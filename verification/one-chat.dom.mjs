// One Chat for a shop's owner (Alvin, 20 Dec 2026: "merge the chat from side menu and the chat from
// the bottom navigation as one single source of truth"):
// - /Chats (old links, alerts) sends an owner to Explore's Chat, an open chat and Archived chats
//   included; a staff login keeps the shop's Chats page.
// - On a computer-wide screen the list and the open chat sit side by side (?c=<chat>), a chat's own
//   address too; on a phone a chat opens full screen; writing a first message keeps its own page.
// - Selling chats name the outlet when the business has more than one, or another shop of theirs.
// - The header's chat icon (computers) is the same: an owner's one Chat and its whole count.
// - A chat link opened signed out comes back to that chat after logging in; a half-written message
//   is still there when a tablet is turned (the chat moves between the two layouts).
// The menu's part: verification/shop-menu.dom.mjs. The shop's page: verification/chat-archive.dom.mjs.
// Run: node verification/one-chat.dom.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, copyFile, writeFile, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';
const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/explore/chats', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLImageElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLTextAreaElement', 'DocumentFragment', 'Node', 'Event',
  'MouseEvent', 'KeyboardEvent', 'MutationObserver', 'sessionStorage', 'localStorage', 'navigator', 'getComputedStyle', 'CustomEvent']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = win.requestAnimationFrame.bind(win);
globalThis.cancelAnimationFrame = win.cancelAnimationFrame.bind(win);
let computer = false;
const turned = new Set(); // told when the screen's width changes (a tablet turned)
win.matchMedia = (q) => ({
  get matches() { return /min-width: 1024px|pointer: fine/.test(q) ? computer : false; },
  addEventListener(_, fn) { turned.add(fn); }, removeEventListener(_, fn) { turned.delete(fn); }, addListener() {}, removeListener() {},
});
win.HTMLElement.prototype.scrollIntoView = () => {};

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
const { MemoryRouter, Routes, Route, useLocation } = await import('react-router-dom');
const act = React.act;
const h = React.createElement;
console.warn = () => {};

const minutesAgo = (n) => new Date(Date.now() - n * 60000).toISOString();
const CHATS = [
  { id: 'c-buy', box: 'buying', tenant_id: 't-bake', shop_name: 'Bake Habit', product_name: 'Glass cake stand', last_message_at: minutesAgo(5), last_message_preview: 'Yes, it’s still available!', unread: 1 },
  { id: 'c-tamp', box: 'selling', tenant_id: 't-tampines', shop_name: 'Kopi Corner', buyer_name: 'Jason Lim', product_name: 'Kaya toast set', last_message_at: minutesAgo(9), last_message_preview: 'Do you deliver?', unread: 1 },
  { id: 'c-main', box: 'selling', tenant_id: 't-main', shop_name: 'Kopi Corner', buyer_name: 'Aisha', product_name: 'Nasi lemak', last_message_at: minutesAgo(60), last_message_preview: 'Thank you!', unread: 0 },
  { id: 'c-other', box: 'selling', tenant_id: 't-other', shop_name: 'Mei’s Bakes', buyer_name: 'Wei', product_name: 'Brownies', last_message_at: minutesAgo(90), last_message_preview: 'Ok!', unread: 0 },
];
const deleted = new Set();
let outlets = [
  { id: 't-main', name: 'Kopi Corner', outletName: null, main: true },
  { id: 't-tampines', name: 'Kopi Corner', outletName: 'Tampines', main: false },
];
const calls = [];
const rpc = async (name, args = {}) => {
  calls.push([name, args]);
  const data = {
    chat_list: () => CHATS.filter((c) => c.box === args.p_box && !args.p_archived && !deleted.has(c.id) && (!args.p_tenant_id || c.tenant_id === args.p_tenant_id)),
    chat_unread: () => ({ buying: 1, selling: 1, by_tenant: { 't-main': 0 }, archived: { buying: { chats: 0, unread: 0 }, selling: { chats: 0, unread: 0 }, by_tenant: {} } }),
    chat_delete: () => { deleted.add(args.p_conversation_id); return { id: args.p_conversation_id, deleted: true }; },
    chat_thread: () => {
      const c = CHATS.find((x) => x.id === args.p_conversation_id);
      return { conversation: { ...c, my_role: c.box === 'buying' ? 'buyer' : 'seller', shop_slug: 's', price: 4.8, currency: 'SGD', listing_available: true }, messages: [{ id: 1, body: `Hello from ${c.id}`, from_me: false, created_at: minutesAgo(9) }], has_more: false };
    },
    my_outlets: () => ({ main: 't-main', mainName: 'Kopi Corner', count: outlets.length, max: 10, isOwner: true, gate: true, outlets }),
  }[name];
  return { data: data ? data() : null, error: null };
};
globalThis.supabaseFixture = {
  rpc,
  channel() { const ch = { on() { return ch; }, subscribe() { return ch; }, unsubscribe() {} }; return ch; },
  removeChannel() {},
  auth: { getSession: async () => ({ data: { session: { user: { id: 'u-1', email: 'owner@example.com' } } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
};
const OWNER = { tenant: { id: 't-main', name: 'Kopi Corner', seller_type: 'merchant', industry: 'fnb' }, tenantId: 't-main', isOwner: true, tenantUser: { is_owner: true }, hasPermission: () => true };
const STAFF = { ...OWNER, isOwner: false, tenantUser: { is_owner: false } };
const owner = () => { globalThis.tenantFixture = OWNER; globalThis.accountFixture = { id: 'u-1', email: 'owner@example.com', role: 'admin', tenant_id: 't-main' }; };
const staff = () => { globalThis.tenantFixture = STAFF; globalThis.accountFixture = { id: 'u-2', email: 'ali@example.com', role: 'staff', tenant_id: 't-main' }; };
globalThis.__h = h;

const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-one-chat-'));
const entry = path.join(tmp, 'entry.jsx');
await writeFile(entry, [
  "export { default as ChatsPage } from '@/pages/Chats';",
  "export { default as ExploreChats, ExploreChatThread, ExploreArchivedChats } from '@/components/explore/ExploreChats';",
  "export { default as ChatHeaderButton } from '@/components/chat/ChatHeaderButton';",
].join('\n'));
const stubs = {
  sonner: 'const n = () => {}; export const toast = Object.assign(n, { success: n, error: n, info: n, message: n, dismiss: n, custom: n });',
  supabase: 'export const getSupabase = async () => globalThis.supabaseFixture; export const SUPABASE_URL = "https://x.invalid";',
  back: 'export const useBackToClose = () => {}; export const handOverBackStep = () => false;',
  tenant: 'export const useTenant = () => globalThis.tenantFixture; export default {};',
  account: 'export const useAppUser = () => ({ appUser: globalThis.accountFixture, loading: false }); export const cookieUtils = { get: () => null, set() {}, clear() {} }; export default {};',
  loading: 'export default function LoadingShapes({ label }) { return globalThis.__h("div", { "data-testid": "loading" }, label); }',
  nothing: 'export default function Nothing() { return null; }',
  bar: 'export default function ExploreTabBar() { return null; } export const TAB_BAR_SPACE = 80;',
};
const mock = { name: 'one-chat-fixtures', setup(b) {
  const route = (filter, key) => b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
  route(/^sonner$/, 'sonner');
  route(/lib\/supabaseClient$/, 'supabase');
  route(/\.\/supabaseClient$/, 'supabase');
  route(/lib\/useBackToClose$/, 'back');
  route(/tenant\/TenantContext$/, 'tenant');
  route(/AppUserContext$/, 'account');
  route(/ui-custom\/LoadingShapes$/, 'loading');
  route(/ExploreTabBar$/, 'bar');
  route(/ShopBell$/, 'nothing');
  b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'js', contents: stubs[args.path] }));
} };
const outfile = path.join(tmp, 'bundle.mjs');
await build({ entryPoints: [entry], outfile, bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic',
  alias: { '@': path.join(process.cwd(), 'src') }, plugins: [mock], logLevel: 'silent', loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl' }, define: { 'import.meta.env': '{}' } });
const local = path.join(process.cwd(), '.one-chat-bundle.mjs');
await copyFile(outfile, local);

let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const $ = (sel) => document.querySelector(sel);
const testid = (id) => $(`[data-testid="${id}"]`);
const rowFor = (name) => [...document.querySelectorAll('[data-chat-row]')].find((r) => text(r).includes(name));
const where = () => text(testid('where'));

try {
  const app = await import(pathToFileURL(local).href);
  function Where() { const l = useLocation(); return h('p', { 'data-testid': 'where' }, l.pathname + l.search); }
  const mount = async (at) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: [at] },
        h(Routes, null,
          h(Route, { path: '/Chats', element: h(app.ChatsPage) }),
          h(Route, { path: '/explore/chats', element: h(app.ExploreChats) }),
          h(Route, { path: '/explore/chats/archived', element: h(app.ExploreArchivedChats) }),
          h(Route, { path: '/explore/chats/:conversationId', element: h(app.ExploreChatThread) })),
        h(Where))));
    });
    await act(async () => { await wait(80); });
    return async () => { await act(async () => root.unmount()); host.remove(); };
  };
  const click = async (el) => { await act(async () => { el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); }); await act(async () => { await wait(60); }); };

  // ── 1. /Chats: an owner's one Chat; a staff login's page ────────────────────────────────
  owner();
  for (const [wide, at, to] of [
    [false, '/Chats', '/explore/chats'],
    [false, '/Chats?archived=1', '/explore/chats/archived'],
    [false, '/Chats?c=c-tamp', '/explore/chats/c-tamp'],
    [true, '/Chats', '/explore/chats'],
    [true, '/Chats?c=c-tamp', '/explore/chats?c=c-tamp'],
    [true, '/Chats?archived=1&c=c-tamp', '/explore/chats/archived?c=c-tamp'],
  ]) {
    computer = wide;
    const close = await mount(at);
    assert.equal(where(), to, `${at} on a ${wide ? 'computer' : 'phone'}`);
    await close();
  }
  staff();
  computer = false;
  let close = await mount('/Chats');
  assert.equal(where(), '/Chats', 'a staff login stays');
  assert.deepEqual(calls.filter(([n]) => n === 'chat_list').at(-1)[1].p_tenant_id, 't-main', "with this shop's chats only");
  assert.equal(testid('chat-shop'), null, 'no outlet names there: they are all this shop’s');
  await click(rowFor('Aisha').querySelector('a'));
  assert.equal(where(), '/explore/chats/c-main', 'a chat opens full screen on a phone');
  assert.match(text(document.body), /Hello from c-main/);
  await close();
  win.history.replaceState(null, '', '/');
  close = await mount('/explore/chats/c-main');
  await click($('button[aria-label="Back"]'));
  assert.equal(where(), '/Chats', "Back from an alert's chat: the shop's Chats, not Explore's");
  await close();
  computer = true;
  close = await mount('/explore/chats/c-main');
  assert.equal(where(), '/Chats?c=c-main', "on a computer: beside the shop's list");
  assert.match(text(document.body), /Hello from c-main/);
  await close();
  globalThis.tenantFixture = { ...STAFF, tenant: { ...STAFF.tenant, seller_type: 'individual' }, hasPermission: (p) => p !== 'orders.create' };
  close = await mount('/Chats');
  assert.equal(where(), '/Chats', 'a staff login of a shop without a counter too: it has no Explore');
  await close();
  globalThis.tenantFixture = { ...STAFF, hasPermission: (p) => p !== 'chats.view' };
  calls.length = 0;
  close = await mount('/Chats');
  assert.match(text(document.body), /Chats aren't part of your role.*Ask the shop owner if you need to answer buyers\./, 'a role without Chat with Buyers');
  assert.ok(!calls.some(([n]) => n === 'chat_list'), 'and nothing is asked for');
  await close();
  passed("/Chats sends an owner to the one Chat (an open chat and Archived chats too); a staff login keeps the shop's page, a phone's full-screen chat included");

  // ── 2. A computer: the list and the open chat side by side ──────────────────────────────
  owner();
  computer = true;
  close = await mount('/explore/chats');
  assert.ok(testid('chat-split'), 'side by side');
  assert.match(text(testid('chat-split')), /Choose a chat to read and reply\./);
  for (const who of ['Bake Habit', 'Jason Lim', 'Aisha', 'Wei']) assert.ok(rowFor(who), `${who}: buying and selling, every shop's`);
  await click(rowFor('Jason Lim').querySelector('a'));
  assert.equal(where(), '/explore/chats?c=c-tamp', 'opens beside the list');
  assert.match(text(testid('chat-split')), /Hello from c-tamp/);
  assert.ok(rowFor('Bake Habit'), 'the list stays');
  assert.equal(rowFor('Jason Lim').querySelector('a').getAttribute('aria-current'), 'true', 'the open chat is marked');
  await close();
  close = await mount('/explore/chats/c-buy');
  assert.equal(where(), '/explore/chats?c=c-buy', "a chat's own address (an alert's): beside the list");
  assert.match(text(testid('chat-split')), /Hello from c-buy/);
  await close();
  passed('on a computer the list and the open chat sit side by side, from the list and from a chat’s own address');

  // ── 3. A phone: a chat opens full screen ────────────────────────────────────────────────
  computer = false;
  close = await mount('/explore/chats');
  assert.equal(testid('chat-split'), null);
  assert.equal(rowFor('Jason Lim').querySelector('a').getAttribute('href'), '/explore/chats/c-tamp');
  await close();
  close = await mount('/explore/chats?c=c-tamp');
  assert.equal(where(), '/explore/chats/c-tamp', "a computer's address on a phone: full screen");
  await close();
  passed('on a phone a chat opens full screen, a computer’s address too');

  // ── 4. Which outlet, or which shop ──────────────────────────────────────────────────────
  close = await mount('/explore/chats');
  assert.match(text(rowFor('Jason Lim')), /Selling · Tampines · Kaya toast set/);
  assert.match(text(rowFor('Aisha')), /Selling · Main outlet · Nasi lemak/, 'the main outlet without a name of its own');
  assert.match(text(rowFor('Wei')), /Selling · Mei’s Bakes · Brownies/, 'another shop of theirs: its name');
  assert.match(text(rowFor('Bake Habit')), /Buying · Glass cake stand/, 'nothing extra on a buying chat');
  await close();
  close = await mount('/explore/chats/c-tamp');
  assert.match(text(document.body), /Buyer · Kopi Corner · Tampines/, 'the open chat says it too');
  await close();
  outlets = outlets.slice(0, 1);
  close = await mount('/explore/chats');
  assert.match(text(rowFor('Aisha')), /Selling · Nasi lemak/, 'one outlet: nothing extra');
  await close();
  passed('selling chats name the outlet when there is more than one, or the other shop');

  // ── 5. The header's chat icon (computers) ───────────────────────────────────────────────
  const icon = async (staffLogin) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(h(QueryClientProvider, { client }, h(MemoryRouter, null, h(app.ChatHeaderButton, { tenantId: 't-main', staff: staffLogin })))); });
    await act(async () => { await wait(60); });
    const a = host.querySelector('a');
    const seen = [a.getAttribute('href'), text(a), a.getAttribute('aria-label')];
    await act(async () => root.unmount()); host.remove();
    return seen;
  };
  owner();
  assert.deepEqual(await icon(false), ['/explore/chats', '2', 'Chats, 2 waiting'], 'an owner: the one Chat, buying and selling');
  staff();
  assert.deepEqual(await icon(true), ['/Chats', '', 'Chats'], "a staff login: the shop's page, this shop's count (none waiting)");
  passed("the header's chat icon opens the same Chat with the same count as the menu and the bottom bar");

  // ── 6. A chat link opened signed out; a tablet turned while writing ─────────────────────
  globalThis.accountFixture = null;
  globalThis.tenantFixture = { tenant: null, tenantId: null, isOwner: false, tenantUser: null, hasPermission: () => false };
  computer = true;
  win.history.replaceState(null, '', '/explore/chats?c=c-buy');
  close = await mount('/explore/chats/c-buy');
  const logIn = [...document.querySelectorAll('a')].find((a) => text(a) === 'Log in');
  await click(logIn);
  assert.equal(JSON.parse(localStorage.getItem('sellio_return_to')).path, '/explore/chats?c=c-buy', 'back to that chat after logging in');
  await close();
  owner();
  computer = false;
  close = await mount('/explore/chats/c-tamp');
  const box = () => $('textarea');
  await act(async () => {
    Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value').set.call(box(), 'Yes, we deliver to');
    box().dispatchEvent(new win.Event('input', { bubbles: true }));
  });
  computer = true;
  await act(async () => { for (const fn of [...turned]) fn(); await wait(80); });
  assert.equal(where(), '/explore/chats?c=c-tamp', 'turned: beside the list');
  assert.equal(box().value, 'Yes, we deliver to', 'the message being written is still there');
  computer = false;
  await act(async () => { for (const fn of [...turned]) fn(); await wait(80); });
  assert.equal(where(), '/explore/chats/c-tamp', 'turned back: full screen');
  assert.equal(box().value, 'Yes, we deliver to');
  await close();
  close = await mount('/explore/chats/c-main');
  assert.equal(box().value, '', 'only in its own chat');
  await close();
  passed('a chat link opened signed out comes back to that chat; a half-written message survives turning a tablet');

  console.log(passes + ' one-chat checks passed');
} finally {
  await rm(local, { force: true });
  await rm(tmp, { recursive: true, force: true });
  dom.window.close();
}
process.exit(0);
