// User Management in 中文, Bahasa Melayu and Bahasa Indonesia (Alvin, 24 Dec 2026: "translate the User
// Management screen into Chinese, Malay and Indonesian"): the page itself and in Settings › Users.
// Walks the whole screen in each language, as an owner does: the staff table and cards, the filters,
// nobody yet, no match, the plan's limit; adding someone (each mistake, the server's no, done);
// editing, a new password, removing; importing a file; the roles, a role's permissions, making,
// changing, copying and deleting a role. Checks:
// - no English is left, in the text, the placeholders, the tooltips, the messages and the questions;
// - role names and descriptions Sellio gave (stored in English) show in the person's language, what
//   the shop typed itself shows as typed, and what is saved stays English;
// - English reads as it did (SNAPSHOT=<file> writes what every step shows, to compare two versions;
//   APP_SRC=<another copy's src> walks that copy).
// Run: node verification/user-management-language.dom.mjs   (jsdom in /tmp/sellio-verification)
process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, copyFile, readFile, writeFile, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const SRC = process.env.APP_SRC || path.join(process.cwd(), 'src');
const OTHER_COPY = Boolean(process.env.APP_SRC);
const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/UserManagement', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLTextAreaElement', 'HTMLFormElement', 'HTMLSelectElement', 'DocumentFragment', 'Node',
  'NodeFilter', 'Event', 'MouseEvent', 'KeyboardEvent', 'FocusEvent', 'MutationObserver', 'sessionStorage', 'localStorage', 'navigator', 'getComputedStyle', 'CustomEvent', 'history', 'location', 'File', 'FileReader', 'Blob']) {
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
win.HTMLElement.prototype.releasePointerCapture = () => {};
Object.defineProperty(win.navigator, 'languages', { value: ['en-SG'], configurable: true });
console.warn = () => {};
console.error = () => {};
console.log = ((log) => (...args) => { if (!String(args[0]).startsWith('→')) log(...args); })(console.log);

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
const { MemoryRouter } = await import('react-router-dom');
const act = React.act;
const h = React.createElement;

// ── The shop ────────────────────────────────────────────────────────────────────────────────
const ROLES = () => [
  { id: 'r-owner', name: 'Owner', slug: 'owner', is_system: true, description: 'Shop owner with full access', permissions: ['orders.view', 'orders.edit', 'staff.view', 'roles.view'] },
  { id: 'r-manager', name: 'Manager', slug: 'manager', is_system: false, description: 'Day-to-day operations management', permissions: ['orders.view', 'reports.view', 'reports.export', 'settings.view', 'chats.view'] },
  { id: 'r-cashier', name: 'Cashier', slug: 'cashier', is_system: false, description: 'Process orders and payments', permissions: ['orders.view', 'orders.create', 'orders.edit'] },
  { id: 'r-barista', name: 'Barista', slug: 'barista', is_system: false, description: 'Kopi and toast', permissions: [] },
];
const STAFF = () => [
  { id: 's-1', user_name: 'Alvin', user_email: 'boss@example.com', is_owner: true, role_id: 'r-owner', role_name: 'Owner', status: 'active', created_date: '2026-11-14T06:30:00Z' },
  { id: 's-2', user_name: 'Siti', user_email: '6591234567@sellio.app', is_owner: false, role_id: 'r-cashier', role_name: 'Cashier', status: 'active', created_date: '2026-12-01T06:30:00Z' },
  { id: 's-3', user_name: 'Ravi', user_email: '6581234567@sellio.app', is_owner: false, role_id: null, role_name: null, status: 'invited', created_date: '2026-12-02T06:30:00Z' },
  { id: 's-4', user_name: 'Mei', user_email: '6571234567@sellio.app', is_owner: false, role_id: 'r-barista', role_name: 'Barista', status: 'suspended', created_date: '2026-12-03T06:30:00Z' },
];
const world = globalThis.world = { roles: ROLES(), staff: STAFF(), saved: [], notes: [], questions: [], answer: true, serverSays: null, assigned: 0, fail: null, plan: { tier: 'pro', isPro: true, roleCap: 99, staffCap: 99 } };
const note = (kind) => (title, options) => { world.notes.push([kind, title, options?.description].filter(Boolean).join(': ')); };
globalThis.toastFixture = Object.assign(note('note'), { success: note('done'), error: note('error'), info: note('info'), message: note('note') });
win.confirm = globalThis.confirm = (question) => { world.questions.push(question); return world.answer; };
globalThis.supabaseFixture = {
  from(table) {
    let change = null; let count = false;
    const q = {
      select(_c, o) { if (o?.count) count = true; return q; }, eq() { return q; }, order() { return q; }, limit() { return q; }, in() { return q; },
      update(values) { change = ['update', values]; return q; }, insert(values) { change = ['insert', values]; return q; }, delete() { change = ['delete']; return q; },
      then(ok) {
        if (change) world.saved.push([table, ...change]);
        const error = change && world.fail ? { code: '42501', message: 'permission denied for table roles' } : null;
        return Promise.resolve(count ? { data: null, count: world.assigned, error: null } : { data: table === 'roles' ? structuredClone(world.roles) : [], error }).then(ok);
      },
    };
    return q;
  },
  auth: { getSession: async () => ({ data: { session: { access_token: 'x', user: { id: 'u' } } } }) },
  functions: { invoke: async () => (world.serverSays ? { data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { json: async () => ({ error: world.serverSays }) } } } : { data: { success: true } }) },
};
globalThis.fetch = async () => ({ ok: !world.serverSays, status: world.serverSays ? 409 : 200, json: async () => (world.serverSays ? { error: world.serverSays } : { success: true }) });

