// The account panel (AccountProfileModal) for an account without a shop (Alvin, 5 Nov 2026):
// after Cafetelier was removed, his panel read "Starter Plan · Unknown". Without a shop it now
// says so and offers to open one; with a shop it shows the shop's plan, and guesses none while
// the plan is loading.
// Run: node verification/account-panel.dom.mjs   (jsdom installed in /tmp/sellio-verification)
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

const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-account-panel-'));
const local = path.join(process.cwd(), '.account-panel-modal.mjs');
const mocks = {
  tenant: 'export const useTenant = () => globalThis.tenantState;',
  subscription: 'export const useSubscription = () => globalThis.subscriptionState;',
  clients: [
    'const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => ({ data: null }) };',
    'export const getSupabase = async () => ({ from: () => query, rpc: async (name, args) => (globalThis.rpcHandler ? globalThis.rpcHandler(name, args) : { data: null, error: { code: "PGRST202", message: "Could not find the function" } }), auth: { getUser: async () => ({ data: {} }), signOut: async (o) => { globalThis.calls?.push("signOut:" + (o && o.scope)); return { error: null }; } } });',
    "export const SUPABASE_URL = 'https://project.example.invalid';",
  ].join('\n'),
  profile: 'export const cookieUtils = { clear() {} }; export const useAppUser = () => ({});',
  toast: 'export const toast = { error() {}, success() {} };',
  push: "export const pushStatus = async () => globalThis.pushState || 'unavailable'; export const askAndroid = async () => false; export const ask = askAndroid;",
  ble: 'export const BluetoothLe = { openAppSettings: async () => { globalThis.settingsOpened = (globalThis.settingsOpened || 0) + 1; } };',
};
const plugin = { name: 'account-panel-fixtures', setup(builder) {
  for (const [filter, key] of [[/TenantContext$/, 'tenant'], [/useSubscription$/, 'subscription'], [/supabaseClient$/, 'clients'],
    [/AppUserContext$/, 'profile'], [/^sonner$/, 'toast'], [/pushNotifications$/, 'push'], [/^@capacitor-community\/bluetooth-le$/, 'ble']]) {
    builder.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
  }
  builder.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({ loader: 'js', contents: mocks[args.path] }));
} };

let passes = 0;
const passed = name => { passes++; console.log('PASS ' + name); };

