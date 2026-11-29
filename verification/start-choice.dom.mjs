// An account without a shop picks what to do: Sell from home, Run my business or Explore and buy
// (Alvin, 29 Nov 2026). Explore and buy is kept for the account, so buyers carry on buying and open
// a store later from "My account"; until an account picks it, each sign-in and each visit asks
// again. Covers: the start page after signing in (the choices; a paid business plan waiting goes
// to its setup), Explore and buy kept per account (another account on the same phone is still
// asked) and on the account itself (app_users.explore_chosen_at), so another phone or computer
// goes straight to Explore too, a sign-in that goes back to the page that asked for it (that visit only), and Explore's
// home sending a signed-in account without a shop that hasn't picked to the choices, while links
// into Explore, shop owners and people not signed in are left as they are.
// Run: node verification/start-choice.dom.mjs   (jsdom installed in /tmp/sellio-verification)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, rm, copyFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire('/tmp/sellio-verification/package.json');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/explore', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'DocumentFragment', 'Node', 'Event',
  'CustomEvent', 'KeyboardEvent', 'FocusEvent', 'NodeFilter', 'MouseEvent', 'MutationObserver', 'sessionStorage', 'localStorage', 'navigator', 'getComputedStyle', 'history', 'location']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = win.requestAnimationFrame.bind(win);
globalThis.cancelAnimationFrame = win.cancelAnimationFrame.bind(win);
win.scrollTo = () => {};
win.matchMedia = win.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { MemoryRouter, Routes, Route, useLocation } = await import('react-router-dom');
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
const act = React.act;
const h = React.createElement;

const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-start-choice-'));
const local = path.join(process.cwd(), '.start-choice-bundle.mjs');
// Also the bottom bar's TAB_LOGO (Layout reads it, 30 Nov 2026).
const nothing = 'export default function Nothing() { return null; } export const TAB_LOGO = "";';
const mocks = {
  tenant: [
    "import React from 'react';",
    'const TenantContext = React.createContext(null);',
    'export default TenantContext;',
    'export const useTenant = () => globalThis.tenantState;',
    'export function TenantProvider({ children }) { const state = globalThis.tenantState; return React.createElement(TenantContext.Provider, { value: state }, children(state)); }',
  ].join('\n'),
  passthrough: 'export function ThemeProvider({ children }) { return children; } export function NotificationProvider({ children }) { return children; }',
  appUser: 'export const useAppUser = () => globalThis.appUserState;',
  refresh: 'export const useAppRefreshHandler = () => {};',
  chat: 'export const useChatUnread = () => ({ buying: 0, selling: 0, by_tenant: {}, archived: {} });',
  sell: 'export function SellProvider({ children }) { return children; } export const useSell = () => ({ openSell() {} });',
  clients: [
    'globalThis.supabaseCalls = [];',
    'const query = { select() { return query; }, eq(c, v) { globalThis.supabaseCalls.push(["eq", c, v]); return query; }, in() { return query; }, not() { return query; }, order() { return query; }, limit() { return query; }, update(v) { globalThis.supabaseCalls.push(["update", v]); return query; }, maybeSingle: async () => ({ data: null, error: null }), then(r) { return Promise.resolve({ data: [], error: null }).then(r); } };',
    'export const getSupabase = async () => ({ from: (t) => { globalThis.supabaseCalls.push(["from", t]); return query; }, rpc: async () => ({ data: null, error: null }), auth: { getSession: async () => ({ data: { session: null } }), signOut: async () => ({}) }, channel() { const c = { on() { return c; }, subscribe() { return c; } }; return c; }, removeChannel() {} });',
    "export const SUPABASE_URL = 'https://project.example.invalid';",
  ].join('\n'),
  billing: 'export const reconcileBilling = async () => null; export const openBillingPortal = async () => false; export const formatBillingAmount = () => "";',
  pwa: 'export const installPromptSeen = () => true; export const offerInstall = () => {}; export const OFFER_INSTALL_EVENT = "sellio:offer-install"; export const isAndroid = () => false; export const isIOS = () => false;',
  push: 'export const offerPushAlerts = () => {};',
  files: 'export const inAppFiles = () => false; export const clearExpiredFiles = () => {};',
  device: 'export const rememberThisPhone = () => {};',
  toast: 'export const toast = Object.assign(() => {}, { error() {}, success() {}, info() {}, message() {} }); export const Toaster = () => null;',
  nothing,
};
const routes = [
  [/components\/tenant\/TenantContext$/, 'tenant'],
  [/components\/theme\/ThemeProvider$|components\/notifications\/NotificationProvider$/, 'passthrough'],
  [/lib\/AppUserContext$/, 'appUser'], [/lib\/AppRefreshContext$/, 'refresh'], [/lib\/chat$/, 'chat'], [/lib\/sell$/, 'sell'],
  [/lib\/supabaseClient$/, 'clients'], [/lib\/billing$/, 'billing'], [/lib\/pwaInstall$/, 'pwa'], [/lib\/pushOffer$/, 'push'],
  [/lib\/appFiles$/, 'files'], [/lib\/deviceKey$/, 'device'], [/^sonner$/, 'toast'], [/ExploreChatCount$/, 'nothing'],
  [/notifications\/NotificationBell$|orders\/KitchenAutoPrint$|dev\/RoleSwitcher$|onboarding\/InstallBanner$|chat\/ChatHeaderButton$|subscription\/(UpgradeWall|BillingRecoveryWall|SubscriptionEndedNotice|BillingStatusBanner|TrialReminderModal|PlanFeatureNotice|PricingModal)$|profile\/AccountProfileModal$|ui-custom\/AppLoader$|navigation\/(BottomTabBar|MerchantTabBar)$/, 'nothing'],
];
const plugin = { name: 'start-choice-fixtures', setup(builder) {
  for (const [filter, key] of routes) builder.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
  builder.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'js', contents: mocks[args.path], resolveDir: process.cwd() }));
} };

