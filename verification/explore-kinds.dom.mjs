// Explore's categories (Alvin, 11 Dec 2026, "option 1"): a category with nothing listed isn't
// offered, so a tap never lands on "Nothing matches yet" (lib/exploreKinds.js, explore_kinds):
//  • Food/drinks and Goods show when something of that kind is listed; Home sellers and
//    Merchants only when both have listings (all home sellers: Home sellers would be All again);
//  • not known yet (or no connection, nothing kept): every category, as before;
//  • the last answer is kept on the device, so Explore opens with the right ones, offline too;
//  • a category no longer on offer goes back to All.
// The database side (food and goods by what each item is) is checked live: see the migration
// supabase/migrations/20261211121529_explore_item_kinds.sql.
// Run: node verification/explore-kinds.dom.mjs   (jsdom installed in /tmp/sellio-verification)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, rm, copyFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><body></body></html>', { url: 'https://sellio.sg/explore', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'Node', 'Event', 'MutationObserver', 'navigator', 'getComputedStyle', 'localStorage']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
globalThis.requestAnimationFrame = (cb) => win.requestAnimationFrame(cb);
globalThis.cancelAnimationFrame = (id) => win.cancelAnimationFrame(id);
globalThis.IS_REACT_ACT_ENVIRONMENT = false;
win.scrollTo = () => {};
console.warn = () => {};

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { MemoryRouter } = await import('react-router-dom');

const items = Array.from({ length: 6 }, (_, i) => ({
  product_id: 'p' + i, product_name: 'Item ' + i, price: 5, shop_id: 's1', shop_name: 'Beijing Dumplings',
  shop_type: 'individual', listed_at: new Date().toISOString(), image_url: null,
}));
globalThis.calls = [];
globalThis.kindsAnswer = async () => ({ data: ['food', 'goods', 'home'], error: null });
globalThis.fakeClient = {
  rpc: async (name, args) => {
    globalThis.calls.push([name, args]);
    if (name === 'explore_kinds') return globalThis.kindsAnswer(args);
    if (name === 'explore_shops') return { data: [], error: null };
    return { data: items, error: null };
  },
};
const mocks = {
  supabase: 'export const getSupabase = async () => globalThis.fakeClient;',
  appUser: 'export const useAppUser = () => ({ appUser: null });',
  tabbar: 'export default function ExploreTabBar() { return null; } export const markExploreHome = () => {};',
  chatCount: 'export default function ExploreChatCount() { return null; }',
  bell: 'export default function ShopBell() { return null; }',
  ratings: 'export const useRatingSummaries = () => [{}];',
  worldAccess: 'export const useWorldHome = () => false;', // (Home is Explore; the game's Home is world-home.browser.mjs)
  worldHome: 'export default function WorldHome() { return null; }',
  ratingParts: 'export const RatingPill = () => null;',
  sell: 'export const useSell = () => ({ openSell() {} });',
};
const mock = { name: 'explore-mocks', setup(b) {
  const map = [[/supabaseClient$/, 'supabase'], [/AppUserContext$/, 'appUser'], [/explore\/ExploreTabBar$/, 'tabbar'], [/ExploreChatCount$/, 'chatCount'],
    [/explore\/ShopBell$/, 'bell'], [/lib\/ratings$/, 'ratings'], [/lib\/worldAccess$/, 'worldAccess'], [/world\/WorldHome$/, 'worldHome'], [/ratings\/RatingParts$/, 'ratingParts'], [/lib\/sell$/, 'sell']];
  for (const [filter, key] of map) b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
  b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'js', contents: mocks[args.path] }));
} };
const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-explore-kinds-'));
const outfile = path.join(tmp, 'explore.mjs');
await build({
  stdin: { resolveDir: process.cwd(), loader: 'js', contents: `
    export { default as Explore } from '@/pages/Explore';
    export { visibleKinds, kindsCopy } from '@/lib/exploreKinds';
    export { saveSnapshot, loadSnapshot } from '@/lib/offlineStore';
  ` },
  outfile, bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic',
  alias: { '@': path.join(process.cwd(), 'src') }, plugins: [mock], logLevel: 'silent',
});
const local = path.join(process.cwd(), '.explore-kinds-bundle.mjs');
await copyFile(outfile, local);
const mod = await import(pathToFileURL(local));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const KINDS = ['all', 'food', 'goods', 'home', 'merchants'].map((key) => ({ key, label: key }));
const keys = (listed) => mod.visibleKinds(KINDS, listed).map((k) => k.key);

