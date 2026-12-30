// Admin → Shops to check (/admin/shops; Alvin, 30 Dec 2026): what the AI flagged and shoppers reported, taking an item off sale, pausing a shop and putting either back;
// and what the shop's own people see meanwhile (ShopNotice). With a stand-in database that answers as the real one does
// (supabase/migrations/<…>_shop_checks.sql, tried in shop-checks.test.mjs).
// Run: node verification/shops-admin.dom.mjs   (jsdom installed in /tmp/sellio-verification)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, rm, copyFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire('/tmp/sellio-verification/package.json');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/admin/shops', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLButtonElement', 'DocumentFragment', 'Node', 'Event',
  'CustomEvent', 'KeyboardEvent', 'FocusEvent', 'NodeFilter', 'MouseEvent', 'MutationObserver', 'sessionStorage', 'localStorage', 'navigator', 'getComputedStyle', 'history', 'location']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
win.HTMLElement.prototype.scrollIntoView = function scrollIntoView() {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { MemoryRouter } = await import('react-router-dom');
const act = React.act;

const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-shops-admin-'));
const local = path.join(process.cwd(), '.shops-admin-bundle.mjs');
const mocks = {
  clients: "export const getSupabase = async () => ({ rpc: async (name, args) => globalThis.rpcHandler(name, args) }); export const SUPABASE_URL = 'https://project.example.invalid';",
  profile: 'export const useAppUser = () => globalThis.appUserState;',
  toast: 'const push = (kind) => (m, o) => (globalThis.toasts ||= []).push([kind, m, o?.description]); export const toast = Object.assign(push("info"), { error: push("error"), success: push("success"), warning: push("warning") });',
  tabbar: "export default function TabBar() { return null; } export const TAB_BAR_SPACE = '80px';",
};
const plugin = { name: 'shops-admin-fixtures', setup(builder) {
  for (const [filter, key] of [[/supabaseClient$/, 'clients'], [/AppUserContext$/, 'profile'], [/^sonner$/, 'toast'], [/ExploreTabBar$/, 'tabbar']]) builder.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
  builder.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'js', contents: mocks[args.path], resolveDir: process.cwd() }));
} };

let passes = 0;
const passed = (name) => { passes += 1; console.log(`PASS ${name}`); };
const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const q = (sel, from = document.body) => from.querySelector(sel);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const settle = async (ms = 0) => { await act(async () => { await sleep(ms); }); };
const click = async (el) => { assert.ok(el, 'button there'); await act(async () => { el.dispatchEvent(new win.MouseEvent('click', { bubbles: true })); }); await settle(5); };
const type = async (field, value) => {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set;
  await act(async () => { setter.call(field, value); field.dispatchEvent(new win.Event('input', { bubbles: true })); });
};
const buttonSaying = (words, from) => [...from.querySelectorAll('button')].find((b) => text(b) === words);