const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-user-management-'));
const entry = path.join(tmp, 'entry.jsx');
await writeFile(entry, [
  "export { default as UserManagement } from '@/pages/UserManagement';",
  "export { default as EditStaffDialog } from '@/components/staff/EditStaffDialog';",
  "export * as appText from '@/lib/appText';",
].join('\n'));
const stubs = {
  sonner: 'export const toast = globalThis.toastFixture; export const Toaster = () => null;',
  supabase: 'export const getSupabase = async () => globalThis.supabaseFixture; export const SUPABASE_URL = "https://x.invalid";',
  tenant: `export { PERMISSION_GROUP_META, ROLE_TEMPLATES, INDUSTRY_ROLES } from '@/components/tenant/TenantContext.jsx';
    export const useTenant = () => globalThis.tenantFixture; export default {};`,
  subscription: 'export const useSubscription = () => globalThis.world.plan;',
  db: `const w = globalThis.world; export default { entities: {
    Role: { filter: async () => structuredClone(w.roles), create: async (row) => { w.saved.push(['roles', 'insert', row]); } },
    TenantUser: { filter: () => (w.loading ? new Promise(() => {}) : Promise.resolve(structuredClone(w.staff))), create: async (row) => { w.saved.push(['tenant_users', 'insert', row]); }, delete: async (id) => { w.saved.push(['tenant_users', 'delete', id]); } },
  } };`,
};
await build({
  entryPoints: [entry], outfile: path.join(tmp, 'bundle.mjs'), bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic',
  alias: { '@': SRC }, logLevel: 'silent', loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl' }, define: { 'import.meta.env': '{}' },
  plugins: [{ name: 'user-management-fixtures', setup(b) {
    for (const [filter, key] of [[/^sonner$/, 'sonner'], [/(^|\/)supabaseClient$/, 'supabase'], [/tenant\/TenantContext$/, 'tenant'], [/hooks\/useSubscription$/, 'subscription'], [/lib\/db$/, 'db']]) {
      b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
    }
    b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'jsx', contents: stubs[args.path], resolveDir: process.cwd() }));
  } }],
});
const local = path.join(process.cwd(), `.user-management-${process.pid}.mjs`);
await copyFile(path.join(tmp, 'bundle.mjs'), local);

