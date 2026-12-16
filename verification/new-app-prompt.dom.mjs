// "Sellio has a new app" (Alvin, 16 Dec 2026: A, the sheet): only in the first Android app
// (com.base6985959ce9aaceadb8b7cc41.app), once the move is on (src/lib/newApp.js NEW_APP_MOVE_ON),
// at a calm moment; "Later" asks again the next day, "Get the new app" opens sg.sellio.app's
// Google Play page and asks again in 3 days; the first app stops asking for a rating meanwhile.
// Run: node verification/new-app-prompt.dom.mjs   (jsdom installed in /tmp/sellio-verification)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, rm, copyFile, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire('/tmp/sellio-verification/package.json');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/explore/me', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLTextAreaElement', 'DocumentFragment', 'Node', 'Event',
  'CustomEvent', 'KeyboardEvent', 'FocusEvent', 'NodeFilter', 'MouseEvent', 'MutationObserver', 'sessionStorage', 'localStorage', 'navigator', 'getComputedStyle', 'history', 'location']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = win.requestAnimationFrame.bind(win);
globalThis.cancelAnimationFrame = win.cancelAnimationFrame.bind(win);
win.scrollTo = () => {};
const React = await import('react');
const { createRoot } = await import('react-dom/client');
const act = React.act;

const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-new-app-'));
const local = path.join(process.cwd(), '.new-app-bundle.mjs');
const nativeApp = path.join(process.cwd(), 'src/lib/nativeApp.js');
const mocks = {
  clients: [
    'export const getSupabase = async () => ({ rpc: async (name, args) => globalThis.rpcHandler(name, args) });',
    "export const SUPABASE_URL = 'https://project.example.invalid';",
  ].join('\n'),
  profile: 'export const cookieUtils = { clear() {} }; export const useAppUser = () => globalThis.appUserState;',
  toast: 'export const toast = Object.assign(() => {}, { error() {}, success() {} }); export const Toaster = () => null;',
  shared: "export const BOTTOM_INSET = '0px'; export const timeAgo = () => '5 min ago';",
  tabbar: "export default function TabBar() { return null; } export const TAB_BAR_SPACE = '80px';",
  // The phone's report of the app it is (its package name): globalThis.appInfo, set per check.
  capapp: "export const App = { getInfo: async () => { if (!globalThis.appInfo) throw new Error('not available'); return globalThis.appInfo; } };",
  // The real nativeApp, but an outside page opened is only noted (jsdom can't go there).
  native: `export * from ${JSON.stringify(nativeApp)}; export function openOutside(href) { (globalThis.openedOutside ||= []).push(href); }`,
};
const plugin = { name: 'new-app-fixtures', setup(builder) {
  for (const [filter, key] of [[/supabaseClient$/, 'clients'], [/AppUserContext$/, 'profile'], [/^sonner$/, 'toast'],
    [/(^|\/)shared$/, 'shared'], [/ExploreTabBar$/, 'tabbar'], [/^@capacitor\/app$/, 'capapp'], [/lib\/nativeApp$/, 'native']]) {
    builder.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
  }
  builder.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'js', contents: mocks[args.path], resolveDir: process.cwd() }));
} };

let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const click = async (el) => { await act(async () => { el.dispatchEvent(new win.MouseEvent('click', { bubbles: true })); }); };
const buttonNamed = (label) => [...document.body.querySelectorAll('button')].find((b) => text(b) === label);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const settle = async (ms = 0) => { await act(async () => { await sleep(ms); }); };
const sheetOpen = () => !!document.querySelector('[data-testid="new-app-sheet"]');
const FIRST = 'com.base6985959ce9aaceadb8b7cc41.app';
const NEW = 'sg.sellio.app';
const NEW_LISTING = 'https://play.google.com/store/apps/details?id=sg.sellio.app';
const android = (id) => { win.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }; globalThis.appInfo = id ? { id, version: '2.0', build: '400' } : null; };
const website = () => { delete win.Capacitor; globalThis.appInfo = null; };
const goTo = (pathname) => win.history.pushState({}, '', pathname);

