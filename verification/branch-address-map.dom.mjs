// The business set-up's branch step shows the address on the map as it's typed (Alvin, 20 Nov 2026: "the address did not
// show the map while I key in that we have in the free home seller interface"): since 31 Dec 2026 on Sellio's own map, with
// the shop's pin on it, which is kept with the set-up's answers and saved once the shop is there. What the pin does when
// the address changes, and what is saved, are src/lib/branchPlace.js; the map itself is verification/signup-place.browser.mjs.
// Run: node verification/branch-address-map.dom.mjs   (jsdom installed in /tmp/sellio-verification)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, rm, copyFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire('/tmp/sellio-verification/package.json');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/Onboarding', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'DocumentFragment', 'Node', 'Event',
  'MouseEvent', 'MutationObserver', 'sessionStorage', 'localStorage', 'navigator', 'getComputedStyle']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = win.requestAnimationFrame.bind(win);
globalThis.cancelAnimationFrame = win.cancelAnimationFrame.bind(win);
win.ResizeObserver = globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
console.warn = () => {};
const React = await import('react');
const { createRoot } = await import('react-dom/client');
const act = React.act;
globalThis.__h = React.createElement;

const AMPANG = [101.712, 3.159], SULTAN = [101.7, 3.143], BESIDE = [101.7121, 3.1591], STREET = [101.72, 3.16];
globalThis.asked = [];
globalThis.finds = async (words) => (/^offline/.test(words) ? Promise.reject(new Error('no answer')) : /Ampang/.test(words) ? [{ name: '12 Jalan Ampang', at: AMPANG, kind: 'door' }] : /Sultan/.test(words) ? [{ name: '1 Jalan Sultan', at: SULTAN, kind: 'door' }] : /Street/.test(words) ? [{ name: 'A Street', at: STREET, kind: 'street' }] : []);
const stubs = {
  search: 'export const findAddress = async (words, { country }) => { globalThis.asked.push([words, country]); return globalThis.finds(words); };',
  glimpse: 'export default function PlaceGlimpse({ shop, at, area }) { return globalThis.__h("div", { "data-testid": "place-glimpse", "data-at": at.join(), "data-shop": shop.name }, area); }',
  picker: 'export default function ShopPlacePicker({ save, onSaved }) { return globalThis.__h("button", { type: "button", "data-testid": "picker", onClick: async () => { await save({ at: globalThis.spot, area: "By hand" }); onSaved(); } }, "map"); }',
  access: 'export const useShopPlacesOpen = () => globalThis.placesOpen !== false; export const useWorldHome = () => false;',
};
const mock = { name: 'stand-ins', setup(b) {
  for (const [filter, key] of [[/lib\/addressSearch$/, 'search'], [/home\/PlaceGlimpse$/, 'glimpse'], [/home\/ShopPlacePicker$/, 'picker'], [/lib\/worldAccess$/, 'access']]) b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
  b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'js', resolveDir: process.cwd(), contents: stubs[args.path] }));
} };
const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-branch-map-')), local = path.join(process.cwd(), '.branch-address-map-step.mjs');
let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const wait = (ms) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
const type = (field, value) => act(async () => {
  assert.ok(field, 'the address box is there');
  Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value').set.call(field, value);
  field.dispatchEvent(new win.Event('input', { bubbles: true }));
});