let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const wait = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();
const text = (el) => clean(el?.textContent);
const click = async (el) => { assert.ok(el, 'there is something to press'); await act(async () => { el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); }); await wait(30); };
const press = async (el, key) => { assert.ok(el, 'there is something to open'); await act(async () => { el.focus?.(); el.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); }); await wait(40); };
const type = async (el, value) => {
  const proto = el.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement : win.HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value); el.dispatchEvent(new win.Event('input', { bubbles: true })); });
  await wait(10);
};
// Everything a person can read there: the text, each piece on its own, and the placeholders,
// tooltips and labels, with what's in the fields.
function shows(root = document.body) {
  const seen = [];
  const walker = document.createTreeWalker(root, win.NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) if (!walker.currentNode.parentElement.closest('style, script') && clean(walker.currentNode.data)) seen.push(clean(walker.currentNode.data));
  for (const el of root.querySelectorAll('*')) {
    for (const name of ['placeholder', 'title', 'aria-label', 'alt']) if (clean(el.getAttribute(name))) seen.push(`${name}: ${clean(el.getAttribute(name))}`);
    if (/^(INPUT|TEXTAREA)$/.test(el.tagName) && el.type !== 'password' && clean(el.value)) seen.push(`value: ${clean(el.value)}`);
  }
  return seen;
}