try {
  await build({
    stdin: {
      resolveDir: process.cwd(), loader: 'js',
      contents: [
        "export { default as NewAppPrompt, NewAppSheet } from '@/components/feedback/NewAppPrompt';",
        "export { default as AppRatingPrompt } from '@/components/feedback/AppRatingPrompt';",
        "export * as newApp from '@/lib/newApp';",
        "export * as feedback from '@/lib/appFeedback';",
        "export { resetAppTextForTests, appTextReady } from '@/lib/appText';",
        "export { handleAndroidBack } from '@/lib/useBackToClose';",
      ].join('\n'),
    },
    outfile: path.join(tmp, 'new-app.mjs'), bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic',
    alias: { '@': path.join(process.cwd(), 'src') }, plugins: [plugin], logLevel: 'silent',
  });
  await copyFile(path.join(tmp, 'new-app.mjs'), local);
  const { NewAppPrompt, NewAppSheet, AppRatingPrompt, newApp, feedback, resetAppTextForTests, appTextReady, handleAndroidBack } = await import(pathToFileURL(local));

  async function show(element) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(element); });
    return async () => { await act(async () => root.unmount()); host.remove(); document.body.innerHTML = ''; };
  }

  // ── What it knows ───────────────────────────────────────────────────────────────────────────
  assert.equal(newApp.FIRST_APP_ID, FIRST);
  assert.equal(newApp.NEW_APP_ID, NEW);
  assert.equal(newApp.NEW_APP_LISTING, NEW_LISTING);
  assert.equal(newApp.LATER_MS, 20 * 3600 * 1000);
  assert.equal(newApp.GOT_IT_MS, 3 * 24 * 3600 * 1000);
  passed('the first app, the new one, its Google Play page; again the next day, or in 3 days after "Get the new app"');

  // ── Who is asked ────────────────────────────────────────────────────────────────────────────
  localStorage.clear();
  website();
  assert.equal(await newApp.askToMoveNow({ on: true }), false, 'the website');
  android(FIRST);
  assert.equal(await newApp.askToMoveNow({ on: true }), true, 'the first app');
  assert.equal(await newApp.askToMoveNow({ on: false }), false, 'the move not on yet');
  assert.equal(await newApp.askToMoveNow(), newApp.NEW_APP_MOVE_ON, 'by default, as the switch says');
  android(NEW);
  assert.equal(await newApp.askToMoveNow({ on: true }), false, 'the new app itself');
  android(null);
  assert.equal(await newApp.askToMoveNow({ on: true }), false, "the phone can't say which app");
  win.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' };
  globalThis.appInfo = { id: NEW, version: '2.0', build: '1' };
  assert.equal(await newApp.askToMoveNow({ on: true }), false, 'the iPhone app');
  android(FIRST);
  const t0 = Date.UTC(2026, 11, 17, 2);
  newApp.snoozeMove(newApp.LATER_MS, t0);
  assert.equal(await newApp.askToMoveNow({ on: true, now: t0 + newApp.LATER_MS - 1 }), false, 'not before its time');
  assert.equal(await newApp.askToMoveNow({ on: true, now: t0 + newApp.LATER_MS }), true, 'when its time comes');
  passed('asked only in the first Android app, once the move is on and its time has come (never the website, the new app or the iPhone)');

  // ── The sheet ───────────────────────────────────────────────────────────────────────────────
  website();
  let laters = 0; let gets = 0;
  let close = await show(React.createElement(NewAppSheet, { open: true, onLater: () => { laters++; }, onGet: () => { gets++; } }));
  assert.equal(text(document.querySelector('#new-app-title')), 'Sellio has a new app');
  assert.equal(document.querySelector('[role="dialog"]').getAttribute('aria-labelledby'), 'new-app-title');
  assert.match(text(document.body), /Same Sellio, same account\./);
  assert.deepEqual([...document.querySelectorAll('.sellio-move-label')].map(text), ['This app', 'New app']);
  const steps = [...document.querySelectorAll('.sellio-move-step')];
  assert.deepEqual(steps.map((li) => text(li.querySelector('.sellio-move-step-n'))), ['1', '2', '3']);
  assert.deepEqual(steps.map((li) => text(li.querySelector('.sellio-move-step-title'))), ['Install the new app', 'Sign in as you do now', 'Delete this app']);
  assert.deepEqual(steps.map((li) => text(li.querySelector('.sellio-move-step-line'))),
    ['It’s on Google Play', 'Your shop, orders and chats are all there', 'So alerts don’t come twice']);
  assert.equal(document.querySelector('.sellio-move-hero').getAttribute('aria-hidden'), 'true', 'the drawing is left out for screen readers');
  await click(buttonNamed('Get the new app'));
  assert.equal(gets, 1);
  await click(buttonNamed('Later'));
  assert.equal(laters, 1);
  let handled;
  await act(async () => { handled = handleAndroidBack(); });
  assert.equal(handled, true);
  assert.equal(laters, 2, "Android's Back is Later");
  await close();
  passed('the sheet: the move drawn, three numbered steps, Get the new app, Later (Back too)');

  for (const [language, title, get, later] of [
    ['zh', 'Sellio 推出了新应用', '获取新应用', '稍后'],
    ['ms', 'Sellio ada aplikasi baharu', 'Dapatkan aplikasi baharu', 'Nanti'],
    ['id', 'Sellio punya aplikasi baru', 'Dapatkan aplikasi baru', 'Nanti'],
  ]) {
    resetAppTextForTests({ choice: language });
    await appTextReady({ timeout: 5000 });
    close = await show(React.createElement(NewAppSheet, { open: true, onLater() {}, onGet() {} }));
    assert.equal(text(document.querySelector('#new-app-title')), title, language);
    assert.ok(buttonNamed(get), `${language}: ${get}`);
    assert.ok(buttonNamed(later), `${language}: ${later}`);
    await close();
  }
  resetAppTextForTests();
  passed('in the language the person set (中文, BM, ID)');

  // ── When it asks ────────────────────────────────────────────────────────────────────────────
  const prompt = (props = {}) => React.createElement(NewAppPrompt, { on: true, settleMs: 5, retryMs: 10, retries: 6, ...props });
  localStorage.clear(); android(FIRST); goTo('/explore/me'); globalThis.openedOutside = [];
  close = await show(prompt());
  assert.equal(sheetOpen(), false, 'not at once');
  await settle(40);
  assert.equal(sheetOpen(), true, 'a moment after Sellio opens, on a calm page');
  let before = Date.now();
  await click(buttonNamed('Later'));
  await settle(5);
  assert.equal(sheetOpen(), false);
  let after = newApp.askAfter();
  assert.ok(after >= before + newApp.LATER_MS && after <= Date.now() + newApp.LATER_MS, 'Later: again the next day');
  await act(async () => { document.dispatchEvent(new win.Event('visibilitychange')); });
  await settle(40);
  assert.equal(sheetOpen(), false, 'back on screen the same day: not again');
  await close();
  passed('a moment after Sellio opens, at a calm moment; Later asks again the next day, not when Sellio comes back on screen');

  localStorage.clear(); android(FIRST); goTo('/orders');
  close = await show(prompt());
  await settle(30);
  assert.equal(sheetOpen(), false, 'not while taking orders');
  goTo('/explore/me');
  await settle(40);
  assert.equal(sheetOpen(), true, 'once on a calm page');
  before = Date.now();
  await click(buttonNamed('Get the new app'));
  await settle(5);
  assert.equal(sheetOpen(), false);
  assert.deepEqual(globalThis.openedOutside, [NEW_LISTING], "sg.sellio.app's Google Play page");
  after = newApp.askAfter();
  assert.ok(after >= before + newApp.GOT_IT_MS && after <= Date.now() + newApp.GOT_IT_MS, 'Get the new app: again in 3 days, to delete this one');
  await close();
  for (const busy of ['/counter', '/kitchendisplay', '/explore/cart', '/explore/chats/abc', '/auth']) {
    localStorage.clear(); goTo(busy);
    close = await show(prompt({ retries: 1 }));
    await settle(40);
    assert.equal(sheetOpen(), false, busy);
    await close();
  }
  passed('never at the counter, kitchen, orders, checkout, chats or sign-in: it waits for a calm page; Get opens the new app’s page');

  goTo('/explore/me');
  for (const [name, setup, props] of [
    ['the new app', () => android(NEW), {}],
    ['the website', () => website(), {}],
    ['the move not on', () => android(FIRST), { on: false }],
  ]) {
    localStorage.clear(); setup();
    close = await show(prompt(props));
    await settle(40);
    assert.equal(sheetOpen(), false, name);
    await close();
  }
  passed('never in the new app, on the website, or before the move is on');

  // ── No rating question in the first app while it asks people to move ────────────────────────
  globalThis.appUserState = { appUser: { email: 'mei@bakes.sg' } };
  globalThis.rpcHandler = async (name) => (name === 'app_feedback_status' ? { data: { done: false }, error: null } : { data: null, error: null });
  const rated = () => !!document.querySelector('#app-rating-title');
  const ratingAfter = async (id, moving) => {
    localStorage.clear();
    for (const day of [10, 12, 14]) feedback.noteAppDay(new Date(2026, 11, day, 9));
    android(id);
    const done = await show(React.createElement(AppRatingPrompt, { settleMs: 5, retryMs: 10, retries: 2, moving }));
    await settle(40);
    const shown = rated();
    await done();
    return shown;
  };
  assert.equal(await ratingAfter(FIRST, true), false, 'the first app, moving: no rating question');
  assert.equal(await ratingAfter(FIRST, false), true, 'the first app, not moving yet: as before');
  assert.equal(await ratingAfter(NEW, true), true, 'the new app: asks for its own rating');
  passed('while people are asked to move, the first app doesn’t ask for a rating (the new app still does)');

  // ── Mounted only in the Android app, behind the switch ──────────────────────────────────────
  const appCode = await readFile(path.join(process.cwd(), 'src/App.jsx'), 'utf8');
  assert.match(appCode, /const NewAppPrompt = lazy\(\(\) => import\('@\/components\/feedback\/NewAppPrompt'\)\);/);
  assert.match(appCode, /\{appPlatform\(\) === 'android' && NEW_APP_MOVE_ON && <Suspense fallback=\{null\}><NewAppPrompt \/><\/Suspense>\}/);
  passed('App.jsx loads it only in the Android app, and only once the move is on');

  website();
  console.log(`\nAll ${passes} new-app checks passed.`);
} finally {
  await rm(tmp, { recursive: true, force: true });
  await rm(local, { force: true });
}
