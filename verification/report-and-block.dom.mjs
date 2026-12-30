// Reporting an item and blocking a seller, as a shopper sees it (Alvin, 30 Dec 2026): the sheet behind the ⋯
// (components/explore/SellerSheet.jsx), Me → Blocked sellers, and the phone's own copy of the list, which the cart, the
// map and the game read (lib/blockedList.js, lib/sellerBlocks.js). With a stand-in database that answers as the real one
// does (supabase/migrations/<…>_report_and_block.sql, tried in report-and-block.test.mjs).
// Run: node verification/report-and-block.dom.mjs   (jsdom installed in /tmp/sellio-verification)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, rm, copyFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire('/tmp/sellio-verification/package.json');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/listing/c1', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLButtonElement', 'DocumentFragment', 'Node', 'Event',
  'CustomEvent', 'KeyboardEvent', 'FocusEvent', 'NodeFilter', 'MouseEvent', 'MutationObserver', 'sessionStorage', 'localStorage', 'navigator', 'getComputedStyle', 'history', 'location']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
win.scrollTo = () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { MemoryRouter } = await import('react-router-dom');
const act = React.act, e = React.createElement;

const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-report-block-'));
const local = path.join(process.cwd(), '.report-and-block-bundle.mjs');
const mocks = {
  clients: "export const getSupabase = async () => ({ rpc: async (name, args) => globalThis.rpcHandler(name, args), auth: { getSession: async () => ({ data: { session: globalThis.session } }) } }); export const SUPABASE_URL = 'https://project.example.invalid';",
  toast: 'const push = (kind) => (m, o) => (globalThis.toasts ||= []).push([kind, m, o]); export const toast = Object.assign(push("info"), { error: push("error"), success: push("success"), warning: push("warning"), info: push("info") });',
  count: 'export default function ChatCount() { return null; }',
  tabbar: "export default function TabBar() { return null; } export const TAB_BAR_SPACE = '80px';",
};
const plugin = { name: 'report-and-block-fixtures', setup(builder) {
  for (const [filter, key] of [[/supabaseClient$/, 'clients'], [/^sonner$/, 'toast'], [/ExploreTabBar$/, 'tabbar'], [/ExploreChatCount$/, 'count']]) builder.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
  builder.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'js', contents: mocks[args.path], resolveDir: process.cwd() }));
} };

let passes = 0;
const passed = (name) => { passes += 1; console.log(`PASS ${name}`); };
const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const q = (sel) => document.body.querySelector(sel), sheet = () => q('[role="dialog"]');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const settle = async (ms = 0) => { await act(async () => { await sleep(ms); }); };
const click = async (el) => { assert.ok(el, 'button there'); await act(async () => { el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true })); }); await settle(15); };
const type = async (field, value) => {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set;
  await act(async () => { setter.call(field, value); field.dispatchEvent(new win.Event('input', { bubbles: true })); });
};
const saying = (words) => [...document.body.querySelectorAll('button, a')].find((b) => text(b) === words);

// the database: a list for each account
const CLOUD = { id: 'cloud', name: 'Cloud Corner', slug: 'cloud', logo_url: null, type: 'individual' }, ITEM = { id: 'c1', name: 'Gucci bag', image: null };
let lists, called, fail;
const as = (id) => { globalThis.session = id ? { user: { id } } : null; };
globalThis.rpcHandler = async (name, args) => {
  called.push([name, args]); const me = globalThis.session?.user?.id;
  if (fail) return { data: null, error: fail };
  if (!me) return { data: null, error: { code: '42501', hint: null, message: `permission denied for function ${name}` } };
  lists[me] ||= [];
  if (name === 'my_blocked_sellers') return { data: structuredClone(lists[me]), error: null };
  if (name === 'block_seller') { lists[me] = [{ tenant_id: args.p_tenant_id, name: 'Cloud Corner', slug: 'cloud', logo_url: null, type: 'individual', blocked_at: '2026-12-30T15:00:00Z' }, ...lists[me].filter((s) => s.tenant_id !== args.p_tenant_id)]; return { data: true, error: null }; }
  if (name === 'unblock_seller') { lists[me] = lists[me].filter((s) => s.tenant_id !== args.p_tenant_id); return { data: true, error: null }; }
  if (name === 'report_item') return { data: { ok: true }, error: null };
  return { data: null, error: null };
};