try {
  const app = await import(pathToFileURL(local).href);
  const { appText } = app;

  // ── The walk ──────────────────────────────────────────────────────────────────────────────
  const whole = {}; // each step's text in one piece, as it reads
  async function walk() {
    const steps = {};
    Object.assign(world, { roles: ROLES(), staff: STAFF(), saved: [], notes: [], questions: [], answer: true, serverSays: null, assigned: 0, fail: null, loading: false, plan: { tier: 'pro', isPro: true, roleCap: 99, staffCap: 99 } });
    globalThis.tenantFixture = { tenantId: 't-1', tenant: { id: 't-1', name: 'Kopi Corner', seller_type: 'merchant', industry: 'f&b', country: 'Singapore' }, isOwner: true, hasPermission: () => true, user: { email: 'boss@example.com' } };
    const step = (name, root) => { steps[name] = shows(root); whole[name] = text(root || document.body); };
    const said = (name) => { steps[name] = [...world.notes.splice(0), ...world.questions.splice(0)]; };
    const open = async (element) => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const root = createRoot(host);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () => { root.render(h(QueryClientProvider, { client }, h(MemoryRouter, null, element))); });
      await wait(60);
      return { host, close: async () => { await act(async () => root.unmount()); host.remove(); await wait(10); } };
    };
    const dialog = () => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].at(-1);
    const icon = (name, root = document) => root.querySelector(`svg.lucide-${name}`)?.closest('button');
    const main = (root) => [...root.querySelectorAll('button.text-white')].at(-1); // the filled button (jsdom drops a gradient's style)
    const options = async (combo) => { await press(combo, 'ArrowDown'); const list = shows(document.querySelector('[role="listbox"]')); await press(document.activeElement, 'Escape'); return list; };
    const choose = async (combo, index) => { await press(combo, 'ArrowDown'); const option = document.querySelectorAll('[role="option"]')[index]; await act(async () => { option.focus(); }); await press(option, 'Enter'); };
    const shut = async () => { await press(document.activeElement || document.body, 'Escape'); await wait(40); };

    // Staff
    let page = await open(h(app.UserManagement));
    step('staff');
    const [status, role] = page.host.querySelectorAll('[role="combobox"]');
    steps['staff: the filters'] = [...await options(status), ...await options(role)];
    await press(icon('download', page.host), 'Enter');
    step('staff: download', document.querySelector('[role="menu"]'));
    await shut();
    await type(page.host.querySelector('input'), 'zzz');
    step('staff: no match');
    await type(page.host.querySelector('input'), '');
    await click(icon('layout-grid', page.host));
    step('staff: cards');
    world.answer = false; await click(icon('trash2', page.host)); said('staff: remove from a card, no');
    world.answer = true; await click(icon('trash2', page.host)); said('staff: remove from a card, yes');

    // Adding someone: each mistake in turn, the server's no, done
    await click(icon('user-plus', page.host));
    step('add', dialog());
    steps['add: roles'] = await options(dialog().querySelectorAll('[role="combobox"]')[1]);
    const add = () => click(main(dialog()));
    const mistake = () => shows(dialog()).filter((line) => !steps.add.includes(line));
    const field = (n) => dialog().querySelectorAll('input')[n];
    steps['add: mistakes'] = [];
    const wrong = async (n, value) => { if (n != null) await type(field(n), value); await add(); steps['add: mistakes'].push(...mistake().filter((line) => !line.startsWith('value:'))); };
    await wrong(); await wrong(0, 'Nur'); await wrong(1, '12'); await wrong(1, '91112222'); await wrong(2, '123'); await wrong(2, '123456'); await wrong(3, '123456');
    await choose(dialog().querySelectorAll('[role="combobox"]')[1], 1);
    for (const says of ['A user with this phone number has already been registered', 'You do not have permission to create staff for this tenant', 'Could not create staff account', 'Invalid or expired session']) {
      world.serverSays = says; await wrong();
    }
    world.serverSays = null; await add(); said('add: done');
    await page.close();

    // Nobody yet, the plan's limit, loading
    world.staff = []; page = await open(h(app.UserManagement)); step('staff: nobody yet'); await page.close();
    world.staff = STAFF(); world.plan = { tier: 'starter', isPro: false, roleCap: 3, staffCap: 3 };
    page = await open(h(app.UserManagement, { onUpgrade() {} })); step('staff: the limit'); await page.close();
    world.plan = { tier: 'pro', isPro: true, roleCap: 99, staffCap: 99 };
    world.loading = true; page = await open(h(app.UserManagement, { embedded: true })); step('staff: loading'); await page.close(); world.loading = false;

    // Editing: someone else, yourself, an owner; a new password; removing
    page = await open(h(app.UserManagement));
    await click([...page.host.querySelectorAll('button')].filter((b) => b.querySelector('svg[class*="lucide-pen"]') && !b.disabled)[0]);
    step('edit', dialog());
    steps['edit: roles and status'] = [...await options(dialog().querySelectorAll('[role="combobox"]')[0]), ...await options(dialog().querySelectorAll('[role="combobox"]')[1])];
    await click(icon('key-round', dialog()));
    step('edit: new password', dialog());
    const reset = () => click(main(dialog()));
    const before = steps['edit: new password'];
    steps['edit: new password, mistakes'] = [];
    const wrongPassword = async (one, two) => { await type(field(0), one); await type(field(1), two); await reset(); steps['edit: new password, mistakes'].push(...shows(dialog()).filter((line) => !before.includes(line))); };
    await wrongPassword('123', '123'); await wrongPassword('12345678', '1234567');
    for (const says of ['You do not have permission to reset staff passwords', 'The linked sign-in account could not be found', 'Could not reset the staff password']) { world.serverSays = says; await wrongPassword('12345678', '12345678'); }
    world.serverSays = null; await reset(); said('edit: new password, done');
    await click(icon('trash2', dialog()));
    step('edit: remove', dialog());
    await click(dialog().querySelectorAll('button')[1]); said('edit: removed');
    await page.close();
    for (const [name, person] of [['edit: an owner', STAFF()[0]], ['edit: yourself', { ...STAFF()[1], user_email: 'boss@example.com' }]]) {
      page = await open(h(app.EditStaffDialog, { open: true, onOpenChange() {}, staff: person, tenantId: 't-1' })); step(name, dialog()); await page.close();
    }
    page = await open(h(app.EditStaffDialog, { open: true, onOpenChange() {}, staff: { ...STAFF()[1], role_id: '', role_name: '' }, tenantId: 't-1' }));
    await act(async () => { dialog().querySelector('form').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true })); }); await wait(60);
    step('edit: no role', dialog()); await page.close();
    page = await open(h(app.EditStaffDialog, { open: true, onOpenChange() {}, staff: STAFF()[1], tenantId: 't-1' }));
    world.fail = true; await act(async () => { dialog().querySelector('form').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true })); }); await wait(60);
    step('edit: not saved', dialog());
    world.fail = null; await act(async () => { dialog().querySelector('form').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true })); }); await wait(60);
    said('edit: saved'); await page.close();

    // Importing
    page = await open(h(app.UserManagement));
    await click(icon('upload', page.host));
    step('import', dialog());
    const give = async (content) => {
      const input = dialog().querySelector('input[type="file"]');
      Object.defineProperty(input, 'files', { value: [new win.File([content], 'staff.csv', { type: 'text/csv' })], configurable: true });
      await act(async () => { input.dispatchEvent(new win.Event('change', { bubbles: true })); }); await wait(80);
    };
    await give('name,email\n'); said('import: an empty file');
    await give('name,email,role,status\nNur,nur@example.com,cashier,invited\nTan,,Barista,suspended\nLim,lim@example.com,,active');
    step('import: a row without email', dialog());
    await click(dialog().querySelectorAll('button')[0]);
    await give('name,email,role,status\nNur,nur@example.com,cashier,active');
    step('import: ready', dialog());
    await click(main(dialog())); await wait(60); said('import: done');
    await page.close();

    // Roles
    page = await open(h(app.UserManagement));
    await click(page.host.querySelectorAll('.bg-slate-100.rounded-xl > button')[1]); await wait(40);
    step('roles');
    const cards = () => [...page.host.querySelectorAll('.lg\\:col-span-2 > *')];
    for (const [n, name] of [[1, 'roles: the manager'], [3, 'roles: a role with nothing']]) {
      await click(cards()[n]); step(name);
      await click(icon('x', [...page.host.querySelectorAll('.fixed')].at(-1)));
    }
    await click(icon('pencil', cards()[1]));
    step('role: edit', dialog());
    await click(main(dialog())); await wait(60); said('role: saved without a change'); steps['role: what is stored'] = [JSON.stringify(world.saved.at(-1))];
    await click(icon('pencil', cards()[2]));
    await type(dialog().querySelector('textarea'), 'Counter only');
    await click(main(dialog())); await wait(60); said('role: a new description'); steps['role: what is stored'].push(JSON.stringify(world.saved.at(-1)));
    await click(icon('plus', page.host));
    step('role: new', dialog());
    steps['role: templates'] = await options(dialog().querySelector('[role="combobox"]'));
    await choose(dialog().querySelector('[role="combobox"]'), 3);
    step('role: from the cashier template', dialog());
    await click(main(dialog())); await wait(60); said('role: made'); steps['role: what is stored'].push(JSON.stringify(world.saved.at(-1)));
    world.fail = true; await click(icon('plus', page.host)); await type(dialog().querySelector('input'), 'Night shift'); await click(main(dialog())); await wait(60); said('role: not saved');
    world.fail = null; await click([...dialog().querySelectorAll('button')].at(-3)); await shut();
    await click(icon('copy', cards()[2])); said('role: copied'); steps['role: the copy'] = [world.saved.at(-1)[2].name];
    await click(icon('trash2', cards()[1])); await wait(40); said('role: deleted');
    world.assigned = 1; await click(icon('trash2', cards()[1])); await wait(40); said('role: used by one person');
    world.assigned = 4; await click(icon('trash2', cards()[1])); await wait(40); said('role: used by four people');
    world.assigned = 0;
    await click(icon('shield', page.host.querySelector('.justify-end'))); await wait(60); said('roles: the default ones made');
    steps['roles: the default ones, stored'] = [world.saved.at(-1)[2].map((row) => row.name).join(', ')];
    await page.close();
    world.roles = [...ROLES(), { ...ROLES()[2], id: 'r-2' }]; world.plan = { tier: 'growth', isPro: false, roleCap: 9, staffCap: 9 };
    page = await open(h(app.UserManagement, { onUpgrade() {} }));
    await click(page.host.querySelectorAll('.bg-slate-100.rounded-xl > button')[1]); await wait(40);
    step('roles: the plan and two of the same'); await page.close();
    // Someone who may see staff but not edit them
    globalThis.tenantFixture = { ...globalThis.tenantFixture, isOwner: false, hasPermission: (p) => p === 'staff.view' };
    world.roles = ROLES();
    page = await open(h(app.UserManagement)); await click(icon('layout-grid', page.host)); await click(page.host.querySelectorAll('.grid > div, [style*="grid"] > div')[1]); said('staff: not allowed to edit');
    await page.close();
    return steps;
  }

  // ── English, as it was ─────────────────────────────────────────────────────────────────────
  const english = await walk();
  if (process.env.SNAPSHOT) await writeFile(process.env.SNAPSHOT, JSON.stringify({ steps: english, whole }, null, 1));
  const empty = Object.keys(english).filter((name) => english[name].length === 0);
  assert.deepEqual(empty, [], 'every step shows or says something');
  if (OTHER_COPY) { console.log(`Walked ${Object.keys(english).length} steps of ${SRC}`); process.exitCode = 0; } else {
    assert.ok(english.staff.includes('Cashier') && english.staff.includes('Dec 01, 2026') && english.staff.includes('Invited'));
    assert.deepEqual(english['role: templates'], ['Owner', 'Admin', 'Manager', 'Cashier', 'Waiter', 'Chef', 'Staff']);
    passed(`English: ${Object.keys(english).length} steps through the staff, the roles and what they open`);

    // ── The other languages ─────────────────────────────────────────────────────────────────
    const catalogs = Object.fromEntries(await Promise.all(['zh', 'ms', 'id'].map(async (l) => [l, JSON.parse(await readFile(path.join(SRC, `locales/${l}/shop.json`), 'utf8'))])));
    // What stays as it is: names and addresses, what the shop typed, and words that are the same everywhere.
    const KEEP = /zzz|Alvin|Siti|Ravi|Mei|Nur|Tan|Lim|Barista|Kopi and toast|Counter only|Night shift|[\w.]+@[\w.]+|CSV|\bEmail\b|\bPro\b|\bQR\b|\bAI\b|Sellio/g;
    const EXPECT = {
      zh: { tabs: ['员工', '角色'], cashier: '收银员', given: '处理订单和收款', none: '员工', joined: '2026年12月1日', month: '2026年12月加入', suspended: '已暂停', chat: '与买家聊天', copy: '收银员（副本）' },
      ms: { tabs: ['Kakitangan', 'Peranan'], cashier: 'Juruwang', given: 'Memproses pesanan dan pembayaran', none: 'Kakitangan', joined: '1 Dis 2026', month: 'Sejak Dis 2026', suspended: 'Digantung', chat: 'Sembang dengan Pembeli', copy: 'Juruwang (Salinan)' },
      id: { tabs: ['Staf', 'Peran'], cashier: 'Kasir', given: 'Memproses pesanan dan pembayaran', none: 'Staf', joined: '01 Des 2026', month: 'Sejak Des 2026', suspended: 'Ditangguhkan', chat: 'Chat dengan Pembeli', copy: 'Kasir (Salinan)' },
    };
    for (const L of ['zh', 'ms', 'id']) {
      await act(async () => { appText.setAppLanguage(L); });
      await appText.appTextReady({ timeout: 5000 });
      const steps = await walk();
      assert.deepEqual(Object.keys(steps), Object.keys(english), 'the same steps');
      const left = [];
      for (const [name, lines] of Object.entries(steps)) {
        if (/stored$|the copy$/.test(name)) continue;
        assert.equal(lines.length, english[name].length, `${L}, ${name}: as many pieces as in English`);
        lines.forEach((line, i) => {
          const rest = line.replace(/^(placeholder|title|aria-label|alt|value|done|error|info|note): ?/, '').replace(KEEP, '');
          const was = english[name][i];
          if (L === 'zh' ? /[A-Za-z]{2,}/.test(rest) : line === was && /[A-Za-z]{3,}/.test(rest) && catalogs[L][was.replace(/^\S+: /, '')] !== was.replace(/^\S+: /, '')) left.push(`${name}: ${line}`);
        });
      }
      assert.deepEqual(left, [], `${L}: no English left`);
      const want = EXPECT[L];
      assert.deepEqual(want.tabs.filter((word) => !steps.staff.includes(word)), []);
      for (const [name, word] of [['staff', want.cashier], ['staff', want.joined], ['staff', want.suspended], ['staff', 'Barista'], ['staff: cards', want.month], ['roles', want.cashier], ['roles', want.given], ['roles', 'Kopi and toast'],
        ['role: edit', want.chat], ['add: roles', want.cashier], ['add: roles', 'Barista'], ['role: from the cashier template', `value: ${want.cashier}`], ['role: from the cashier template', `value: ${want.given}`]]) {
        assert.ok(steps[name].includes(word), `${L}, ${name}: "${word}" in ${JSON.stringify(steps[name])}`);
      }
      assert.deepEqual(steps['role: the copy'], [want.copy], 'a copy is named in the language of the person copying');
      assert.deepEqual(steps['role: what is stored'], english['role: what is stored'], `${L}: a role is stored as in English, whatever language it was edited in`);
      assert.deepEqual(steps['roles: the default ones, stored'], english['roles: the default ones, stored']);
      passed(`${appText.APP_LANGUAGES.find((l) => l.code === L).name}: no English left in any step; roles read in it and are stored in English`);
    }
    console.log(`${passes} User Management language checks passed`);
  }
} finally {
  await rm(local, { force: true });
  await rm(tmp, { recursive: true, force: true });
}
process.exit(process.exitCode || 0);