try {
  await build({ entryPoints: ['src/components/profile/AccountProfileModal.jsx'], outfile: path.join(tmp, 'modal.mjs'), bundle: true,
    packages: 'external', format: 'esm', platform: 'node', alias: { '@': path.join(process.cwd(), 'src') }, plugins: [plugin], logLevel: 'silent' });
  await copyFile(path.join(tmp, 'modal.mjs'), local);
  const { default: AccountProfileModal } = await import(pathToFileURL(local));

  const user = { id: 'u-1', email: 'alvin@example.com', full_name: 'Alvin' };
  let lastPanel = null; // what the last panel showed: { text, payLink, buttons }
  async function panel() {
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(React.createElement(MemoryRouter, null,
        React.createElement(AccountProfileModal, { open: true, onClose() {}, user, subscription: null })));
    });
    const text = document.body.textContent;
    const pay = document.body.querySelector('a[href^="https://invoice.stripe.com/"]');
    lastPanel = { text, payLink: pay ? { target: pay.getAttribute('target') } : null,
      buttons: [...document.body.querySelectorAll('button')].map((b) => b.textContent.trim()) };
    await act(async () => root.unmount());
    host.remove();
    return text;
  }

  // No shop: memberships read, none active (the shop was removed, or this login's access ended).
  globalThis.tenantState = { tenantId: 'shop-gone', isOwner: false, tenant: null, noStore: true, isLoading: false };
  globalThis.subscriptionState = { subscription: null, tier: 'starter' };
  let text = await panel();
  assert.match(text, /No shop on this account/);
  assert.match(text, /Open a shop/);
  assert.doesNotMatch(text, /Starter Plan|Unknown|Subscription/);
  globalThis.tenantState = { tenantId: null, isOwner: false, tenant: null, noStore: false, isLoading: false };
  text = await panel();
  assert.match(text, /No shop on this account/);
  assert.doesNotMatch(text, /Starter Plan|Unknown/);
  passed('No shop: "No shop on this account" and Open a shop, never "Starter Plan · Unknown"');

  // A shop whose plan is still loading: no plan name is guessed.
  globalThis.tenantState = { tenantId: 'shop-1', isOwner: true, tenant: { id: 'shop-1', name: 'Kopi', seller_type: 'merchant' }, noStore: false, isLoading: false };
  globalThis.subscriptionState = { subscription: undefined, tier: 'starter' };
  text = await panel();
  assert.match(text, /Loading plan…/);
  assert.doesNotMatch(text, /Starter Plan|Unknown|No shop/);

  // A shop on Pro: its plan and status, as before.
  globalThis.subscriptionState = { subscription: { tier: 'pro', status: 'active', billing_cycle: 'monthly' }, tier: 'pro' };
  text = await panel();
  assert.match(text, /Professional Plan · Active/);
  assert.match(text, /Subscription/);
  assert.doesNotMatch(text, /No shop|Unknown/);

  // A personal shop (free, no subscription row).
  globalThis.tenantState = { ...globalThis.tenantState, tenant: { id: 'shop-1', name: 'Kopi', seller_type: 'individual' } };
  globalThis.subscriptionState = { subscription: null, tier: 'starter' };
  text = await panel();
  assert.match(text, /Personal Seller \(free\) · Free/);
  passed('A shop: its plan (Professional Plan · Active, Personal Seller (free)), and none guessed while loading');

  // The owner's plan buttons in Sellio's apps (Android 9 Nov 2026, iPhone 10 Nov 2026): as on the
  // website, with Stripe's invoice page handed to the phone (no new window).
  globalThis.tenantState = { tenantId: 'shop-1', isOwner: true, tenant: { id: 'shop-1', name: 'Kopi', seller_type: 'merchant' }, noStore: false, isLoading: false };
  win.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
  globalThis.subscriptionState = { subscription: { tier: 'starter', status: 'active', billing_cycle: 'monthly', stripe_customer_id: 'cus_fixture' }, tier: 'starter' };
  await panel();
  assert.ok(lastPanel.buttons.includes('Upgrade Plan'), 'Upgrade Plan in the Android app');
  assert.ok(lastPanel.buttons.includes('Manage Billing'));
  assert.doesNotMatch(lastPanel.text, /Plans are managed on the Sellio website/);
  globalThis.subscriptionState = { subscription: { tier: 'starter', status: 'past_due', billing_cycle: 'monthly', stripe_customer_id: 'cus_fixture',
    invoice_hosted_url: 'https://invoice.stripe.com/i/fixture', invoice_amount_due_minor: 3900, invoice_currency: 'SGD' }, tier: 'starter' };
  await panel();
  assert.ok(lastPanel.payLink, 'Pay outstanding invoice in the Android app');
  assert.equal(lastPanel.payLink.target, null, 'handed to the phone, not a new window');
  win.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' };
  await panel();
  assert.ok(lastPanel.payLink, 'Pay outstanding invoice in the iPhone app too');
  assert.equal(lastPanel.payLink.target, null, 'handed to the phone');
  assert.ok(lastPanel.buttons.includes('Manage Billing'));
  assert.doesNotMatch(lastPanel.text, /Plans are managed on the Sellio website/);
  const overdue = globalThis.subscriptionState;
  globalThis.subscriptionState = { subscription: { tier: 'starter', status: 'active', billing_cycle: 'monthly', stripe_customer_id: 'cus_fixture' }, tier: 'starter' };
  await panel();
  assert.ok(lastPanel.buttons.includes('Upgrade Plan'), 'Upgrade Plan in the iPhone app');
  globalThis.subscriptionState = overdue;
  delete win.Capacitor;
  await panel();
  assert.equal(lastPanel.payLink?.target, '_blank', 'a browser: a new tab');
  passed("The owner's plan buttons: in both apps as on the website (Stripe opens in the phone's browser)");

  // A free home shop's owner (Alvin, 9 Nov 2026): a business plan from here, free for 7 days if
  // the shop hasn't had its trial. A home shop that went back to free keeps its ended plan's record.
  win.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
  globalThis.tenantState = { tenantId: 'shop-1', isOwner: true, tenant: { id: 'shop-1', name: 'Mei', seller_type: 'individual', has_used_trial: false }, noStore: false, isLoading: false };
  globalThis.subscriptionState = { subscription: null, tier: 'starter' };
  await panel();
  assert.match(lastPanel.text, /Personal Seller \(free\) · Free/);
  assert.ok(lastPanel.buttons.includes('Upgrade to Business'), 'Upgrade to Business (Alvin, 10 Nov 2026)');
  globalThis.tenantState = { ...globalThis.tenantState, tenant: { ...globalThis.tenantState.tenant, has_used_trial: true } };
  globalThis.subscriptionState = { subscription: { tier: 'growth', status: 'cancelled', billing_cycle: 'monthly', stripe_customer_id: 'cus_fixture' }, tier: 'growth' };
  await panel();
  assert.match(lastPanel.text, /Personal Seller \(free\) · Free/, 'back on the free plan, whatever its old plan says');
  assert.ok(lastPanel.buttons.includes('Upgrade to Business'), 'trial used: the same Upgrade to Business');
  assert.equal(lastPanel.buttons.includes('Upgrade Plan'), false);
  delete win.Capacitor;
  passed("A free home shop's owner: Upgrade to Business (trial or not)");

  // Phone alerts off for Sellio in Android's settings (UX state 7, 14 Nov 2026): the row says
  // what that means and opens Sellio's page in Settings; checked again on coming back.
  win.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
  globalThis.tenantState = { tenantId: 'shop-1', isOwner: true, tenant: { id: 'shop-1', name: 'Kopi', seller_type: 'merchant' }, noStore: false, isLoading: false };
  globalThis.subscriptionState = { subscription: { tier: 'starter', status: 'active', billing_cycle: 'monthly' }, tier: 'starter' };
  globalThis.pushState = 'blocked';
  globalThis.settingsOpened = 0;
  {
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(React.createElement(MemoryRouter, null,
        React.createElement(AccountProfileModal, { open: true, onClose() {}, user, subscription: null })));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
    assert.match(document.body.textContent, /Phone alerts/);
    assert.match(document.body.textContent, /Off for Sellio on this phone, so new orders won’t ring here\./);
    const open = document.body.querySelector('[data-testid="alerts-open-settings"]');
    assert.ok(open, 'Open Settings in the row');
    assert.equal(open.textContent.trim(), 'Open Settings');
    await act(async () => { open.click(); await new Promise((resolve) => setTimeout(resolve, 20)); });
    assert.equal(globalThis.settingsOpened, 1, "Sellio's page in the phone's Settings");
    // Allowed there; Sellio comes back to the front.
    globalThis.pushState = 'on';
    await act(async () => { document.dispatchEvent(new win.Event('visibilitychange')); await new Promise((resolve) => setTimeout(resolve, 30)); });
    assert.match(document.body.textContent, /On for this phone/);
    assert.equal(document.body.querySelector('[data-testid="alerts-open-settings"]'), null);
    await act(async () => root.unmount());
    host.remove();
  }
  globalThis.pushState = 'off';
  await panel();
  assert.ok(lastPanel.buttons.includes('Turn on'), 'still askable: Turn on, as before');
  assert.equal(lastPanel.buttons.includes('Open Settings'), false);
  delete globalThis.pushState;
  delete win.Capacitor;
  passed('Phone alerts off for Sellio: Open Settings in the row, and the row follows on coming back');

  // Sign Out (Alvin, 16 Nov 2026: Me › Profile › Sign Out left Xie Lao Ma and Perfect Five signed
  // in, because it cleared only Sellio's own record and the sign-in page took them straight back
  // in): it ends this phone's Supabase sign-in first, then clears Sellio's record.
  {
    globalThis.calls = [];
    const errors = console.error;
    console.error = (...args) => { if (!/Not implemented: navigation/.test(String(args[0]?.message || args[0]))) errors(...args); };
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(React.createElement(MemoryRouter, null,
        React.createElement(AccountProfileModal, { open: true, onClose() {}, user, subscription: null,
          clearAppUser: () => globalThis.calls.push('clearAppUser') })));
    });
    // Me's Sign out (Alvin, 30 Nov 2026: the panel's is the same as Me's), and Delete account under
    // it in red, underlined.
    const signOut = [...document.body.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Sign out');
    assert.ok(signOut, 'Sign out in the panel');
    assert.match(signOut.className, /h-12 rounded-2xl bg-white border border-slate-100 text-\[15px\] font-semibold text-rose-600/, "Me's Sign out button");
    const remove = [...document.body.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Delete account');
    assert.ok(remove, 'Delete account in the panel');
    assert.match(remove.className, /text-rose-600 underline/, 'Delete account in red, underlined');
    await act(async () => { signOut.click(); await new Promise((resolve) => setTimeout(resolve, 20)); });
    assert.deepEqual(globalThis.calls, ['signOut:local', 'clearAppUser'], "this phone's sign-in ended first, then Sellio's record");
    assert.equal(signOut.disabled, true, 'one tap: the button waits');
    await act(async () => root.unmount());
    host.remove();
    console.error = errors;
    delete globalThis.calls;
  }
  passed("Sign Out ends this phone's sign-in, so the sign-in page can't take the person back in");

  // Offers & news (Admin → Announcements, 17 Dec 2026): on unless turned off; turning it off here
  // saves at once; a failed save puts the switch back. Not shown while the database can't say.
  {
    globalThis.tenantState = { tenantId: null, isOwner: false, tenant: null, noStore: true, isLoading: false };
    globalThis.subscriptionState = { subscription: null, tier: 'starter' };
    const open = async () => {
      const host = document.createElement('div'); document.body.appendChild(host);
      const root = createRoot(host);
      await act(async () => {
        root.render(React.createElement(MemoryRouter, null,
          React.createElement(AccountProfileModal, { open: true, onClose() {}, user, subscription: null })));
      });
      await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
      return { host, root, row: () => document.body.querySelector('[data-testid="offers-row"]') };
    };
    const close = async ({ host, root }) => { await act(async () => root.unmount()); host.remove(); };

    delete globalThis.rpcHandler;
    let view = await open();
    assert.equal(view.row(), null, 'no row while the database has no Offers & news');
    await close(view);

    const asked = [];
    let saveFails = false;
    globalThis.rpcHandler = async (name, args) => {
      asked.push([name, args]);
      if (name === 'my_offers') return { data: true, error: null };
      if (name === 'set_my_offers') return saveFails ? { data: null, error: { message: 'offline' } } : { data: args.p_on, error: null };
      return { data: null, error: null };
    };
    view = await open();
    assert.ok(view.row(), 'the row once the setting has loaded');
    assert.match(view.row().textContent, /Offers & news/);
    assert.match(view.row().textContent, /Deals, new shops and Sellio news\. At most one every 3 days\./);
    const toggle = () => view.row().querySelector('button[role="switch"]');
    assert.equal(toggle().getAttribute('aria-checked'), 'true', 'on');
    await act(async () => { toggle().click(); await new Promise((resolve) => setTimeout(resolve, 20)); });
    assert.deepEqual(asked.at(-1), ['set_my_offers', { p_on: false }], 'saved off at once');
    assert.equal(toggle().getAttribute('aria-checked'), 'false');
    saveFails = true;
    await act(async () => { toggle().click(); await new Promise((resolve) => setTimeout(resolve, 20)); });
    assert.deepEqual(asked.at(-1), ['set_my_offers', { p_on: true }]);
    assert.equal(toggle().getAttribute('aria-checked'), 'false', 'a failed save puts it back');
    await close(view);
    delete globalThis.rpcHandler;
  }
  passed('Offers & news: on until turned off, saved at once, put back if the save fails, hidden until the database has it');

  console.log(passes + ' account-panel checks passed');
} finally {
  await rm(local, { force: true });
  await rm(tmp, { recursive: true, force: true });
  dom.window.close();
}