try {
  await build({
    stdin: { resolveDir: process.cwd(), loader: 'js', contents: `export { default as SellerSheet } from '@/components/explore/SellerSheet'; export { default as BlockedSeller } from '@/components/explore/BlockedSeller'; export { default as ExploreBlocked } from '@/components/explore/ExploreBlocked';
      export * as blocks from '@/lib/sellerBlocks'; export * as list from '@/lib/blockedList'; export * as cart from '@/lib/shopCart'; export { createSupabaseBackend } from '@/world/api'; export { keepHome, keptHome } from '@/home/keep'; export { wordsIn } from '@/lib/appText'; export { getSupabase } from '@/lib/supabaseClient';` },
    outfile: path.join(tmp, 'all.mjs'), bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic', loader: { '.svg': 'dataurl', '.png': 'dataurl', '.webp': 'dataurl' },
    alias: { '@': path.join(process.cwd(), 'src') }, plugins: [plugin], logLevel: 'silent',
  });
  await copyFile(path.join(tmp, 'all.mjs'), local);
  const { SellerSheet, BlockedSeller, ExploreBlocked, blocks, list, cart, createSupabaseBackend, keepHome, keptHome, wordsIn, getSupabase } = await import(pathToFileURL(local));
  const host = document.createElement('div'); document.body.appendChild(host);
  let root = createRoot(host), closed = 0, told = 0;
  const show = async (el) => { await act(async () => { root.unmount(); }); root = createRoot(host); await act(async () => { root.render(e(MemoryRouter, null, el)); }); await settle(15); };
  const open = async (more = {}) => { closed = 0; told = 0; const Page = () => { const [on, set] = React.useState(true); return e(SellerSheet, { open: on, onClose: () => { closed += 1; set(false); }, item: ITEM, shop: CLOUD, onBlocked: () => { told += 1; }, ...more }); }; await show(e(Page)); };
  const reset = () => { lists = {}; called = []; fail = null; globalThis.toasts = []; localStorage.clear(); list.keepBlockedList({ owner: null, sellers: [] }); as('ann'); };

  /* reporting */
  reset(); await open();
  assert.match(text(sheet()), /Report this item.*Block Cloud Corner.*You won’t see this seller any more/); await click(q('[data-testid="choose-report"]'));
  assert.match(text(sheet()), /What’s wrong with it\?.*Gucci bag.*Cloud Corner.*It’s not allowed to be sold.*It’s a fake.*It looks like a scam.*It isn’t as described.*It’s offensive.*Something else.*The seller isn’t told who sent it.*Send report/);
  const send = () => q('[data-testid="report-send"]'), reason = async (v) => { const r = q(`input[value="${v}"]`); await act(async () => { r.click(); }); };
  assert.equal(send().disabled, true); await reason('other'); assert.equal(send().disabled, true, 'words are needed for “something else”'); await type(q('[data-testid="report-details"]'), '   '); assert.equal(send().disabled, true); await type(q('[data-testid="report-details"]'), ' Stolen photo '); assert.equal(send().disabled, false);
  await click(send()); assert.deepEqual(called.at(-1), ['report_item', { p_product_id: 'c1', p_reason: 'other', p_details: 'Stolen photo' }]); assert.match(text(sheet()), /Thanks for telling us.*Block Cloud Corner too.*Done/); await click(saying('Done')); assert.equal(sheet(), null); assert.equal(closed, 1);
  passed('an item is reported with a reason, and in words for “something else”; then the sheet thanks them');
  await open({ start: 'report' }); await reason('fake'); await click(send()); assert.deepEqual(called.at(-1), ['report_item', { p_product_id: 'c1', p_reason: 'fake', p_details: null }]);
  await open({ start: 'report' }); await reason('fake'); fail = { code: '54000', hint: 'rate_limited', message: "You've sent a lot of reports today. Try again tomorrow." }; await click(send()); assert.match(text(q('[role="alert"]')), /Couldn’t send your report.*You've sent a lot of reports today\. Try again tomorrow\./);
  fail = { code: 'XX000', message: 'relation "app.item_reports" does not exist' }; await click(send()); assert.match(text(q('[role="alert"]')), /Couldn’t send your report.*on Sellio’s side/); assert.doesNotMatch(text(sheet()), /relation|item_reports/); assert.equal(q('input[value="fake"]').checked, true); fail = null; await click(send()); assert.match(text(sheet()), /Thanks for telling us/);
  passed('what went wrong is said in plain words, and what they chose stays for another try');

  /* an account is needed */
  reset(); as(null); await open({ signedIn: false }); await click(q('[data-testid="choose-report"]')); assert.match(text(sheet()), /Log in first.*You need a Sellio account to report an item or block a seller\..*Log in/); assert.equal(saying('Log in').getAttribute('href'), '/Auth'); assert.equal(called.length, 0);
  await open({ signedIn: false, start: 'block', item: null }); assert.match(text(sheet()), /Log in first/); await open({ start: 'block' }); await click(q('[data-testid="block-confirm"]')); assert.match(text(sheet()), /Log in first/, 'and when the sign-in has run out meanwhile');
  passed('without an account it asks them to log in');

  /* blocking */
  reset(); localStorage.setItem('sf_cart_cloud', JSON.stringify([{ key: 'c1-default', product_id: 'c1', name: 'Gucci bag', price: 90, quantity: 2 }])); localStorage.setItem('sf_cart_kopi', JSON.stringify([{ key: 'k1-default', product_id: 'k1', name: 'Kopi', price: 1.4, quantity: 1 }])); keepHome({ items: [1] });
  assert.equal(cart.cartCount(cart.listShopCarts()), 3); let counted = 0; window.addEventListener(cart.CART_EVENT, () => { counted += 1; });
  await open(); await click(q('[data-testid="choose-block"]')); assert.match(text(sheet()), /Block Cloud Corner\?.*Everyone else still does, and the seller isn’t told\..*Your orders with them stay in My purchases.*Me › Blocked sellers/); assert.equal(called.length, 0, 'nothing happens before it is confirmed');
  await click(saying('Cancel')); assert.equal(sheet(), null); assert.equal(called.length, 0); await open(); await click(q('[data-testid="choose-block"]')); await click(q('[data-testid="block-confirm"]'));
  assert.deepEqual(called.at(-1), ['block_seller', { p_tenant_id: 'cloud' }]); assert.equal(sheet(), null); assert.deepEqual([closed, told], [1, 1]); assert.equal(list.isBlocked('cloud'), true); assert.equal(list.isBlocked('kopi'), false); assert.equal(JSON.parse(localStorage.getItem('sellio:blocked-sellers')).sellers[0].name, 'Cloud Corner');
  assert.deepEqual(cart.listShopCarts().map((c) => c.slug), ['kopi']); assert.ok(counted > 0, 'the cart’s number is counted again'); assert.equal(keptHome(), null, 'Home isn’t opened as it was left');
  const rows = [{ shop_id: 'cloud' }, { shop_id: 'kopi' }]; assert.deepEqual(list.withoutBlocked(rows).map((r) => r.shop_id), ['kopi']);
  const world = createSupabaseBackend(async () => ({ rpc: async () => ({ data: { open: true, shops: [{ tenant_id: 'cloud', lot: 3 }, { tenant_id: 'kopi', lot: 4 }] }, error: null }) })); assert.deepEqual((await world.getStreet()).shops.map((s) => s.lot), [4]); assert.deepEqual((await world.getDistrict('fnb')).shops.map((s) => s.lot), [4]);
  passed('a blocked seller goes from the cart, what the phone kept, the map and the game; it asks first');

  /* the page in place of the item, and undoing it */
  let undone = 0, back = 0; await show(e(BlockedSeller, { shop: CLOUD, onBack: () => { back += 1; }, onUnblocked: () => { undone += 1; } })); assert.match(text(q('[data-testid="blocked-seller"]')), /You blocked Cloud Corner.*Their shop, items and chats are hidden from you\..*Unblock.*Browse Explore/);
  await click(q('[aria-label="Back"]')); assert.equal(back, 1); fail = { code: 'XX000', message: 'boom at line 3' }; await click(q('[data-testid="unblock"]')); assert.equal(undone, 0); assert.equal(globalThis.toasts.at(-1)[0], 'error'); assert.doesNotMatch(JSON.stringify(globalThis.toasts.at(-1)), /boom/); fail = null;
  await click(q('[data-testid="unblock"]')); assert.equal(undone, 1); assert.equal(list.isBlocked('cloud'), false); assert.deepEqual(cart.listShopCarts().map((c) => c.slug).sort(), ['cloud', 'kopi']); assert.equal(localStorage.getItem('sellio:blocked-sellers'), null);
  passed('its page says so and undoes it; the cart comes back with it');

  /* Me → Blocked sellers */
  lists.ann = [{ tenant_id: 'cloud', name: 'Cloud Corner', slug: 'cloud', logo_url: null, type: 'individual', blocked_at: '2026-12-30T15:00:00Z' }, { tenant_id: 'fix', name: 'Fix It', slug: 'fix', logo_url: null, type: 'individual', blocked_at: '2026-12-29T15:00:00Z' }];
  await show(e(ExploreBlocked)); assert.match(text(q('[data-testid="blocked-page"]')), /Cloud Corner.*Blocked on 30 Dec 2026.*Fix It.*Blocked on 29 Dec 2026.*hidden from you only/); assert.equal(list.isBlocked('fix'), true, 'also what was blocked on another phone');
  await click(saying('Unblock')); assert.deepEqual(called.at(-1), ['unblock_seller', { p_tenant_id: 'cloud' }]); assert.doesNotMatch(text(q('[data-testid="blocked-page"]')), /Cloud Corner/); const [, words, more] = globalThis.toasts.at(-1); assert.equal(words, 'Cloud Corner is unblocked'); await act(async () => { more.action.onClick(); await sleep(20); }); assert.equal(list.isBlocked('cloud'), true);
  lists.ann = []; await show(e(ExploreBlocked)); assert.match(text(q('[data-testid="blocked-page"]')), /You haven’t blocked anyone.*tap ⋯/); fail = { message: 'x', code: '500' }; list.keepBlockedList({ owner: null, sellers: [] }); await show(e(ExploreBlocked)); assert.match(text(q('[data-testid="blocked-page"]')), /We couldn’t load this list/); fail = null; await click(saying('Try again')); assert.match(text(q('[data-testid="blocked-page"]')), /You haven’t blocked anyone/);
  passed('Me lists them, from every phone, and unblocks them, with a way back');

  /* one phone, two people */
  await show(null); await blocks.blockSeller(CLOUD); assert.equal(list.isBlocked('cloud'), true); as('ben'); lists.ben = []; await blocks.loadBlocked({ again: true }); assert.equal(list.isBlocked('cloud'), false, 'somebody else sees them'); as('ann'); await blocks.loadBlocked({ again: true }); assert.equal(list.isBlocked('cloud'), true); as(null); await blocks.loadBlocked({ again: true }); assert.equal(list.isBlocked('cloud'), false, 'and so does a visitor');
  passed('the list is its own account’s: the next person on the phone still sees that seller');

  /* the shop's page speaks its visitor's language there */
  const zh = await wordsIn('zh'), ms = await wordsIn('ms'), en = await wordsIn('en'); assert.equal(zh('Block seller'), '拉黑卖家'); assert.equal(ms('Unblock'), 'Nyahsekat'); assert.equal(en('Unblock'), 'Unblock'); assert.equal(zh('Block {shop}?', { shop: 'Kopi' }), '拉黑 Kopi？');
  reset(); await open({ start: 'block', item: null, t: zh }); assert.match(text(sheet()), /拉黑 Cloud Corner？/); passed('a shop’s page shows it in the language picked there');
  await act(async () => { root.unmount(); }); void getSupabase;
  console.log(`${passes} passed`);
} finally {
  await rm(tmp, { recursive: true, force: true }); await rm(local, { force: true });
}
process.exit(0);
