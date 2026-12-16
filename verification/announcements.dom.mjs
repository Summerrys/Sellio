// Admin → Announcements (/admin/announcements, 17 Dec 2026) and the unsubscribe page
// (/unsubscribe?t=…), with stand-ins for the database's functions (supabase/pending/
// announcements.sql; their own checks are verification/announcements.sql). Covers what the page
// shows from announcement_reach (people by audience and country, alerts, inboxes, who's left
// out), the words and their limits, the page it opens, Test to me, Review & send, scheduling,
// quiet hours, the Sent list (read by, Edit, Cancel it), the page before the database part exists,
// and anyone but an admin; and the unsubscribe link: off at once, back on, a link that isn't one.
// Run: node verification/announcements.dom.mjs /tmp/sellio-verification   (jsdom installed there)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, rm, copyFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://sellio.sg/admin/announcements', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLButtonElement', 'DocumentFragment', 'Node', 'Event',
  'CustomEvent', 'KeyboardEvent', 'FocusEvent', 'NodeFilter', 'MouseEvent', 'PointerEvent', 'MutationObserver', 'sessionStorage', 'localStorage', 'navigator',
  'getComputedStyle', 'history', 'location']) {
  if (win[key]) Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = win.requestAnimationFrame.bind(win);
globalThis.cancelAnimationFrame = win.cancelAnimationFrame.bind(win);
win.scrollTo = () => {};
const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { MemoryRouter, Routes, Route } = await import('react-router-dom');
const act = React.act;
const h = React.createElement;

const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-announcements-'));
const local = path.join(process.cwd(), '.announcements-bundle.mjs');
const mocks = {
  clients: [
    'export const getSupabase = async () => ({ rpc: async (name, args) => globalThis.rpcHandler(name, args) });',
    "export const SUPABASE_URL = 'https://project.example.invalid';",
  ].join('\n'),
  profile: 'export const useAppUser = () => globalThis.appUserState; export const cookieUtils = { get: () => null, set() {}, remove() {}, clear() {} };',
  toast: 'const push = (kind) => (m, o) => (globalThis.toasts ||= []).push(o?.description ? [kind, m, o.description] : [kind, m]); export const toast = Object.assign(push("info"), { error: push("error"), success: push("success"), warning: push("warning") });',
  tabbar: "export default function TabBar() { return null; } export const TAB_BAR_SPACE = '80px';",
};
const plugin = { name: 'announcements-fixtures', setup(builder) {
  for (const [filter, key] of [[/supabaseClient$/, 'clients'], [/AppUserContext$/, 'profile'], [/^sonner$/, 'toast'], [/ExploreTabBar$/, 'tabbar']]) {
    builder.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
  }
  builder.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'js', contents: mocks[args.path], resolveDir: process.cwd() }));
} };

let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const q = (sel) => document.body.querySelector(sel);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const settle = async (ms = 0) => { await act(async () => { await sleep(ms); }); };
const click = async (el) => { assert.ok(el, 'button there'); await act(async () => { el.dispatchEvent(new win.MouseEvent('click', { bubbles: true })); }); await settle(); };
const typeInto = async (field, value) => {
  assert.ok(field, 'field there');
  const proto = field.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  await act(async () => { setter.call(field, value); field.dispatchEvent(new win.Event('input', { bubbles: true })); });
};
const button = (label) => [...document.body.querySelectorAll('button')].find((b) => text(b) === label);
const lastToast = () => (globalThis.toasts || []).at(-1);