const flag = (id, name, more = {}) => ({ id, product_id: `p-${id}`, level: 'banned', kind: 'vape', reason: 'The photo shows a disposable vape.', sure: true, name, description: '10,000 puffs. PM me', price: 25, listed_at: new Date().toISOString(), photo: null, photos: [], hidden: true, gone: false, changed: false, ...more });
const shop = (id, name, more = {}) => ({ tenant_id: id, name, slug: id, logo_url: null, type: 'home', area: 'Woodlands', currency: 'SGD', country: 'Singapore', paused: false, ...more });
let lists, called, isAdmin;
const reset = () => {
  called = []; globalThis.toasts = [];
  lists = { to_check: [shop('cloud', 'Cloud Corner', { items: [flag('f1', 'Mango Ice'), flag('f2', 'Lychee Ice', { sure: false, hidden: false, changed: true })] }), shop('wine', 'Plum House', { items: [flag('f3', 'Plum wine', { level: 'licence', kind: 'alcohol', reason: 'Home-made wine.', hidden: false })] })],
    paused: [], off_sale: [], off_map: [shop('late', 'Late Bakes', { off_at: '2026-12-29T03:00:00Z' })], unchecked: 0 };
};
globalThis.rpcHandler = async (name, args) => {
  if (name === 'am_i_sellio_admin') return { data: isAdmin, error: null };
  if (name === 'my_shop_notice') return { data: globalThis.notice, error: null };
  if (!/^admin_/.test(name)) return { data: null, error: null };
  if (!isAdmin) return { data: null, error: { code: '42501', hint: 'not_admin', message: 'This is for Sellio\'s admins.' } };
  if (name === 'admin_shops_to_check') return globalThis.broken ? { data: null, error: { message: 'x', code: '500' } } : { data: structuredClone(lists), error: null };
  called.push([name, args]);
  if (name === 'admin_items_fine') { lists.to_check = lists.to_check.map((s) => ({ ...s, items: s.items.filter((i) => !args.p_flag_ids.includes(i.id)) })).filter((s) => s.items.length); return { data: args.p_flag_ids.length, error: null }; }
  if (name === 'admin_hide_items') { for (const s of lists.to_check) for (const i of s.items) if (args.p_flag_ids.includes(i.id)) lists.off_sale.push({ id: i.id, tenant_id: s.tenant_id, shop: s.name, currency: 'SGD', name: i.name, price: i.price, photo: null, off_at: '2026-12-30T03:00:00Z' }); lists.to_check = lists.to_check.map((s) => ({ ...s, items: s.items.filter((i) => !args.p_flag_ids.includes(i.id)) })).filter((s) => s.items.length); return { data: 1, error: null }; }
  if (name === 'admin_item_back') { lists.off_sale = lists.off_sale.filter((o) => o.id !== args.p_flag_id); return { data: true, error: null }; }
  if (name === 'admin_pause_shop') { const s = lists.to_check.find((x) => x.tenant_id === args.p_tenant_id) || shop(args.p_tenant_id, 'Kopi’s Yard', { items: [] }); lists.to_check = lists.to_check.filter((x) => x !== s); lists.paused = [{ ...s, paused: true, paused_at: new Date().toISOString(), paused_by: 'a@example.com', note: args.p_note, since: '2026-11-02T00:00:00Z', orders: 2, owner: { name: 'Jay', email: 'jay@example.com', phone: '+65 8111 1111' } }]; return { data: true, error: null }; }
  if (name === 'admin_resume_shop') { lists.paused = []; return { data: true, error: null }; }
  if (name === 'admin_show_place') { lists.off_map = []; return { data: true, error: null }; }
  if (name === 'admin_find_shops') return { data: args.p_search === 'nobody' ? [] : [shop('kopi', 'Kopi’s Yard', { type: 'merchant' })], error: null };
  return { data: null, error: null };
};

