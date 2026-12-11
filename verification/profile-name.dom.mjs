// Saving your name in the account panel (Alvin, 11 Dec 2026: "When I tried to update my profile,
// it was not saved"). The name was saved, but Me and the panel kept showing the one this phone
// remembered from signing in, so it looked unsaved. Now:
//  - Save writes the name (trimmed) and the app shows it at once (updateAppUser), "Profile saved";
//  - an empty name isn't saved ("Please enter your name.");
//  - a save that changed no row says it couldn't save, and the app keeps the old name;
//  - opening the panel shows the name as saved, even when this phone remembered an older one.
// Run: node verification/profile-name.dom.mjs   (jsdom installed in /tmp/sellio-verification)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, rm, copyFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire('/tmp/sellio-verification/package.json');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/explore/me', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'DocumentFragment', 'Node', 'Event',
  'MouseEvent', 'MutationObserver', 'sessionStorage', 'localStorage', 'navigator', 'getComputedStyle']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = win.requestAnimationFrame.bind(win);
globalThis.cancelAnimationFrame = win.cancelAnimationFrame.bind(win);
const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { MemoryRouter } = await import('react-router-dom');
const act = React.act;

const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-profile-name-'));
const local = path.join(process.cwd(), '.profile-name-modal.mjs');
// app_users as the database has it, and every call the panel makes to it
globalThis.db = { row: null, updateRows: null };
globalThis.calls = [];
const mocks = {
  tenant: "export const useTenant = () => ({ tenantId: 'shop-1', isOwner: true, tenant: { id: 'shop-1', name: \"Kopi's Yard\", seller_type: 'merchant' }, noStore: false, isLoading: false });",
  subscription: "export const useSubscription = () => ({ subscription: { tier: 'pro', status: 'trial', billing_cycle: 'monthly' }, tier: 'pro' });",
  clients: [
    'function appUsers() {',
    '  const q = { action: "select", patch: null, filters: [] };',
    '  const chain = {',
    '    select(cols) { if (q.action === "update") { q.returning = cols; return chain.run(); } q.cols = cols; return chain; },',
    '    update(patch) { q.action = "update"; q.patch = patch; return chain; },',
    '    eq(col, val) { q.filters.push([col, val]); return chain; },',
    '    maybeSingle: async () => { globalThis.calls.push({ read: q.cols, filters: q.filters }); return { data: globalThis.db.row }; },',
    '    async run() {',
    '      globalThis.calls.push({ update: q.patch, filters: q.filters, returning: q.returning });',
    '      const rows = globalThis.db.updateRows ?? [{ id: q.filters[0]?.[1] }];',
    '      if (rows.length && globalThis.db.row) Object.assign(globalThis.db.row, q.patch);',
    '      return { data: rows, error: null };',
    '    },',
    '  };',
    '  return chain;',
    '}',
    'export const getSupabase = async () => ({ from: () => appUsers(), auth: { getUser: async () => ({ data: {} }) } });',
    "export const SUPABASE_URL = 'https://project.example.invalid';",
  ].join('\n'),
  profile: 'export const cookieUtils = { clear() {} }; export const useAppUser = () => ({ updateAppUser: (u) => globalThis.calls.push({ appUser: u }) });',
  toast: 'export const toast = { error: (m) => globalThis.calls.push({ toast: "error", m }), success: (m) => globalThis.calls.push({ toast: "success", m }) };',
  push: "export const pushStatus = async () => 'unavailable'; export const askAndroid = async () => false; export const ask = askAndroid;",
  ble: 'export const BluetoothLe = { openAppSettings: async () => {} };',
};
const plugin = { name: 'profile-name-fixtures', setup(builder) {
  for (const [filter, key] of [[/TenantContext$/, 'tenant'], [/useSubscription$/, 'subscription'], [/supabaseClient$/, 'clients'],
    [/AppUserContext$/, 'profile'], [/^sonner$/, 'toast'], [/pushNotifications$/, 'push'], [/^@capacitor-community\/bluetooth-le$/, 'ble']]) {
    builder.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
  }
  builder.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'js', contents: mocks[args.path] }));
} };

let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