const DAY = 86400000;
const GROUPS = [
  { audience: 'business', country: 'MY', people: 3, phone: 0, inbox: 2, waiting: 0, off: 0 },
  { audience: 'business', country: 'SG', people: 8, phone: 1, inbox: 8, waiting: 0, off: 1 },
  { audience: 'buyers', country: 'MY', people: 4, phone: 1, inbox: 4, waiting: 0, off: 0 },
  { audience: 'buyers', country: 'SG', people: 14, phone: 2, inbox: 13, waiting: 2, off: 0 },
  { audience: 'home', country: 'MY', people: 2, phone: 0, inbox: 2, waiting: 0, off: 0 },
  { audience: 'home', country: 'SG', people: 9, phone: 2, inbox: 8, waiting: 0, off: 0 },
];
const later = new Date(Date.now() + 3 * DAY).toISOString();
const SENT = { id: 'a-sent', status: 'sent', title: 'Sellio has a new app on Google Play', message: 'Same Sellio, same account.', link: null,
  audience: 'alerts', countries: [], push: true, email: false, send_at: '2026-12-16T12:40:22Z', sent_at: '2026-12-16T12:40:22Z',
  people: 6, phone: 6, inbox: 0, skipped: 0, read: 5, emails: { sent: 0, failed: 0, waiting: 0, skipped: 0 } };
const SCHEDULED = { id: 'a-later', status: 'scheduled', title: 'Weekend treats near you', message: 'Fresh bakes from home bakers.', link: '/store/h1-bakes',
  audience: 'home', countries: ['SG'], push: true, email: true, send_at: later, sent_at: null, people: null, phone: null, inbox: null, skipped: null, read: 0,
  emails: { sent: 0, failed: 0, waiting: 0, skipped: 0 } };

let calls = [];
let isAdmin = true;
let setUp = true;
let list = [];
let answers = {};
globalThis.rpcHandler = async (name, args) => {
  calls.push([name, args]);
  if (name === 'am_i_sellio_admin') return { data: isAdmin, error: null };
  if (!setUp && name.startsWith('announcement_')) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + name } };
  if (name === 'announcement_reach') return { data: { groups: GROUPS, me: 'boss@sellio.sg', my_phone: true, send_now_at: new Date().toISOString() }, error: null };
  if (name === 'announcement_list') return { data: list, error: null };
  if (answers[name]) return answers[name](args);
  return { data: null, error: null };
};