let root;
let container;
async function mount() {
  container = win.document.createElement('div');
  win.document.body.appendChild(container);
  root = createRoot(container);
  root.render(React.createElement(MemoryRouter, { initialEntries: ['/explore'] }, React.createElement(mod.Explore)));
}
function unmount() {
  root?.unmount();
  container?.remove();
  root = null;
}
const chips = () => [...container.querySelectorAll('[data-testid="explore-categories"] [role="tab"]')].map((b) => b.textContent);
const selected = () => container.querySelector('[data-testid="explore-categories"] [role="tab"][aria-selected="true"]')?.textContent;
const tab = (name) => [...container.querySelectorAll('[data-testid="explore-categories"] [role="tab"]')].find((b) => b.textContent === name);
const feedKinds = () => globalThis.calls.filter(([n]) => n === 'explore_feed' || n === 'explore_search').map(([, a]) => a?.p_kind ?? null);

try {
  assert.deepEqual(keys(null), ['all', 'food', 'goods', 'home', 'merchants'], 'not known: every category, as before');
  assert.deepEqual(keys([]), ['all'], 'nothing listed: All alone');
  assert.deepEqual(keys(['food', 'goods', 'home']), ['all', 'food', 'goods'], 'only home sellers listed: Home sellers would be All again');
  assert.deepEqual(keys(['food', 'goods', 'home', 'merchants']), ['all', 'food', 'goods', 'home', 'merchants']);
  assert.deepEqual(keys(['goods', 'merchants']), ['all', 'goods', 'merchants'], 'only businesses: Merchants (their storefronts) stays');
  assert.equal(mod.kindsCopy(null), 'explore:kinds');
  assert.equal(mod.kindsCopy('Malaysia'), 'explore:kinds:Malaysia', 'one copy per country');
  passed('Which categories are offered: food and goods when listed; home sellers and merchants only when both are');

  // Today's Explore: 16 listings, all from home sellers, 12 of them food.
  await mount();
  await sleep(500);
  assert.ok(globalThis.calls.some(([n]) => n === 'explore_kinds'), 'Explore asks which categories have listings');
  assert.deepEqual(chips(), ['All', 'Food/drinks', 'Goods']);
  assert.equal(selected(), 'All');
  tab('Food/drinks').click();
  await sleep(300);
  assert.equal(selected(), 'Food/drinks');
  assert.equal(feedKinds().at(-1), 'food', 'Food/drinks asks for food');
  passed('Explore today: All, Food/drinks and Goods; Home sellers and Merchants (nothing to add) are left out');

  // Kept on the device: opened again with no answer, the kept categories show at once.
  await sleep(2300); // copies are written at most every 2 seconds
  assert.deepEqual(mod.loadSnapshot('explore:kinds')?.data, ['food', 'goods', 'home'], 'the answer is kept on the device');
  unmount();
  globalThis.kindsAnswer = () => new Promise(() => {}); // no answer (no connection)
  await mount();
  await sleep(300);
  assert.deepEqual(chips(), ['All', 'Food/drinks', 'Goods'], 'opened again: the kept categories, no flash of all five');
  unmount();
  localStorage.clear();
  globalThis.kindsAnswer = async () => ({ data: null, error: { message: 'Failed to fetch' } });
  await mount();
  await sleep(400);
  assert.deepEqual(chips(), ['All', 'Food/drinks', 'Goods', 'Home sellers', 'Merchants'], 'nothing known or kept: every category, as before');
  unmount();
  passed('The last answer is kept on the device (Explore opens with the right categories, offline too); none known: every category');

  // A category no longer on offer goes back to All.
  localStorage.clear();
  mod.saveSnapshot('explore:kinds', ['food', 'goods', 'home', 'merchants']);
  let answer;
  globalThis.kindsAnswer = () => new Promise((resolve) => { answer = resolve; });
  globalThis.calls = [];
  await mount();
  await sleep(300);
  assert.deepEqual(chips(), ['All', 'Food/drinks', 'Goods', 'Home sellers', 'Merchants'], 'from the kept copy');
  tab('Home sellers').click();
  await sleep(200);
  assert.equal(selected(), 'Home sellers');
  answer({ data: ['food', 'goods', 'home'], error: null });
  await sleep(400);
  assert.deepEqual(chips(), ['All', 'Food/drinks', 'Goods']);
  assert.equal(selected(), 'All', 'Home sellers went: back to All');
  assert.equal(feedKinds().at(-1), null, 'and the listings are everything again');
  unmount();
  passed('A category that is no longer on offer goes back to All');

  console.log(`${passes} explore-kinds checks passed`);
} finally {
  unmount();
  await rm(tmp, { recursive: true, force: true });
  await rm(local, { force: true });
}
process.exit(0);
