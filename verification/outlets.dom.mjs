// Outlets in the app (Alvin, 11 Dec 2026), with the database and edge functions answered here:
//  • the shop card's outlet switch: hidden for a single shop that can't add outlets; shown with the
//    business's outlets ("2 outlets"), the one on screen first marked "You're here";
//  • Add outlet: the price from add-outlet's preview (today, the next bill), then add-outlet with
//    the name, address, the menu of the outlet on screen and one request id per press; a refusal
//    shows its reason and keeps the form;
//  • a Starter shop gets the Growth/Professional note instead of Add outlet;
//  • the plan window of an extra outlet points to its main outlet; a main with outlets changes plan
//    by WhatsApp (outletPlanCase);
//  • Settings › Outlets: renaming saves the outlet's name on its store page too; removing an outlet
//    goes through remove-outlet, and removing the one on screen opens the main outlet;
//  • lib/outlets.js: labels, prices, refusal wording.
// The database and the edge functions have their own tests: verification/outlets.sql (live, rolled
// back) and supabase/functions/add-outlet/index.test.ts.
// Run: node verification/outlets.dom.mjs   (jsdom installed in /tmp/sellio-verification)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, copyFile, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><body></body></html>', { url: 'https://sellio.sg/Dashboard', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'DocumentFragment', 'Node', 'Event',
  'CustomEvent', 'KeyboardEvent', 'FocusEvent', 'NodeFilter', 'MouseEvent', 'MutationObserver', 'SVGElement', 'sessionStorage', 'localStorage', 'navigator', 'getComputedStyle']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
globalThis.requestAnimationFrame = (cb) => win.requestAnimationFrame(cb);
globalThis.cancelAnimationFrame = (id) => win.cancelAnimationFrame(id);
globalThis.IS_REACT_ACT_ENVIRONMENT = false;
win.scrollTo = () => {};
win.HTMLElement.prototype.scrollIntoView = () => {};
console.warn = () => {};

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');