let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  await build({
    stdin: { resolveDir: process.cwd(), loader: 'js', contents: [
      "export { default as Layout } from '@/Layout';",
      "export * as startChoice from '@/lib/startChoice';",
      "export { startPageWithoutShop } from '@/lib/accountFlow';",
      "export { completeAuthNavigation, rememberReturnPath } from '@/lib/authNavigation';",
      "export * as appText from '@/lib/appText';",
      "export * as accountLanguage from '@/lib/accountLanguage';",
    ].join('\n') },
    outfile: path.join(tmp, 'bundle.mjs'), bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic',
    alias: { '@': path.join(process.cwd(), 'src') }, plugins: [plugin], logLevel: 'silent', loader: { '.js': 'jsx' },
  });
  await copyFile(path.join(tmp, 'bundle.mjs'), local);
  const { Layout, startChoice, startPageWithoutShop, completeAuthNavigation, rememberReturnPath, appText, accountLanguage } = await import(pathToFileURL(local));

  // 1. Where an account without a shop starts after signing in.
  assert.equal(startPageWithoutShop({ email: 'mei@example.com', setup_done: true }, null), '/Account', 'the three choices');
  assert.equal(startPageWithoutShop({ email: 'mei@example.com', setup_done: true, business_invite: { status: 'pending', plan: 'growth' } }, null), '/Onboarding', 'a paid business plan waiting: its setup');
  assert.equal(startPageWithoutShop({ email: 'mei@example.com', store: { tenant_id: 's1' } }, null), '/explore', 'a store found after all: as before');
  assert.equal(startPageWithoutShop(null, { message: 'down' }), '/Onboarding', 'status unreadable: the setup page checks again, as before');
  passed('After signing in, an account without a shop gets the three choices (a paid business plan waiting goes to its setup)');

  // 2. Explore and buy is kept for the account that picked it.
  sessionStorage.clear(); localStorage.clear();
  const jia = 'Jia@Example.com';
  assert.equal(startChoice.choseExplore(jia), false, 'not picked yet');
  startChoice.chooseExplore(jia);
  startChoice.forgetThisVisit();
  sessionStorage.clear();
  assert.equal(startChoice.choseExplore('jia@example.com'), true, 'kept for the account: a new visit or sign-in doesn’t ask again');
  assert.equal(startChoice.choseExplore('mei@example.com'), false, 'another account on the same phone is still asked');
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  assert.equal(startChoice.choseExplore(jia, { local: broken, session: broken }), true, 'storage that can’t be read never sends anyone round in a circle');
  passed('Explore and buy is kept for the account that picked it (not for another account on the same phone)');

  // 2b. ... and on the account, so it follows the account onto another phone or computer.
  const fakeDb = (rows, fail) => {
    const calls = [];
    const q = {
      update(v) { calls.push(['update', v]); return q; }, select(c) { calls.push(['select', c]); return q; },
      eq(c, v) { calls.push(['eq', c, v]); return q; }, not(c, op, v) { calls.push(['not', c, op, v]); return q; },
      limit() { return q; }, then(r, j) { return Promise.resolve(fail ? { data: null, error: { message: 'offline' } } : { data: rows, error: null }).then(r, j); },
    };
    return { calls, from(t) { calls.push(['from', t]); return q; } };
  };
  let db = fakeDb([]);
  assert.equal(await startChoice.saveExploreChoice(db, 'Jia@Example.com'), true);
  assert.equal(db.calls[0][1], 'app_users');
  assert.ok(!Number.isNaN(Date.parse(db.calls[1][1].explore_chosen_at)), 'the time it was picked');
  assert.deepEqual(db.calls[2], ['eq', 'email', 'jia@example.com'], 'on the account’s own row');
  assert.equal(await startChoice.saveExploreChoice(fakeDb([], true), 'jia@example.com'), false, 'offline: kept on this phone, no error');
  assert.equal(await startChoice.exploreChosenOnAccount(fakeDb([{ explore_chosen_at: '2026-11-29T13:00:00Z' }]), 'jia@example.com'), true);
  assert.equal(await startChoice.exploreChosenOnAccount(fakeDb([]), 'jia@example.com'), false);
  assert.equal(await startChoice.exploreChosenOnAccount(fakeDb(null, true), 'jia@example.com'), false, 'unreadable: the choices, as for anyone who hasn’t picked');
  // Signing in on another phone (nothing kept on it).
  sessionStorage.clear(); localStorage.clear();
  assert.equal(startChoice.landingAfterChoices('/Account', 'jia@example.com', true), '/explore', 'picked on another phone: Explore');
  assert.equal(startChoice.choseExplore('jia@example.com'), true, 'and kept on this phone from then on');
  assert.equal(startChoice.landingAfterChoices('/Account', 'mei@example.com', false), '/Account', 'not picked anywhere: the choices');
  assert.equal(startChoice.landingAfterChoices('/Onboarding', 'jia@example.com', true), '/Onboarding', 'a paid business plan waiting still goes to its setup');
  passed('Explore and buy is kept on the account too: signing in on another phone or computer goes straight to Explore');

  // 3. A sign-in that goes back to the page that asked for it carries on that visit (only).
  localStorage.clear();
  const browserAt = () => {
    const replaced = [];
    return { replaced, localStorage: win.localStorage, sessionStorage: win.sessionStorage, location: { replace: (to) => replaced.push(to) } };
  };
  sessionStorage.clear();
  rememberReturnPath('/listing/p1', win.localStorage);
  let b = browserAt();
  completeAuthNavigation('/Account', b);
  assert.deepEqual(b.replaced, ['/listing/p1'], 'back to the listing that asked for the sign-in');
  assert.equal(startChoice.choseExplore('mei@example.com'), true, 'and Explore stays Explore for the rest of the visit');
  sessionStorage.clear();
  assert.equal(startChoice.choseExplore('mei@example.com'), false, 'the next visit asks (nothing was picked)');
  b = browserAt();
  completeAuthNavigation('/Account', b);
  assert.deepEqual(b.replaced, ['/Account'], 'otherwise the choices');
  passed('A sign-in asked for by a listing, store or Explore tab goes back there for that visit, with no choices in between');

  // 4. Explore's home asks first; nothing else does.
  let where = '';
  function Where() { where = useLocation().pathname; return null; }
  async function show(at) {
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const page = (name) => h(Layout, { currentPageName: 'Explore' }, h('main', null, name));
    await act(async () => {
      root.render(h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: [at] },
        h(Where),
        h(Routes, null,
          h(Route, { path: '/explore', element: page('Explore') }),
          h(Route, { path: '/explore/chats', element: page('Chats') }),
          h(Route, { path: '/listing/:id', element: page('Listing') }),
          h(Route, { path: '/Account', element: h('main', null, 'What would you like to do on Sellio?') })))));
    });
    await act(async () => { await sleep(40); });
    await act(async () => root.unmount());
    host.remove();
    return where;
  }
  const buyer = { id: 'u-2', email: 'buyer@example.com', full_name: 'Jia Hui', role: 'user' };
  const noShop = { user: buyer, tenant: null, tenantId: null, tenantUser: null, isSuperAdmin: false, isLoading: false, isOwner: false, noStore: true,
    hasPermission: () => false, canUseFeature: () => false };
  globalThis.appUserState = { appUser: buyer, clearAppUser() {} };
  globalThis.tenantState = noShop;

  sessionStorage.clear(); localStorage.clear();
  assert.equal(await show('/explore'), '/Account', 'not picked yet: Sellio opened again shows the three choices first');
  assert.equal(await show('/explore/chats'), '/explore/chats', 'a chat (a notification, a link) opens as it is');
  assert.equal(await show('/listing/p1'), '/listing/p1', 'so does a listing');
  globalThis.supabaseCalls.length = 0;
  startChoice.chooseExplore('buyer@example.com');
  assert.equal(await show('/explore'), '/explore', 'after Explore and buy: Explore');
  assert.ok(globalThis.supabaseCalls.some(([op, v]) => op === 'update' && v.explore_chosen_at), 'picked here before the account kept it: now kept on the account');
  sessionStorage.clear();
  assert.equal(await show('/explore'), '/explore', 'and on the next visit too: buyers carry on buying');
  passed('Explore’s home asks a signed-in account without a shop until it picks Explore and buy, then never again; links open as they are');

  // Another phone or computer, already signed in: the account's own row says it was picked.
  sessionStorage.clear(); localStorage.clear(); globalThis.supabaseCalls.length = 0;
  globalThis.tenantState = { ...noShop, user: { ...buyer, explore_chosen_at: '2026-11-29T13:00:00Z' } };
  assert.equal(await show('/explore'), '/explore', 'picked on another phone: Explore, with no choices first');
  assert.equal(startChoice.choseExplore('buyer@example.com'), true, 'kept on this phone from then on');
  assert.equal(globalThis.supabaseCalls.some(([op, v]) => op === 'update' && v.explore_chosen_at), false, 'nothing to save: the account has it');
  globalThis.tenantState = noShop;
  passed('An account that picked Explore and buy on another phone or computer opens on Explore here too');

  sessionStorage.clear();
  globalThis.tenantState = { ...noShop, user: null, noStore: false };
  globalThis.appUserState = { appUser: null, clearAppUser() {} };
  assert.equal(await show('/explore'), '/explore', 'not signed in: Explore');
  const owner = { id: 'u-1', email: 'mei@bakes.sg', full_name: 'Mei Tan', role: 'user', tenant_id: 'shop-1' };
  globalThis.appUserState = { appUser: owner, clearAppUser() {} };
  globalThis.tenantState = { ...noShop, user: owner, tenant: { id: 'shop-1', name: 'Mei’s Bakes', seller_type: 'individual' }, tenantId: 'shop-1',
    tenantUser: { is_owner: true }, isOwner: true, noStore: false, hasPermission: () => true };
  assert.equal(await show('/explore'), '/explore', 'a shop owner: Explore');
  passed('People not signed in and shop owners go straight to Explore');

  // 5. The language this person sees Sellio in goes on their account (app_users.language), for the
  //    welcome email: once a visit, again when they switch, never for a staff login.
  const languageSaves = () => globalThis.supabaseCalls.filter(([op, v]) => op === 'update' && v && 'language' in v).map(([, v]) => v.language);
  const picked = { ...buyer, explore_chosen_at: '2026-11-29T13:00:00Z' };
  accountLanguage.resetAccountLanguageForTests();
  sessionStorage.clear(); localStorage.clear(); globalThis.supabaseCalls.length = 0;
  globalThis.appUserState = { appUser: buyer, clearAppUser() {} };
  globalThis.tenantState = { ...noShop, user: picked };
  await show('/explore');
  assert.deepEqual(languageSaves(), ['en'], 'saved on the account as it shows now (English)');
  assert.ok(globalThis.supabaseCalls.some(([op, c, v]) => op === 'eq' && c === 'email' && v === 'buyer@example.com'), 'on their own row');
  await show('/explore');
  assert.deepEqual(languageSaves(), ['en'], 'once a visit');
  appText.setAppLanguage('ms');
  await show('/explore');
  assert.deepEqual(languageSaves(), ['en', 'ms'], 'switched to Bahasa Melayu: saved again');
  appText.setAppLanguage('en');
  accountLanguage.resetAccountLanguageForTests(); globalThis.supabaseCalls.length = 0;
  globalThis.tenantState = { ...noShop, user: { ...picked, language: 'en' } };
  await show('/explore');
  assert.deepEqual(languageSaves(), [], 'the account has it already: nothing saved');
  const staff = { id: 'u-3', email: 'cashier.mei@sellio.app', full_name: 'Cashier', role: 'staff', tenant_id: 'shop-1' };
  globalThis.appUserState = { appUser: staff, clearAppUser() {} };
  globalThis.tenantState = { ...noShop, user: staff, tenant: { id: 'shop-1', name: 'Mei’s Bakes', seller_type: 'merchant' }, tenantId: 'shop-1',
    tenantUser: { is_owner: false, role_name: 'Cashier' }, noStore: false, hasPermission: () => true };
  await show('/explore');
  assert.deepEqual(languageSaves(), [], 'a staff login: never');
  passed('The language each person sees goes on their account, once a visit and again when they switch; never for a staff login');

  console.log(`\n${passes} start choice checks passed`);
} finally {
  await rm(tmp, { recursive: true, force: true });
  await rm(local, { force: true });
}