try {
  await build({
    stdin: {
      resolveDir: process.cwd(), loader: 'js',
      contents: "export { default as AnnouncementsAdmin } from '@/components/admin/AnnouncementsAdmin'; export { default as Unsubscribe } from '@/pages/Unsubscribe'; export * as lib from '@/lib/announcements';",
    },
    outfile: path.join(tmp, 'announcements.mjs'), bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic',
    alias: { '@': path.join(process.cwd(), 'src') }, plugins: [plugin], logLevel: 'silent',
  });
  await copyFile(path.join(tmp, 'announcements.mjs'), local);
  const { AnnouncementsAdmin, Unsubscribe, lib } = await import(pathToFileURL(local));

  // What the page works out.
  assert.deepEqual(lib.reachOf(GROUPS, 'everyone', ['SG', 'MY']), { people: 40, phone: 6, inbox: 37, waiting: 2, off: 1 });
  assert.deepEqual(lib.reachOf(GROUPS, 'buyers', ['SG']), { people: 14, phone: 2, inbox: 13, waiting: 2, off: 0 });
  assert.equal(lib.audienceLine('home', ['SG', 'MY', 'ID']), 'Home sellers in Singapore, Malaysia and Indonesia');
  assert.equal(lib.audienceLine('alerts', []), 'Everyone with phone alerts on');
  assert.equal(lib.sellioPath('https://www.sellio.sg/store/kopi?x=1'), '/store/kopi?x=1');
  assert.equal(lib.sellioPath('sellio.sg/listing/12'), '/listing/12');
  assert.equal(lib.sellioPath('/explore'), '/explore');
  for (const bad of ['https://evil.example/store/x', 'sellio.sg.evil.example/x', '//evil.example', 'javascript:alert(1)', 'explore', '/a b']) {
    assert.equal(lib.sellioPath(bad), null, bad);
  }
  assert.equal(lib.fromSgInput('2026-12-19T10:00').toISOString(), '2026-12-19T02:00:00.000Z');
  assert.equal(lib.sgInputValue('2026-12-19T02:00:00Z'), '2026-12-19T10:00');
  assert.equal(lib.formatWhen('2026-12-19T02:00:00Z'), 'Sat 19 Dec, 10:00 am');
  assert.equal(lib.formatWhen('2026-12-16T12:40:22Z'), 'Wed 16 Dec, 8:40 pm');
  assert.equal(lib.inQuietHours('2026-12-18T14:00:00Z'), true, '10 pm');
  assert.equal(lib.inQuietHours('2026-12-18T00:59:00Z'), true, '8:59 am');
  assert.equal(lib.inQuietHours('2026-12-18T01:00:00Z'), false, '9 am');
  assert.equal(lib.inQuietHours('2026-12-18T13:59:00Z'), false, '9:59 pm');
  assert.equal(lib.notThereYet({ code: 'PGRST202' }), true);
  assert.equal(lib.notThereYet({ code: '42501' }), false);
  passed('the page’s sums: reach by audience and country, who it’s for, Sellio links only, Singapore time, quiet hours');

  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const show = async () => {
    await act(async () => { root.render(null); });
    await act(async () => { root.render(h(MemoryRouter, null, h(AnnouncementsAdmin))); });
    await settle(20);
  };

  // Anyone but an admin.
  isAdmin = false; globalThis.appUserState = { appUser: { email: 'b1@mail.sg' } };
  await show();
  assert.match(text(q('[data-testid="announcements-denied"]')), /for Sellio’s admins/);
  assert.equal(calls.some(([n]) => n.startsWith('announcement_')), false, 'nothing asked of the database');
  passed('anyone but an admin sees that the page is for admins, and nothing is loaded');

  // Before the database part exists.
  isAdmin = true; setUp = false; globalThis.appUserState = { appUser: { email: 'boss@sellio.sg' } };
  await show();
  assert.match(text(q('[data-testid="announce-not-set-up"]')), /Not switched on yet/);
  assert.equal(q('[data-testid="announce-test"]').disabled, true);
  assert.equal(q('[data-testid="announce-review"]').disabled, true);
  passed('before the database part exists: "Not switched on yet", and nothing can be sent');

  // An admin.
  setUp = true; calls = []; list = [SCHEDULED, SENT];
  await show();
  assert.equal(text(q('[data-testid="announce-people"]')), '40 people');
  assert.match(text(q('[data-testid="announce-audience-buyers"]')), /Buyers\s*18 people/);
  assert.match(text(q('[data-testid="announce-audience-home"]')), /Home sellers\s*11 people/);
  assert.match(text(q('[data-testid="announce-country-SG"]')), /Singapore\s*31 people/);
  assert.match(text(q('[data-testid="announce-country-ID"]')), /Indonesia\s*0 people/);
  assert.equal(text(q('[data-testid="announce-left-out"]')), '2 had one in the last 3 days · 1 turned off Offers & news: not counted.');
  const channels = text(q('[data-testid="announce-channels"]'));
  assert.match(channels, /For all 40, in Notifications/);
  assert.match(channels, /6 of them have alerts on/);
  assert.match(channels, /37 inboxes, from noreply@sellio\.sg/);
  assert.equal(text(q('[data-testid="announce-tab-sent"]')), 'Sent · 2');
  await click(q('[data-testid="announce-country-MY"]'));
  await click(q('[data-testid="announce-audience-buyers"]'));
  assert.equal(text(q('[data-testid="announce-people"]')), '14 people');
  await click(q('[data-testid="announce-country-MY"]'));
  await click(q('[data-testid="announce-audience-everyone"]'));
  assert.equal(text(q('[data-testid="announce-people"]')), '40 people');
  passed('reach: people, alerts and inboxes for each choice, and who’s left out');

  // The words.
  assert.equal(q('[data-testid="announce-review"]').disabled, true, 'nothing written yet');
  assert.equal(q('[data-testid="announce-test"]').disabled, true);
  await typeInto(q('[data-testid="announce-title"]'), 'x'.repeat(51));
  await typeInto(q('[data-testid="announce-text"]'), 'Fresh bakes from home bakers across Singapore.');
  assert.equal(q('[data-testid="announce-review"]').disabled, true);
  assert.equal(text(q('[data-testid="announce-problem"]')), 'The title can be 50 characters at most.');
  assert.match(text(q('[data-testid="announce-message"]')), /51\/50/);
  await typeInto(q('[data-testid="announce-title"]'), '  Weekend   treats near you ');
  assert.equal(q('[data-testid="announce-review"]').disabled, false);
  assert.equal(q('[data-testid="announce-problem"]'), null);
  const preview = text(q('[data-testid="announce-phone-preview"]'));
  assert.match(preview, /Sellio\s*·\s*Offers & news\s*·\s*now/);
  assert.match(preview, /Weekend treats near you\s*Fresh bakes from home bakers across Singapore\./);
  passed('the words: limits counted as they’re saved (one line), the phone’s preview follows');

  // What it opens.
  assert.match(text(q('[data-testid="announce-opens"]')), /Opens\s*Explore/);
  await click(q('[data-testid="announce-opens"]'));
  await click(q('[data-testid="announce-link-custom"]'));
  await typeInto(q('[data-testid="announce-link-input"]'), 'https://evil.example/x');
  assert.match(text(q('[role="dialog"]')), /That isn’t a page on sellio\.sg\./);
  assert.equal(q('[data-testid="announce-link-done"]').disabled, true);
  await typeInto(q('[data-testid="announce-link-input"]'), 'https://www.sellio.sg/store/kopi?x=1');
  assert.equal(q('[data-testid="announce-link-done"]').disabled, false);
  await click(q('[data-testid="announce-link-done"]'));
  assert.match(text(q('[data-testid="announce-opens"]')), /Opens\s*sellio\.sg\/store\/kopi\?x=1/);
  passed('what it opens: Explore, Start selling, or a pasted sellio.sg link (nothing else)');

  // Test to me.
  answers.announcement_test = (args) => ({ data: { in_app: true, phone: !!args.p_push, email: !!args.p_email, to: 'boss@sellio.sg' }, error: null });
  await click(q('[data-testid="announce-test"]'));
  await settle(10);
  assert.deepEqual(calls.filter(([n]) => n === 'announcement_test').at(-1)[1],
    { p_title: 'Weekend treats near you', p_message: 'Fresh bakes from home bakers across Singapore.', p_link: '/store/kopi?x=1', p_push: true, p_email: false });
  assert.deepEqual(lastToast(), ['success', 'Sent to you in your notifications and as a phone alert.']);
  await click(q('[data-testid="announce-email"]'));
  await click(q('[data-testid="announce-test"]'));
  await settle(10);
  assert.equal(calls.filter(([n]) => n === 'announcement_test').at(-1)[1].p_email, true);
  assert.deepEqual(lastToast(), ['success', 'Sent to you in your notifications, as a phone alert and by email to boss@sellio.sg.']);
  passed('Test to me: the same words to the admin only, and what reached them');

  // Review & send (in quiet hours it's scheduled for 9 am instead).
  const quiet = lib.inQuietHours(new Date());
  assert.equal(text(q('[data-testid="announce-quiet"]')), quiet ? 'It’s between 10 pm and 9 am in Singapore, so it goes out at 9 am.' : 'Nothing goes out between 10 pm and 9 am: it waits until 9 am.');
  await click(q('[data-testid="announce-review"]'));
  const sheet = text(q('[data-testid="announce-review-sheet"]'));
  assert.match(sheet, quiet ? /Schedule for 40 people\?/ : /Send to 40 people\?/);
  assert.match(sheet, quiet ? /Everyone in Singapore and Malaysia · at 9:00 am \(quiet hours now\)/ : /Everyone in Singapore and Malaysia · now/);
  const dialog = text(q('[role="dialog"]'));
  assert.match(dialog, /In the app\s*40 people/);
  assert.match(dialog, /Phone alert\s*6 people/);
  assert.match(dialog, /Email\s*37 inboxes/);
  assert.match(dialog, /Opens\s*sellio\.sg\/store\/kopi\?x=1/);
  assert.match(dialog, /Once it’s sent, it can’t be taken back from phones or inboxes\./);
  answers.announcement_send = (args) => {
    const sent = { ...SCHEDULED, id: 'a-new', title: args.p_title, status: quiet ? 'scheduled' : 'sent', people: 40, phone: 6, inbox: 37,
      send_at: new Date().toISOString(), sent_at: quiet ? null : new Date().toISOString() };
    list = [sent, ...list];
    return { data: sent, error: null };
  };
  await click(q('[data-testid="announce-send"]'));
  await settle(20);
  assert.deepEqual(calls.filter(([n]) => n === 'announcement_send').at(-1)[1], {
    p_title: 'Weekend treats near you', p_message: 'Fresh bakes from home bakers across Singapore.', p_link: '/store/kopi?x=1', p_audience: 'everyone',
    p_countries: ['SG', 'MY'], p_push: true, p_email: true, p_send_at: null, p_id: null });
  assert.match(lastToast()[1], quiet ? /^Scheduled for / : /^Sent to 40 people\.$/);
  assert.equal(q('[data-testid="announce-review-sheet"]'), null, 'the sheet closes');
  assert.ok(q('[data-testid="announce-sent-a-new"]'), 'the Sent list, with it');
  assert.equal(text(q('[data-testid="announce-tab-sent"]')), 'Sent · 3');
  passed(quiet ? 'Review & send in quiet hours: shown as scheduled for 9 am, then in the list' : 'Review & send: what goes where, then it’s in the Sent list');

  // The Sent list.
  const old = text(q('[data-testid="announce-sent-a-sent"]'));
  assert.match(old, /Sent\s*Wed 16 Dec, 8:40 pm/);
  assert.match(old, /Everyone with phone alerts on · 6 people · Opens Notifications/);
  assert.match(old, /In the app\s*6\s*Phone\s*6\s*Email\s*—/);
  assert.match(old, /Read by 5\s*83%/);
  const waiting = text(q('[data-testid="announce-sent-a-later"]'));
  assert.match(waiting, new RegExp(`Scheduled\\s*${lib.formatWhen(later).replace(/[()]/g, '\\$&')}`));
  assert.match(waiting, /Home sellers in Singapore · Opens sellio\.sg\/store\/h1-bakes/);
  passed('the Sent list: when, who, how it went (read by), scheduled ones with Edit and Cancel it');

  // Edit a scheduled one.
  await click(q('[data-testid="announce-sent-a-later"] [data-testid="announce-edit"]'));
  assert.match(text(q('[data-testid="announce-editing"]')), /Changing the one scheduled for /);
  assert.equal(q('[data-testid="announce-title"]').value, 'Weekend treats near you');
  assert.equal(q('[data-testid="announce-later"]').value, lib.sgInputValue(later));
  assert.equal(q('[data-testid="announce-audience-home"]').getAttribute('aria-pressed'), 'true');
  await typeInto(q('[data-testid="announce-title"]'), 'Weekend treats, all of them');
  await click(q('[data-testid="announce-review"]'));
  assert.ok(button('Save changes'), 'Save changes');
  answers.announcement_send = (args) => ({ data: { ...SCHEDULED, title: args.p_title }, error: null });
  await click(button('Save changes'));
  await settle(20);
  const edited = calls.filter(([n]) => n === 'announcement_send').at(-1)[1];
  assert.equal(edited.p_id, 'a-later');
  assert.equal(edited.p_title, 'Weekend treats, all of them');
  assert.equal(edited.p_send_at, lib.fromSgInput(lib.sgInputValue(later)).toISOString());
  assert.deepEqual([edited.p_audience, edited.p_countries, edited.p_link, edited.p_email], ['home', ['SG'], '/store/h1-bakes', true]);
  passed('Edit: the scheduled one in the composer, saved in place');

  // Cancel it.
  await click(q('[data-testid="announce-sent-a-later"] [data-testid="announce-cancel"]'));
  assert.match(text(q('[role="dialog"]')), /Cancel this announcement\?/);
  answers.announcement_cancel = () => { list = list.map((i) => (i.id === 'a-later' ? { ...i, status: 'cancelled', cancelled_at: new Date().toISOString() } : i)); return { data: {}, error: null }; };
  await click(q('[data-testid="announce-cancel-confirm"]'));
  await settle(20);
  assert.deepEqual(calls.filter(([n]) => n === 'announcement_cancel').at(-1)[1], { p_id: 'a-later' });
  assert.deepEqual(lastToast(), ['success', 'Cancelled. It won’t go out.']);
  assert.match(text(q('[data-testid="announce-sent-a-later"]')), /^Cancelled/);
  passed('Cancel it: asked first, then cancelled');

  // Schedule one, at a time in quiet hours.
  await click(q('[data-testid="announce-tab-new"]'));
  await typeInto(q('[data-testid="announce-title"]'), 'Late one');
  await typeInto(q('[data-testid="announce-text"]'), 'Sleep well');
  await click(q('[data-testid="announce-when-later"]'));
  assert.match(q('[data-testid="announce-later"]').value, /T10:00$/, 'tomorrow, 10 am to start with');
  const lateValue = `${lib.sgInputValue(Date.now() + 2 * DAY).slice(0, 10)}T23:30`;
  await typeInto(q('[data-testid="announce-later"]'), lateValue);
  assert.equal(text(q('[data-testid="announce-quiet"]')), 'That’s between 10 pm and 9 am, so it goes out at 9 am.');
  assert.equal(text(q('[data-testid="announce-review"]')), 'Review & schedule');
  await click(q('[data-testid="announce-review"]'));
  assert.match(text(q('[data-testid="announce-review-sheet"]')), /Schedule for 40 people\?.*moved to 9:00 am \(quiet hours\)/);
  answers.announcement_send = () => ({ data: { ...SCHEDULED, id: 'a-late', status: 'scheduled', send_at: lib.fromSgInput(lateValue).toISOString() }, error: null });
  await click(q('[data-testid="announce-send"]'));
  await settle(20);
  const scheduled = calls.filter(([n]) => n === 'announcement_send').at(-1)[1];
  assert.equal(scheduled.p_send_at, lib.fromSgInput(lateValue).toISOString());
  assert.equal(scheduled.p_id, null);
  assert.match(lastToast()[1], /^Scheduled for /);
  await click(q('[data-testid="announce-tab-new"]'));
  await typeInto(q('[data-testid="announce-title"]'), 'Too far');
  await typeInto(q('[data-testid="announce-text"]'), 'Later');
  await click(q('[data-testid="announce-when-later"]'));
  await typeInto(q('[data-testid="announce-later"]'), `${lib.sgInputValue(Date.now() + 70 * DAY).slice(0, 10)}T10:00`);
  assert.equal(text(q('[data-testid="announce-problem"]')), 'Schedule it within the next 60 days.');
  assert.equal(q('[data-testid="announce-review"]').disabled, true);
  passed('Schedule: a Singapore date and time, quiet hours said, within 60 days');

  // A refusal from the database is shown as it is; anything else in plain words.
  await typeInto(q('[data-testid="announce-later"]'), `${lib.sgInputValue(Date.now() + 2 * DAY).slice(0, 10)}T10:00`);
  await click(q('[data-testid="announce-review"]'));
  answers.announcement_send = () => ({ data: null, error: { code: '22023', message: 'Choose at least one country.' } });
  await click(q('[data-testid="announce-send"]'));
  await settle(10);
  assert.deepEqual(lastToast(), ['error', 'Couldn’t send it', 'Choose at least one country.']);
  assert.ok(q('[data-testid="announce-review-sheet"]'), 'the sheet stays open');
  answers.announcement_send = () => ({ data: null, error: { code: '42P01', message: 'relation "app.announcements" does not exist' } });
  await click(q('[data-testid="announce-send"]'));
  await settle(10);
  assert.equal(lastToast()[1], 'Couldn’t send it');
  assert.match(lastToast()[2], /^Something went wrong on Sellio’s side, not yours\./);
  assert.ok(q('[data-testid="announce-review-sheet"]'), 'the sheet stays open');
  passed('a refusal from the database is shown, anything else in plain words, and nothing is lost');

  await act(async () => { root.render(null); });

  // The unsubscribe link.
  const TOKEN = '0123456789abcdef0123456789abcdef';
  const page = async (search) => {
    await act(async () => { root.render(null); });
    await act(async () => { root.render(h(MemoryRouter, { initialEntries: [`/unsubscribe${search}`] }, h(Routes, null, h(Route, { path: '/unsubscribe', element: h(Unsubscribe) })))); });
    await settle(20);
  };
  calls = [];
  let on = true;
  answers.offers_by_token = (args) => { on = !!args.p_on; return { data: { ok: args.p_token === TOKEN, on, email: 'h…@mail.sg' }, error: null }; };
  await page(`?t=${TOKEN}`);
  assert.deepEqual(calls.at(-1), ['offers_by_token', { p_token: TOKEN, p_on: false }], 'off as the page opens');
  const off = text(q('[data-testid="unsubscribe-off"]'));
  assert.match(off, /Offers & news\s*You’re unsubscribed/);
  assert.match(off, /h…@mail\.sg won’t get offers and news from Sellio any more\./);
  assert.match(off, /Emails about your account and orders still come\./);
  await click(q('[data-testid="unsubscribe-change"]'));
  await settle(10);
  assert.deepEqual(calls.at(-1), ['offers_by_token', { p_token: TOKEN, p_on: true }]);
  assert.match(text(q('[data-testid="unsubscribe-on"]')), /Offers & news is back on.*h…@mail\.sg will get offers and news again, at most one every 3 days\./);
  await click(q('[data-testid="unsubscribe-change"]'));
  await settle(10);
  assert.deepEqual(calls.at(-1), ['offers_by_token', { p_token: TOKEN, p_on: false }]);
  assert.ok(q('[data-testid="unsubscribe-off"]'));
  passed('the unsubscribe link: off as it opens (no sign-in), back on and off again with a tap');

  calls = [];
  await page('?t=not-a-token');
  assert.match(text(q('[data-testid="unsubscribe-invalid"]')), /This link isn’t working/);
  assert.equal(calls.length, 0, 'nothing asked for a link that can’t be one');
  await page(`?t=${'f'.repeat(32)}`);
  assert.ok(q('[data-testid="unsubscribe-invalid"]'), 'a link the database doesn’t know');
  let fails = 1;
  answers.offers_by_token = (args) => (fails-- > 0 ? Promise.reject(new Error('offline')) : { data: { ok: true, on: !!args.p_on, email: 'h…@mail.sg' }, error: null });
  await page(`?t=${TOKEN}`);
  assert.match(text(q('[data-testid="unsubscribe-error"]')), /Couldn’t reach Sellio/);
  await click(button('Try again'));
  await settle(20);
  assert.ok(q('[data-testid="unsubscribe-off"]'), 'tried again');
  passed('the unsubscribe link: a link that isn’t one, and no connection');

  await act(async () => { root.unmount(); });
  console.log(passes + ' announcement checks passed');
} finally {
  await rm(local, { force: true });
  await rm(tmp, { recursive: true, force: true });
  dom.window.close();
}