const rows = [
  { id: 't2', name: 'Kopi Corner', outletName: 'Bugis', address: '12 Tan Quee Lan St', slug: 'kopi-corner', main: true },
  { id: 't3', name: 'Kopi Corner', outletName: 'Tampines', address: 'Tampines Hub', slug: 'kopi-corner-tampines', main: false },
];
globalThis.outletInfo = null;
globalThis.calls = [];
globalThis.addAnswer = null;
globalThis.fakeClient = {
  rpc: async (name, args) => {
    globalThis.calls.push(['rpc', name, args]);
    if (name === 'my_outlets') return { data: globalThis.outletInfo, error: null };
    return { data: null, error: null };
  },
  functions: {
    invoke: async (name, { body }) => {
      globalThis.calls.push(['fn', name, body]);
      if (name === 'remove-outlet') return { data: { closed: true }, error: null };
      if (body?.preview) {
        return { data: { preview: true, today: 59.33, nextBill: 297, renewsAt: new Date(Date.now() + 20 * 864e5).toISOString(), trial: false,
          currency: 'SGD', extraPrice: 89, cycle: 'monthly', tier: 'pro', planPrice: 119, extraOutlets: 2, count: 2, max: 10 }, error: null };
      }
      return globalThis.addAnswer(body);
    },
  },
  from: (table) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { settings: { theme: 'warm', branch_name: 'Tampines' } }, error: null }) }) }),
    update: (values) => ({ eq: async (column, value) => { globalThis.calls.push(['update', table, values, column, value]); return { error: null }; } }),
  }),
};
const mocks = {
  supabase: 'export const getSupabase = async () => globalThis.fakeClient;',
  appUser: 'export const useAppUser = () => ({ appUser: { email: "owner@example.com" }, updateAppUser: (v) => globalThis.calls.push(["updateAppUser", v]) });',
  tenant: 'export const useTenant = () => globalThis.tenantState;',
  toast: 'export const toast = Object.assign((...a) => globalThis.calls.push(["toast", ...a]), { success: (...a) => globalThis.calls.push(["toast.success", ...a]), error: (...a) => globalThis.calls.push(["toast.error", ...a]) });',
};
const mock = { name: 'outlet-mocks', setup(b) {
  const map = [[/supabaseClient$/, 'supabase'], [/AppUserContext$/, 'appUser'], [/tenant\/TenantContext$/, 'tenant'], [/^sonner$/, 'toast']];
  for (const [filter, key] of map) b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
  b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'js', contents: mocks[args.path] }));
} };
const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-outlets-'));
const outfile = path.join(tmp, 'outlets.mjs');
await build({
  stdin: { resolveDir: process.cwd(), loader: 'js', contents: `
    export { default as OutletSwitch } from '@/components/outlets/OutletSwitch';
    export { default as OutletsSettings } from '@/components/outlets/OutletsSettings';
    export { outletPlanCase } from '@/components/outlets/OutletPlanNote';
    export * from '@/lib/outlets';
  ` },
  outfile, bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic',
  alias: { '@': path.join(process.cwd(), 'src') }, plugins: [mock], logLevel: 'silent',
});
const local = path.join(process.cwd(), '.outlets-dom-bundle.mjs');
await copyFile(outfile, local);
const mod = await import(pathToFileURL(local));
await rm(local, { force: true });
await rm(tmp, { recursive: true, force: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (check()) return; await wait(20); }
  throw new Error('timed out: ' + what);
}
const text = () => document.body.textContent.replace(/\s+/g, ' ');
const click = (el) => el.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
function type(input, value) {
  const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set;
  setter.call(input, value);
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
}
const tenant = { id: 't2', name: 'Kopi Corner', seller_type: 'merchant', settings: { branch_name: 'Bugis' }, main_tenant_id: null, country: 'Singapore' };
async function show(info, shop = tenant) {
  document.body.innerHTML = '<div id="root"></div>';
  globalThis.outletInfo = info;
  globalThis.calls = [];
  globalThis.tenantState = { tenantId: shop.id, tenant: shop, isOwner: true };
  const root = createRoot(document.getElementById('root'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root.render(React.createElement(QueryClientProvider, { client }, React.createElement(mod.OutletSwitch, { tenant: shop, onSeePlans: () => globalThis.calls.push(['seePlans']) })));
  await wait(80);
  return root;
}
let passed = 0;
const ok = (name) => { passed += 1; console.log('  ✓', name); };

// 1. A single shop that can't add outlets: nothing in its card.
let root = await show({ main: 't2', mainName: 'Kopi Corner', country: 'Singapore', plan: 'pro', cycle: 'monthly', count: 1, max: 10, isOwner: true, gate: false, canAdd: false, outlets: rows.slice(0, 1) });
assert.equal(document.querySelector('[data-testid="outlet-switch"]'), null);
assert.ok(globalThis.calls.some(([kind, name, args]) => kind === 'rpc' && name === 'my_outlets' && args.p_tenant_id === 't2'));
root.unmount();
ok('a single shop that can’t add outlets: no outlet switch');

// 2. Two outlets: the switch, the sheet, You're here, Switch.
const pro = { main: 't2', mainName: 'Kopi Corner', country: 'Singapore', plan: 'pro', cycle: 'monthly', count: 2, max: 10, isOwner: true, gate: true, canAdd: true, outlets: rows };
root = await show(pro);
const button = document.querySelector('[data-testid="outlet-switch"]');
assert.ok(button, 'switch shown');
assert.match(button.textContent, /Bugis/);
assert.match(button.textContent, /2 outlets/);
click(button);
await until(() => document.querySelector('[data-testid="outlets-sheet"]'), 'outlets sheet');
assert.match(text(), /Your outlets/);
assert.match(text(), /Kopi Corner · one login, one bill/);
const here = document.querySelector('[data-outlet="t2"]');
assert.equal(here.getAttribute('aria-current'), 'true');
assert.match(here.textContent, /You’re here/);
assert.match(document.querySelector('[data-outlet="t3"]').textContent, /Switch/);
assert.match(document.querySelector('[data-testid="add-outlet"]').textContent, /Professional: up to 10 outlets · 2 of 10 used/);
assert.match(document.querySelector('[data-testid="add-outlet"]').textContent, /S\$89\/mo/);
ok('two outlets: the switch, the list (main first, You’re here), Add outlet with the plan’s price');

// 3. Add outlet: the price from Stripe, then add-outlet with what was typed.
click(document.querySelector('[data-testid="add-outlet"]'));
await until(() => document.querySelector('[data-testid="outlet-price-today"]'), 'the price');
assert.equal(document.querySelector('[data-testid="outlet-price-today"]').textContent, 'S$59.33');
assert.match(document.querySelector('[data-testid="outlet-price-next"]').textContent, /S\$297\/month/);
assert.match(text(), /Professional S\$119 \+ 2 extra outlets × S\$89/);
assert.ok(globalThis.calls.some(([kind, name, body]) => kind === 'fn' && name === 'add-outlet' && body.preview === true && body.tenantId === 't2'));
assert.ok(document.querySelector('[data-testid="add-outlet-submit"]').disabled, 'no name yet: disabled');
assert.match(document.querySelector('[data-testid="outlet-stock-note"]').textContent, /Stock starts at 0 here: items that track stock show sold out until you count them in Inventory/);
type(document.querySelector('[data-testid="outlet-name"]'), 'Jurong East');
type(document.querySelector('[data-testid="outlet-address"]'), 'JEM, #B1-12');
await wait(30);
assert.match(document.querySelector('[data-testid="add-outlet-submit"]').textContent, /Add Jurong East · S\$59\.33 today/);
globalThis.addAnswer = async () => {
  const error = { message: 'Edge Function returned a non-2xx status code', context: { json: async () => ({ error: 'payment_failed' }) } };
  return { data: null, error };
};
click(document.querySelector('[data-testid="add-outlet-submit"]'));
await until(() => document.querySelector('[data-testid="add-outlet-error"]'), 'the refusal');
assert.match(document.querySelector('[data-testid="add-outlet-error"]').textContent, /declined\. Nothing was charged and no outlet was added/);
const first = globalThis.calls.filter(([kind, name, body]) => kind === 'fn' && name === 'add-outlet' && !body.preview);
assert.equal(first.length, 1);
assert.deepEqual({ ...first[0][2], requestId: undefined }, { tenantId: 't2', name: 'Jurong East', address: 'JEM, #B1-12', copyMenuFrom: 't2', requestId: undefined });
assert.match(first[0][2].requestId, /^outlet-[A-Za-z0-9-]{8,}$/);
assert.equal(document.querySelector('[data-testid="outlet-name"]').value, 'Jurong East', 'the form is kept');
ok('Add outlet: Stripe’s price (today, next bill), then add-outlet with the name, address and this outlet’s menu; a decline says so and keeps the form');

// After a refusal the next press is a new request (Stripe would repeat the refusal for the same
// one); after no answer (offline) the next press repeats the request, so nothing is added or
// charged twice. An empty menu sends no outlet to copy.
click(document.querySelector('[data-menu="empty"]'));
await wait(20);
assert.equal(document.querySelector('[data-testid="outlet-stock-note"]'), null, 'an empty menu: no stock note');
globalThis.addAnswer = async () => ({ data: null, error: { message: 'Failed to send a request to the Edge Function' } });
click(document.querySelector('[data-testid="add-outlet-submit"]'));
await until(() => /offline/.test(document.querySelector('[data-testid="add-outlet-error"]')?.textContent || ''), 'the offline note');
globalThis.addAnswer = async (body) => ({ data: { outlet: { id: 't4', outletName: body.name, created: true }, charged: 59.33, extraOutlets: 2 }, error: null });
click(document.querySelector('[data-testid="add-outlet-submit"]'));
await until(() => globalThis.calls.some(([kind]) => kind === 'toast.success'), 'added');
const sends = globalThis.calls.filter(([kind, name, body]) => kind === 'fn' && name === 'add-outlet' && !body.preview);
assert.equal(sends.length, 3);
assert.notEqual(sends[1][2].requestId, sends[0][2].requestId, 'after a decline: a new request');
assert.equal(sends[2][2].requestId, sends[1][2].requestId, 'after no answer: the same request');
assert.equal(sends[2][2].copyMenuFrom, null);
const toast = globalThis.calls.find(([kind]) => kind === 'toast.success');
assert.match(toast[1], /Jurong East is added/);
assert.match(toast[2].description, /S\$59\.33 was charged/);
root.unmount();
ok('a new request after a refusal, the same after no answer (never added or charged twice); an empty menu copies nothing; added: says so and what was charged');

// 4. Starter: the Growth/Professional note, See plans.
root = await show({ ...pro, plan: 'starter', count: 1, max: 1, canAdd: false, outlets: rows.slice(0, 1) });
click(document.querySelector('[data-testid="outlet-switch"]'));
await until(() => document.querySelector('[data-testid="outlets-upgrade"]'), 'upgrade note');
assert.equal(document.querySelector('[data-testid="add-outlet"]'), null);
assert.match(text(), /More outlets come with Growth and Professional/);
assert.match(text(), /Growth: up to 3 outlets, S\$59 a month for each extra one\. Professional: up to 10, S\$89 a month/);
const seePlans = [...document.querySelectorAll('button')].find((b) => b.textContent === 'See plans');
click(seePlans);
await wait(20);
assert.ok(globalThis.calls.some(([kind]) => kind === 'seePlans'));
root.unmount();
ok('Starter: no Add outlet; Growth and Professional’s outlet prices, and See plans');

// 5. A full Growth main with outlets: changes plan by WhatsApp.
root = await show({ ...pro, plan: 'growth', count: 3, max: 3, canAdd: false, outlets: [...rows, { ...rows[1], id: 't4', outletName: 'Jurong East' }] });
click(document.querySelector('[data-testid="outlet-switch"]'));
await until(() => document.querySelector('[data-testid="outlets-upgrade"]'), 'upgrade note');
assert.match(text(), /Growth includes up to 3 outlets/);
assert.ok(document.querySelector('[data-testid="outlets-whatsapp"]'), 'by WhatsApp');
root.unmount();
ok('a full Growth main with outlets: its plan changes by WhatsApp');

// 6. The plan window's case; lib/outlets.js.
assert.equal(mod.outletPlanCase({ main_tenant_id: 't2' }, null), 'outlet');
assert.equal(mod.outletPlanCase({ main_tenant_id: null }, { count: 3 }), 'main');
assert.equal(mod.outletPlanCase({ main_tenant_id: null }, { count: 1 }), null);
assert.equal(mod.sgd(89), 'S$89');
assert.equal(mod.sgd(59.333), 'S$59.33');
assert.equal(mod.outletLabel({ main: true }), 'Main outlet');
assert.equal(mod.outletLabel({ outletName: 'Bugis', main: true }), 'Bugis');
assert.equal(mod.showsOutlets({ count: 1, gate: false }), false);
assert.equal(mod.showsOutlets({ count: 2, gate: false }), true);
assert.match(mod.outletError({ code: 'outlet_limit' }), /all in use/);
assert.match(mod.outletError('nonsense'), /Something went wrong/);
ok('the plan window: an outlet points to its main; a main with outlets goes by WhatsApp; labels, prices and refusal wording');

// 7. Settings › Outlets.
async function showSettings(info, here) {
  document.body.innerHTML = '<div id="root"></div>';
  globalThis.outletInfo = info;
  globalThis.calls = [];
  globalThis.tenantState = { tenantId: here, tenant: { ...tenant, id: here }, isOwner: true };
  const root = createRoot(document.getElementById('root'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root.render(React.createElement(QueryClientProvider, { client }, React.createElement(mod.OutletsSettings, { tenantId: here })));
  await until(() => document.querySelector('[data-testid="outlets-settings"]'), 'the outlets card');
  return root;
}
const buttonIn = (el, label) => [...el.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
root = await showSettings(pro, 't2');
const [mainRow, extraRow] = document.querySelectorAll('[data-testid="outlet-row"]');
assert.equal(mainRow.dataset.outlet, 't2');
assert.match(mainRow.textContent, /Main outlet/);
assert.match(mainRow.textContent, /You’re here/);
assert.equal(mainRow.querySelector('[data-testid="remove-outlet"]'), null, 'the main outlet isn’t removed');
assert.match(extraRow.textContent, /S\$89\/mo/);
// Rename: the outlet's name, its address and the name on its store page (other settings kept).
const [nameInput, addressInput] = extraRow.querySelectorAll('input');
type(nameInput, '  Tampines   Hub ');
type(addressInput, '1 Tampines Walk, #01-23');
await wait(20);
click(buttonIn(extraRow, 'Save'));
await until(() => globalThis.calls.some(([kind]) => kind === 'update'), 'the rename');
const rename = globalThis.calls.find(([kind]) => kind === 'update');
assert.deepEqual(rename.slice(1), ['tenants', { outlet_name: 'Tampines Hub', address: '1 Tampines Walk, #01-23', settings: { theme: 'warm', branch_name: 'Tampines Hub' } }, 'id', 't3']);
// Remove another outlet: remove-outlet, and the list is read again; the app stays where it is.
globalThis.calls = [];
click(extraRow.querySelector('[data-testid="remove-outlet"]'));
await until(() => document.querySelector('[data-testid="confirm-remove-outlet"]'), 'the confirmation');
assert.match(text(), /Remove Tampines\?/);
assert.match(text(), /Your bill goes down by S\$89\/mo from the next one, with credit for the days left/);
click(document.querySelector('[data-testid="confirm-remove-outlet"]'));
await until(() => globalThis.calls.some(([kind]) => kind === 'toast.success'), 'removed');
assert.ok(globalThis.calls.some(([kind, name, body]) => kind === 'fn' && name === 'remove-outlet' && body.outletId === 't3'));
assert.match(globalThis.calls.find(([kind]) => kind === 'toast.success')[1], /Tampines is removed/);
assert.equal(globalThis.calls.some(([kind, table]) => kind === 'update' && table === 'app_users'), false);
root.unmount();
// Remove the outlet on screen: the app opens on the main outlet (the sign-in's copy too).
root = await showSettings(pro, 't3');
click(document.querySelector('[data-outlet="t3"] [data-testid="remove-outlet"]'));
await until(() => document.querySelector('[data-testid="confirm-remove-outlet"]'), 'the confirmation');
click(document.querySelector('[data-testid="confirm-remove-outlet"]'));
await until(() => globalThis.calls.some(([kind]) => kind === 'updateAppUser'), 'the switch to the main outlet');
assert.deepEqual(globalThis.calls.find(([kind, table]) => kind === 'update' && table === 'app_users').slice(2), [{ tenant_id: 't2' }, 'email', 'owner@example.com']);
assert.deepEqual(globalThis.calls.find(([kind]) => kind === 'updateAppUser')[1], { tenant_id: 't2' });
root.unmount();
// A shop without outlets (and not allowed to add one) has no Outlets card.
document.body.innerHTML = '<div id="root"></div>';
globalThis.outletInfo = { ...pro, count: 1, gate: false, outlets: rows.slice(0, 1) };
globalThis.tenantState = { tenantId: 't2', tenant, isOwner: true };
root = createRoot(document.getElementById('root'));
root.render(React.createElement(QueryClientProvider, { client: new QueryClient() }, React.createElement(mod.OutletsSettings, { tenantId: 't2' })));
await wait(80);
assert.equal(document.querySelector('[data-testid="outlets-settings"]'), null);
root.unmount();
ok('Settings › Outlets: rename saves the store page’s name too; remove goes through remove-outlet; removing the outlet on screen opens the main one');

console.log(`outlets.dom: ${passed} passed`);
process.exit(0);