try {
  await build({
    stdin: { resolveDir: process.cwd(), loader: 'js', contents: "export { default as ShopsAdmin } from '@/components/admin/ShopsAdmin'; export { default as ShopNotice } from '@/components/shop/ShopNotice';" },
    outfile: path.join(tmp, 'shops.mjs'), bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic', loader: { '.svg': 'dataurl', '.png': 'dataurl' },
    alias: { '@': path.join(process.cwd(), 'src') }, plugins: [plugin], logLevel: 'silent',
  });
  await copyFile(path.join(tmp, 'shops.mjs'), local);
  const { ShopsAdmin, ShopNotice } = await import(pathToFileURL(local));
  const host = document.createElement('div'); document.body.appendChild(host);
  let root = createRoot(host);
  const show = async (at = '/admin/shops') => { await act(async () => { root.unmount(); }); root = createRoot(host); await act(async () => { root.render(React.createElement(MemoryRouter, { initialEntries: [at] }, React.createElement(ShopsAdmin))); }); await settle(20); };

  reset(); isAdmin = false; globalThis.appUserState = { appUser: { email: 'someone@example.com' } };
  await show();
  assert.match(text(q('[data-testid="shops-admin"]')), /This page is for Sellio’s admins/); assert.equal(q('[data-testid="to-check"]'), null);
  passed('anyone but an admin sees that the page is for admins');

  isAdmin = true; globalThis.appUserState = { appUser: { email: 'leeyq.alvin@gmail.com' } };
  await show();
  const list = () => text(q('[data-testid="to-check"]'));
  assert.match(list(), /To check \(2\)/); assert.match(list(), /Cloud Corner.*Home seller · Woodlands/);
  assert.match(text(q('[data-testid="flag-f1"]')), /Mango Ice S\$25\.00.*Can’t be sold: vape.*The photo shows a disposable vape\..*Hidden until you decide · listed today/);
  assert.match(text(q('[data-testid="flag-f2"]')), /Might not be allowed: vape.*Still on sale.*The seller has changed it since/); assert.match(text(q('[data-testid="flag-f3"]')), /May need a licence: alcohol/);
  passed('an admin sees what was flagged, why, how sure the AI is, and whether it is still on sale');

  await click(q('[data-testid="check-fine"]', q('[data-testid="check-wine"]')));
  assert.deepEqual(called.at(-1), ['admin_items_fine', { p_flag_ids: ['f3'] }]); assert.equal(q('[data-testid="check-wine"]'), null); assert.deepEqual(globalThis.toasts.at(-1).slice(0, 2), ['success', 'Marked as fine.']);
  passed('“It’s fine” clears a shop’s flags');

  await click(q('[data-testid="check-pause"]', q('[data-testid="check-cloud"]')));
  const step = q('[data-testid="pause-step"]'); assert.match(text(step), /Pause Cloud Corner\?.*off the map, Explore and the game.*no online orders\. Nothing is deleted/); assert.equal(called.length, 1, 'nothing happens before it is confirmed');
  const note = q('textarea', step); assert.equal(note.value, 'We’re checking some items in your shop: Mango Ice, Lychee Ice.');
  await type(note, 'Please send us the receipts for these.'); await click(q('[data-testid="pause-confirm"]'));
  assert.deepEqual(called.at(-1), ['admin_pause_shop', { p_tenant_id: 'cloud', p_note: 'Please send us the receipts for these.' }]);
  assert.match(text(q('[data-testid="to-check"]')), /To check \(0\).*Nothing to check/); assert.match(text(q('[data-testid="paused-cloud"]')), /Paused today.*Jay · on Sellio since 2 Nov 2026.*jay@example\.com.*2 orders have these items/);
  passed('pausing asks first, tells the owner in the admin’s words, and moves the shop to the paused ones with its owner to reach');

  await click(q('[data-testid="paused-back"]')); assert.match(text(q('[data-testid="back-step"]')), /Put Cloud Corner back\?.*Keep “Mango Ice”, “Lychee Ice” off sale/);
  await click(q('[data-testid="back-confirm"]')); assert.deepEqual(called.at(-1), ['admin_resume_shop', { p_tenant_id: 'cloud', p_keep_items_off: true }]); assert.equal(q('[data-testid="paused"]'), null);
  passed('putting it back asks first, and keeps the flagged items off sale unless told otherwise');

  await type(q('[data-testid="find-shop-words"]'), 'kopi'); await settle(320); assert.match(text(q('[data-testid="find-shop"]')), /Kopi’s Yard.*Shop · Woodlands/);
  await click(q('[data-testid="find-pause"]')); await click(q('[data-testid="pause-confirm"]')); assert.deepEqual(called.at(-1), ['admin_pause_shop', { p_tenant_id: 'kopi', p_note: 'We’re checking your shop.' }]);
  await type(q('[data-testid="find-shop-words"]'), 'nobody'); await settle(320); assert.match(text(q('[data-testid="find-shop"]')), /No shop by that name/);
  passed('a shop the AI didn’t flag can be found by name and paused');

  reset(); await show('/admin/shops?pause=kopi'); await settle(20); assert.match(text(q('[data-testid="pause-step"]')), /Pause Kopi’s Yard\?/); assert.equal(called.filter(([n]) => n === 'admin_pause_shop').length, 0);
  reset(); await show('/admin/shops?pause=cloud'); assert.match(text(q('[data-testid="pause-step"]')), /Pause Cloud Corner\?/); passed('“Pause this shop” on the map opens that shop’s step here, and still asks');

  reset(); lists.unchecked = 3; await show(); assert.match(text(q('[data-testid="unchecked"]')), /3 items haven’t been checked: the AI isn’t answering/);
  await click(buttonSaying('Put back', q('[data-testid="off-late"]'))); assert.match(text(q('[data-testid="off-late"]')), /Only do this when the seller has asked/); await click(buttonSaying('Put back', q('[data-testid="off-late"]'))); assert.deepEqual(called.at(-1), ['admin_show_place', { p_tenant_id: 'late' }]);
  globalThis.broken = true; await show(); assert.match(text(q('[data-testid="shops-admin"]')), /We couldn’t load the shops just now/); globalThis.broken = false; await click(buttonSaying('Try again', q('[data-testid="shops-admin"]'))); assert.ok(q('[data-testid="to-check"]'));
  passed('it says when items couldn’t be checked, puts a seller’s own pin back when they ask, and can be tried again');

  // what shoppers reported
  reset(); lists.to_check = [shop('cloud', 'Cloud Corner', { items: [flag('r1', 'Gucci bag', { level: 'reported', kind: 'other', reason: 'Reported by a shopper.', sure: false, hidden: false, reports: [
    { reason: 'fake', details: 'It says 1:1.', at: new Date().toISOString(), by: 'Ann Tan', email: 'ann@example.com' }, { reason: 'scam', details: null, at: '2026-12-29T03:00:00Z', by: 'ben@example.com', email: 'ben@example.com' }, { reason: 'other', details: 'Stolen photo', at: '2026-12-28T03:00:00Z', by: null, email: null }] }),
    flag('f9', 'Mango Ice', { reports: [{ reason: 'banned', details: null, at: '2026-12-29T03:00:00Z', by: 'Eve', email: 'eve@example.com' }] })] })]; called = [];
  await show(); const bag = q('[data-testid="flag-r1"]');
  assert.match(text(bag), /Gucci bag.*Reported by 3 shoppers.*A fake: “It says 1:1\.”.*Ann Tan · today, .*ann@example\.com.*Looks like a scam.*ben@example\.com · 29 Dec 2026.*Something else: “Stolen photo”.*Someone who has left Sellio.*Still on sale/); assert.doesNotMatch(text(bag), /Reported by a shopper\./); assert.equal((text(bag).match(/ben@example\.com/g) || []).length, 1);
  assert.match(text(q('[data-testid="flag-f9"]')), /Can’t be sold: vape.*The photo shows a disposable vape\..*Reported by 1 shopper.*Not allowed to be sold/);
  passed('an admin sees what shoppers reported, in their words and by whom, also beside what the AI found');
  await click(q('[data-testid="off-sale-r1"]')); assert.match(text(q('[data-testid="take-step"]')), /Take “Gucci bag” off sale\?.*Cloud Corner is told\. The rest of the shop stays open\. You can put it back/); assert.equal(called.length, 0, 'nothing happens before it is confirmed');
  await click(buttonSaying('Cancel', q('[data-testid="take-step"]'))); assert.equal(q('[data-testid="take-step"]'), null); assert.ok(q('[data-testid="check-pause"]'));
  assert.equal(text(q('[data-testid="off-sale-f9"]')), 'Keep it off sale'); await click(q('[data-testid="off-sale-r1"]')); await click(q('[data-testid="take-confirm"]')); assert.deepEqual(called.at(-1), ['admin_hide_items', { p_flag_ids: ['r1'] }]); assert.equal(q('[data-testid="flag-r1"]'), null); assert.ok(q('[data-testid="flag-f9"]'));
  assert.match(text(q('[data-testid="off-sale"]')), /Taken off sale \(1\).*Gucci bag.*Cloud Corner.*Off since 30 Dec 2026/); await click(buttonSaying('Put back', q('[data-testid="sale-r1"]'))); assert.match(text(q('[data-testid="sale-r1"]')), /Put “Gucci bag” back on sale\? Cloud Corner gets an alert/); await click(buttonSaying('Put back', q('[data-testid="sale-r1"]'))); assert.deepEqual(called.at(-1), ['admin_item_back', { p_flag_id: 'r1' }]); assert.equal(q('[data-testid="off-sale"]'), null);
  passed('one item can be taken off sale without pausing its shop, after a question; it is listed, and can be put back');

  const notice = async (what) => { globalThis.notice = what; await act(async () => { root.unmount(); }); root = createRoot(host); await act(async () => { root.render(React.createElement(ShopNotice, { tenantId: 'cloud' })); }); await settle(20); return text(q('[data-testid="shop-notice"]')); };
  assert.equal(await notice({ paused: null, items: [] }), ''); assert.equal(await notice(null), '');
  assert.match(await notice({ paused: { at: '2026-12-30T01:00:00Z', note: 'Please send us the receipts for these.' }, items: [{ id: 'p1', name: 'Mango Ice' }] }), /Sellio has paused your shop.*Please send us the receipts for these\..*can’t see your shop or order from it for now.*hello@sellio\.sg/);
  assert.match(await notice({ paused: null, items: [{ id: 'p1', name: 'Mango Ice' }] }), /Sellio is checking an item.*“Mango Ice” is hidden from shoppers.*The rest of your shop is open/);
  passed('the shop’s own people see why it is paused, or which item is hidden, and how to ask; otherwise nothing');
  await act(async () => { root.unmount(); });
  console.log(`${passes} passed`);
} finally {
  await rm(tmp, { recursive: true, force: true }); await rm(local, { force: true });
}
process.exit(0);