try {
  const entry = path.join(tmp, 'entry.jsx'), outfile = path.join(tmp, 'step.mjs');
  await writeFile(entry, "export { default as Step2Business } from '@/components/onboarding/Step2Business';\nexport * as rules from '@/lib/branchPlace';\n");
  await build({ entryPoints: [entry], outfile, bundle: true, packages: 'external', format: 'esm', plugins: [mock],
    platform: 'node', jsx: 'automatic', loader: { '.js': 'jsx' }, alias: { '@': path.join(process.cwd(), 'src') }, define: { 'import.meta.env': '{}' }, logLevel: 'silent' });
  await copyFile(outfile, local);
  const { Step2Business, rules } = await import(pathToFileURL(local));

  // ── What the pin does when the address changes, and what is saved ──────────────────────
  const { follow, placeToSave, addressKey } = rules, door = { at: AMPANG, area: '12 Jalan Ampang' }, other = { at: SULTAN, area: '1 Jalan Sultan' };
  const typed = { ...door, by: 'address', door: AMPANG }, hand = { at: BESIDE, area: 'By hand', by: 'hand', door: AMPANG }, bare = { at: STREET, area: 'By hand', by: 'hand' }, shops = { at: AMPANG, area: 'Ampang', by: 'shop' };
  assert.deepEqual(follow(undefined, door), typed); assert.equal(follow(typed, null), null); assert.equal(follow(typed, undefined), null); assert.equal(follow(null, null), null);
  assert.deepEqual(follow(typed, other), { ...other, by: 'address', door: SULTAN });
  passed('The pin stands where the address is, and goes when the address isn’t on the map');
  assert.deepEqual(follow(hand, door), hand); assert.deepEqual(follow(hand, undefined), hand); assert.equal(follow(hand, null), null); assert.equal(follow(hand, other).by, 'address');
  assert.deepEqual(follow(bare, null), bare); assert.equal(follow(bare, door).by, 'address');
  passed('Moved by hand, it stays while the address is the same door, and goes along with another');
  assert.deepEqual(follow(shops, null), shops); assert.deepEqual(follow(shops, { at: BESIDE, area: 'x' }), { ...shops, door: BESIDE }); assert.equal(follow(shops, other).by, 'address');
  passed('A shop’s own place stays until another address is typed');
  const where = { address: '12 Jalan Ampang', country: 'Malaysia' }, placeFor = addressKey(where.address, where.country);
  assert.deepEqual(await placeToSave({ ...where, place: hand, placeFor }), { at: BESIDE, area: 'By hand' }); assert.equal(await placeToSave({ ...where, place: shops, placeFor }), null); assert.equal(await placeToSave({ ...where, place: null, placeFor }), null);
  assert.equal(globalThis.asked.length, 0, 'nothing is looked up twice'); assert.deepEqual(await placeToSave(where), door); assert.deepEqual(await placeToSave({ ...where, place: { ...other, by: 'address', door: SULTAN }, placeFor: 'Malaysia|1 Jalan Sultan' }), door);
  assert.equal(await placeToSave({ address: '', country: 'Malaysia' }), null); assert.equal(await placeToSave({ address: 'offline street 9', country: 'Malaysia' }), null);
  passed('What is saved: the pin they saw, or their address’s when they went on before it was looked up; never an old address’s');

  // ── The step ───────────────────────────────────────────────────────────────────────────
  globalThis.asked = []; let form = { country: 'Malaysia', businessName: 'Kopi Corner', businessType: 'f&b' }, sent = 0;
  const Page = () => { const [data, set] = React.useState(form); form = data; return React.createElement(Step2Business, { formData: data, updateFormData: (more) => set((was) => ({ ...was, ...more })), nextStep() { sent += 1; }, prevStep() {} }); };
  const host = document.createElement('div'); document.body.appendChild(host); let root = createRoot(host);
  await act(async () => { root.render(React.createElement(Page)); });
  const address = () => host.querySelector('textarea[name="address"]'), pin = () => host.querySelector('[data-testid="place-glimpse"]'), part = () => host.querySelector('[data-testid="branch-place"]');
  assert.ok(!part(), 'no map before an address'); await type(address(), '12 J'); await wait(850); assert.ok(!part(), 'nor for a few letters'); assert.equal(globalThis.asked.length, 0);
  passed('No map until there is an address to look for');

  await type(address(), '12 Jalan Ampang'); await wait(850);
  assert.deepEqual(globalThis.asked, [['12 Jalan Ampang', 'Malaysia']], 'looked up once, in the country picked in step 1'); assert.equal(pin()?.dataset.at, AMPANG.join()); assert.equal(pin().dataset.shop, 'Kopi Corner');
  assert.match(part().textContent, /Shoppers near you will find you here\. Is the pin on your door\?Move the pin$/);
  const after = (a, b) => Boolean(a.compareDocumentPosition(b) & win.Node.DOCUMENT_POSITION_FOLLOWING), hours = [...host.querySelectorAll('h3')].find((x) => x.textContent.includes('Operating Hours'));
  assert.ok(after(address(), part()) && after(part(), hours), 'under the address, before the opening hours'); assert.equal(form.place.by, 'address');
  passed('Typing the branch address puts the shop’s pin on the map, under the address');

  await act(async () => part().querySelector('[data-testid="branch-place-move"]').click()); globalThis.spot = BESIDE; await act(async () => host.querySelector('[data-testid="picker"]').click()); await wait(20);
  assert.equal(pin().dataset.at, BESIDE.join()); assert.ok(!host.querySelector('[data-testid="picker"]')); assert.deepEqual(form.place, { at: BESIDE, area: 'By hand', by: 'hand', door: AMPANG });
  await type(address(), '12 Jalan Ampang, Level 3'); await wait(850); assert.equal(pin().dataset.at, BESIDE.join()); assert.equal(form.placeFor, 'Malaysia|12 Jalan Ampang, Level 3');
  passed('A pin moved by hand is kept, also when the floor is added to the address');

  await type(address(), 'Some Street 4'); await wait(850); assert.ok(!pin()); assert.match(part().textContent, /^We couldn’t find this address on the map\.Set the pin$/); assert.equal(form.place, null);
  await act(async () => part().querySelector('[data-testid="branch-place-set"]').click()); globalThis.spot = STREET; await act(async () => host.querySelector('[data-testid="picker"]').click()); await wait(20); assert.equal(pin().dataset.at, STREET.join());
  passed('An address the map only knows the street of says so, and the pin is set by hand');

  const asked = globalThis.asked.length, open = async (with_) => { await act(async () => root.unmount()); form = with_; root = createRoot(host); await act(async () => { root.render(React.createElement(Page)); }); await wait(850); };
  await open({ ...form, address: 'Some Street 4' }); assert.equal(pin()?.dataset.at, STREET.join()); assert.equal(sent, 0); assert.equal(globalThis.asked.length, asked);
  passed('Coming back to the step looks nothing up again');

  await open({ country: 'Malaysia', address: '12 Jalan Ampang', noPlace: true }); assert.ok(!part());
  globalThis.placesOpen = false; await open({ country: 'Malaysia', address: '12 Jalan Ampang' }); assert.ok(!part()); assert.equal(globalThis.asked.length, asked);
  passed('Left out for a shop taken off the map, and while sellers have no place to set');

  await act(async () => root.unmount());
  console.log(`\n${passes} branch address map checks passed`);
} finally {
  await rm(tmp, { recursive: true, force: true });
  await rm(local, { force: true });
}