try {
  await build({ entryPoints: ['src/components/profile/AccountProfileModal.jsx'], outfile: path.join(tmp, 'modal.mjs'), bundle: true,
    packages: 'external', format: 'esm', platform: 'node', alias: { '@': path.join(process.cwd(), 'src') }, plugins: [plugin], logLevel: 'silent' });
  await copyFile(path.join(tmp, 'modal.mjs'), local);
  const { default: AccountProfileModal } = await import(pathToFileURL(local));

  // The panel, open, for the account this phone remembers (`user`); returns its name box
  async function open(user) {
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(React.createElement(MemoryRouter, null,
        React.createElement(AccountProfileModal, { open: true, onClose() {}, user, subscription: null })));
    });
    await settle();
    const input = document.body.querySelector('input[placeholder="Your name"]');
    assert.ok(input, 'the name box');
    const close = async () => { await act(async () => root.unmount()); host.remove(); };
    return { input, close };
  }
  const type = async (input, value) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new win.Event('input', { bubbles: true }));
    });
  };
  const save = async () => {
    const button = [...document.body.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save Profile');
    assert.ok(button, 'Save Profile');
    await act(async () => { button.click(); });
    await settle();
  };
  const user = { id: 'au-1', email: 'summer@example.com', full_name: 'Genevieve Chrishna' };

  // 1. Opening: this phone remembers the old name, the database has the one saved since
  globalThis.db = { row: { full_name: 'Summerry', phone: '', email_notifications: true, order_alerts: true }, updateRows: null };
  globalThis.calls = [];
  let panel = await open(user);
  assert.equal(panel.input.value, 'Summerry', 'the name as saved');
  assert.ok(globalThis.calls.some((c) => c.read && /full_name/.test(c.read)), 'the panel reads the saved name');
  assert.deepEqual(globalThis.calls.filter((c) => c.appUser), [{ appUser: { full_name: 'Summerry' } }], 'and the app learns it');
  await panel.close();
  passed('Opening the panel shows the name as saved, even when this phone remembered an older one');

  // 2. Saving a new name: written trimmed, to this account's row, shown at once
  globalThis.db = { row: { full_name: 'Genevieve Chrishna', phone: '', email_notifications: true, order_alerts: true }, updateRows: null };
  panel = await open(user);
  globalThis.calls = [];
  await type(panel.input, '  Kopi Yard Owner  ');
  await save();
  assert.deepEqual(globalThis.calls.filter((c) => c.update), [{ update: { full_name: 'Kopi Yard Owner' }, filters: [['id', 'au-1']], returning: 'id' }]);
  assert.deepEqual(globalThis.calls.filter((c) => c.appUser), [{ appUser: { full_name: 'Kopi Yard Owner' } }], 'Me and the panel show it at once');
  assert.deepEqual(globalThis.calls.filter((c) => c.toast), [{ toast: 'success', m: 'Profile saved' }]);
  assert.equal(panel.input.value, 'Kopi Yard Owner');
  assert.equal(globalThis.db.row.full_name, 'Kopi Yard Owner', 'saved');
  await panel.close();
  passed('Save writes the name (trimmed) to this account, says "Profile saved", and the app shows it at once');

  // 3. An empty name isn't saved
  panel = await open({ ...user, full_name: 'Kopi Yard Owner' });
  globalThis.calls = [];
  await type(panel.input, '   ');
  await save();
  assert.deepEqual(globalThis.calls.filter((c) => c.update || c.appUser), [], 'nothing written');
  assert.deepEqual(globalThis.calls.filter((c) => c.toast), [{ toast: 'error', m: 'Please enter your name.' }]);
  await panel.close();
  passed('An empty name isn\'t saved: "Please enter your name."');

  // 4. A save that changed no row isn't reported as saved
  globalThis.db = { row: { full_name: 'Kopi Yard Owner', phone: '', email_notifications: true, order_alerts: true }, updateRows: [] };
  panel = await open({ ...user, full_name: 'Kopi Yard Owner' });
  globalThis.calls = [];
  await type(panel.input, 'Someone Else');
  await save();
  assert.deepEqual(globalThis.calls.filter((c) => c.appUser), [], 'the app keeps the old name');
  const toasts = globalThis.calls.filter((c) => c.toast);
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].toast, 'error');
  assert.equal(toasts[0].m, 'Couldn’t save your profile');
  await panel.close();
  passed('A save that changed nothing says "Couldn’t save your profile", never "Profile saved"');

  console.log(passes + ' profile-name checks passed');
} finally {
  await rm(local, { force: true });
  await rm(tmp, { recursive: true, force: true });
  dom.window.close();
}
