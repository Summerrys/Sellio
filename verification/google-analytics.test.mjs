// Google Analytics (Alvin, 2 Jan 2027): index.html's #sellio-google-analytics, run as the page runs it, with a clock
// the test moves and a stand-in for Google's tag that behaves as the real one did on 2 Jan 2027 (see
// google-analytics.browser.mjs): it reads its off switch as it takes each event, and counts a change of address by
// itself 1 s later, with both whole addresses.
// 1. Nothing at all without a valid Allow, in the apps, at other addresses, on storefronts or in shops' workspaces.
// 2. Each public and sign-up page is counted once, after 1.6 s, with a clean address, title and referrer. What the tag does
//    as it starts up is for the start page, privacy and terms, and for visits from a Google ad.
// 3. An address with a sign-in part is never counted, and no such part, phone number or link reaches the tag.
// 4. Moving about the app: each page once; Google's own count of it never; back from a page that isn't measured.
// 5. What the tag may do by itself: on the start page, privacy and terms only.
// 6. Allow on the cookie bar starts it at once; Decline ends it and removes its cookies, and so does a lapsed Allow.
// 7. With a build: every website page carries the script once; nothing in dist-app (the apps) names it.
// Run from the app root after installing jsdom into a temporary directory:
// npm install --prefix /tmp/sellio-verification --no-save --ignore-scripts jsdom@26.1.0
// node verification/google-analytics.test.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const app = process.cwd();
const require = createRequire(path.join(process.argv[2] || app, 'package.json'));
const { JSDOM, CookieJar } = require('jsdom');

const ID = 'G-1E8QCDD5BC';
const OFF = `ga-disable-${ID}`;
const TAG = `https://www.googletagmanager.com/gtm.js?id=${ID}`;
const DAY = 24 * 60 * 60 * 1000;
let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const plain = (value) => JSON.parse(JSON.stringify(value));

const SCRIPT = /<script id="sellio-google-analytics">([\s\S]*?)<\/script>/;
const source = await readFile(path.join(app, 'index.html'), 'utf8');
const code = source.match(SCRIPT)?.[1];
assert.ok(code, 'index.html has the #sellio-google-analytics script');
const pixel = source.match(/<script id="sellio-openai-pixel">([\s\S]*?)<\/script>/)[1];
const body = (text, name) => text.match(new RegExp(`var ${name} = function \\(\\) \\{([\\s\\S]*?)\\n        \\};`))?.[1].replace(/\bd\.cookie/g, 'document.cookie');
assert.equal(body(code, 'allowed'), body(pixel, 'allowed'), "allowed() is the Pixel's");
assert.equal(body(code, 'inApp'), body(pixel, 'inApp'), "inApp() is the Pixel's");

const consent = (analytics, { age = 1000, life = 180 * DAY } = {}) => {
  const updatedAt = Date.now() - age;
  return { version: 1, analytics, updatedAt, expiresAt: updatedAt + life };
};
const allowed = consent(true);

// A page whose head runs the script. at(ms) moves its clock; hits are what the tag would send.
function visit(address, { cookie = allowed, app: platform = null, referrer = '', title = 'A page', others = '', blocked = false } = {}) {
  const url = address.startsWith('http') ? address : `https://sellio.sg${address}`;
  const cookieJar = new CookieJar();
  if (cookie) cookieJar.setCookieSync(`sellio_cookie_consent=${encodeURIComponent(typeof cookie === 'string' ? cookie : JSON.stringify(cookie))}; Path=/`, url);
  for (const one of others ? others.split(' ') : []) cookieJar.setCookieSync(`${one}; Path=/; Domain=sellio.sg`, url);
  const hits = [];
  let now = 0;
  let next = 1;
  const timers = new Map();
  const { window } = new JSDOM(`<!doctype html><html><head><script>${code}</script><title>${title}</title></head><body></body></html>`, {
    url, runScripts: 'dangerously', cookieJar, ...(referrer ? { referrer } : {}),
    beforeParse(w) {
      if (platform) w.Capacitor = { isNativePlatform: () => true, getPlatform: () => platform };
      w.setTimeout = (run, ms = 0) => { timers.set(next, { at: now + ms, run }); return next++; };
      w.clearTimeout = (id) => { timers.delete(id); };
    },
  });
  const at = (ms) => {
    const until = now + ms;
    for (;;) {
      const due = [...timers].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      timers.delete(due[0]);
      now = Math.max(now, due[1].at);
      due[1].run();
    }
    now = until;
  };
  const scripts = () => [...window.document.querySelectorAll('script[src]')].filter((script) => script.src.includes('google'));

  // Google's tag, once its script is on the page.
  const page = { window, hits, at, scripts, set: {}, configured: false };
  const take = (args) => {
    const [command, first, second] = Array.from(args);
    if (command === 'set') Object.assign(page.set, first);
    if (command === 'js') { page.configured = true; if (page.set.send_page_view !== false) send('page_view', {}); }
    if (command === 'event') {
      send(first, second || {});
      if (second?.event_callback) page.starting ? page.starting.push(second.event_callback) : second.event_callback();
    }
    assert.ok(['set', 'js', 'event'].includes(command), `a command the stand-in knows: ${command}`);
  };
  const send = (name, { event_callback: _, ...params }) => {
    if (window[OFF] === true) return;
    hits.push(plain({ name, page_location: window.location.href.split('#')[0], page_title: window.document.title, page_referrer: window.document.referrer, ...Object.fromEntries(Object.entries(page.set).filter(([key]) => key.startsWith('page_'))), ...params }));
  };
  page.send = send;
  page.load = () => {
    const [tag] = scripts();
    if (!tag || blocked || page.loaded) return;
    page.loaded = true;
    page.starting = []; // while it starts up, it calls back last
    for (const args of window.dataLayer.splice(0)) take(args);
    window.dataLayer.push = (...all) => { all.forEach(take); return 0; };
    let seen = window.location.href;
    const changed = () => window.setTimeout(() => {
      const was = seen;
      seen = window.location.href;
      if (seen !== was) send('page_view', { page_location: seen, page_referrer: was, its_own: true });
    }, 1000);
    for (const name of ['pushState', 'replaceState']) {
      const change = window.history[name];
      window.history[name] = function (...args) { change.apply(window.history, args); changed(); };
    }
    window.addEventListener('popstate', changed);
    window.addEventListener('pagehide', () => send('user_engagement', {}));
    tag.onload();
    send('scroll', {}); // a page that fits the screen counts as scrolled to its end
    for (const back of page.starting.splice(0)) back();
    page.starting = null;
    at(0);
  };
  page.go = (to, { replace = false, title: shown } = {}) => { // as react-router does, the title a moment after
    window.history[replace ? 'replaceState' : 'pushState']({}, '', to);
    if (shown) window.document.title = shown;
  };
  page.choose = (analytics) => { // the cookie bar: the cookie, then its event (src/lib/cookieConsent.js)
    const choice = consent(analytics, { age: 0 });
    window.document.cookie = `sellio_cookie_consent=${encodeURIComponent(JSON.stringify(choice))}; Path=/`;
    window.dispatchEvent(new window.CustomEvent('sellio:cookie-consent-change', { detail: choice }));
  };
  page.settle = () => { at(1600); page.load(); at(3000); };
  return page;
}
const views = (page) => page.hits.filter((hit) => hit.name === 'page_view').map((hit) => hit.page_location);
const ready = (page) => new Promise((resolve) => { page.window.document.readyState === 'loading' ? page.window.document.addEventListener('DOMContentLoaded', () => resolve(page)) : resolve(page); });
const open = async (address, options) => { const page = await ready(visit(address, options)); page.settle(); return page; };
function expectNothing(page, label) {
  assert.equal(page.scripts().length, 0, `${label}: no script of Google's`);
  assert.equal(page.window.dataLayer, undefined, `${label}: no dataLayer`);
  assert.deepEqual(page.hits, [], `${label}: nothing sent`);
}

// 1. Where nothing happens.
for (const [label, cookie] of [
  ['no choice yet', null], ['declined', consent(false)], ['a lapsed Allow', consent(true, { age: 2000, life: 1000 })],
  ['a choice kept too long', consent(true, { life: 400 * DAY })], ['another consent version', { ...allowed, version: 2 }],
  ['analytics not a boolean', { ...allowed, analytics: 'true' }], ['a broken cookie', '{not-json'],
]) {
  const page = await open('/', { cookie });
  expectNothing(page, label);
  assert.equal(Object.hasOwn(page.window.history, 'pushState'), false, `${label}: history is left alone`);
}
for (const platform of ['android', 'ios']) expectNothing(await open('/', { app: platform }), `the ${platform} app`);
for (const host of ['sellio-f1t.pages.dev', 'abc123.sellio-f1t.pages.dev', 'www.sellio.sg', 'sellio.apptelier.sg', 'localhost:5173', 'sellio.sg.example.com']) {
  expectNothing(await open(`https://${host}/`), host);
}
for (const where of ['/store/beijing-dumplings', '/order/beijing-dumplings/t1', '/courier/SECRETLINK', '/unsubscribe', '/delete-account', '/r/ABC123', '/Dashboard', '/Orders', '/Counter', '/KitchenDisplay', '/TenantSettings', '/explore/me', '/explore/chats/42', '/explore/purchases/42', '/Chats', '/admin/shops', '/listing', '/listing/1/2']) {
  expectNothing(await open(where), where);
}
passed("nothing without a valid Allow, in the apps, at other addresses, on storefronts or in shops' workspaces");

// 2. Each page once.
for (const [where, counted, title] of [
  ['/', '/', 'A page'], ['/privacy', '/privacy', 'A page'], ['/terms/', '/terms', 'A page'], ['/explore', '/explore', 'A page'],
  ['/Explore', '/explore', 'A page'], ['/listing/35a9f64c-eef8-445d-a43a-44f27ecd65b2', '/listing/35a9f64c-eef8-445d-a43a-44f27ecd65b2', 'A page'],
  ['/Auth', '/auth', 'Sign in · Sellio'], ['/auth?join=1', '/auth', 'Sign in · Sellio'], ['/Join', '/join', 'Sign up · Sellio'], ['/Account', '/account', 'Account · Sellio'],
  ['/?utm_source=google&utm_medium=cpc&gclid=abc-1&gad_source=1&ref=FRIEND&like=5&utm_term=laksa%20near%20me', '/?utm_source=google&utm_medium=cpc&gclid=abc-1&gad_source=1&utm_term=laksa%20near%20me', 'A page'],
  ['/explore?like=5&fbclid=x', '/explore', 'A page'], ['/#pricing', '/', 'A page'],
  ['/explore?gclid=abc-1&like=5', '/explore?gclid=abc-1', 'A page'], ['/Auth?gbraid=abc-1', '/auth?gbraid=abc-1', 'Sign in · Sellio'],
]) {
  const page = await open(where);
  assert.equal(page.scripts().length, 1, `${where}: the tag once`);
  assert.equal(page.scripts()[0].src, TAG, `${where}: Google's own, for the sellio.sg property, Google-only (not a Tag Manager container)`);
  const startsEnabled = /^\/(privacy|terms)?(\?|$)/.test(counted) || /[?&]g(clid|braid)=/.test(where);
  assert.deepEqual(page.hits, ['page_view', ...(startsEnabled ? ['scroll'] : [])].map((name) => ({ name, page_location: `https://sellio.sg${counted}`, page_title: title, page_referrer: '' })), where);
  assert.deepEqual([page.set.send_page_view, page.set.allow_google_signals, page.set.allow_ad_personalization_signals], [false, false, false], `${where}: no page view of its own, no ads made personal`);
}
{
  const page = await ready(visit('/'));
  page.at(1599);
  assert.equal(page.scripts().length, 0, 'the tag loads once the visitor has been there 1.6 s, after the page itself');
  page.at(1);
  assert.equal(page.scripts().length, 1);
  const gone = await ready(visit('/'));
  gone.at(600);
  gone.go('/explore', { replace: true, title: 'Explore' }); // a signed-in visitor: the start page moves on to Explore
  gone.settle();
  assert.deepEqual(views(gone), ['https://sellio.sg/explore'], 'a page only passed through is not counted');
  const noTag = await open('/', { blocked: true });
  noTag.go('/explore');
  noTag.settle();
  assert.deepEqual([noTag.scripts().length, noTag.hits.length], [1, 0], "an ad blocker stops Google's script: asked for once, and nothing breaks");
}
passed('each public and sign-up page once, with a clean address and its own title');

for (const [referrer, sent] of [
  ['https://www.google.com/', 'https://www.google.com/'], ['https://chatgpt.com/', 'https://chatgpt.com/'],
  ['https://accounts.google.com/', ''], ['https://buy.stripe.com/', ''], ['https://gzktuteedbtnaxfdylyu.supabase.co/', ''],
  ['https://sellio.sg/', 'https://sellio.sg/'], ['https://sellio.sg/Auth?token=SECRET', 'https://sellio.sg/auth'],
  ['https://sellio.sg/courier/SECRET', ''], ['https://sellio.sg/store/beijing-dumplings', ''],
]) {
  const page = await open('/explore', { referrer });
  assert.equal(page.hits[0].page_referrer, sent, `from ${referrer}`);
}
passed("the referrer: other sites as they are, Sellio's pages without their details, not signing in or paying on the way");

// 3. Private addresses.
for (const where of ['/Auth?token=cs_live_SECRET', '/Auth?token=SECRET', '/Account?token=cs_live_SECRET', '/Join?token_hash=SECRET&type=magiclink', '/Auth?type=recovery', '/Auth#access_token=SECRET&refresh_token=SECRET', '/#access_token=SECRET', '/?error=x&error_description=SECRET', '/Auth?code=SECRET', '/explore?email=SECRET']) {
  expectNothing(await open(where), where);
}
{
  const page = await ready(visit('/Auth?token=SECRET&type=magiclink'));
  page.at(900);
  page.go('/Auth', { replace: true }); // the page takes the link's token and cleans the address
  page.settle();
  assert.deepEqual(views(page), ['https://sellio.sg/auth'], 'counted once the address is clean');
  page.go('/Account?token=cs_live_SECRET');
  page.settle();
  page.go('/explore', { title: 'Explore' });
  page.settle();
  assert.deepEqual(views(page), ['https://sellio.sg/auth', 'https://sellio.sg/explore']);
  assert.ok(!JSON.stringify([page.hits, page.set]).includes('SECRET'), 'nothing of the private addresses reached the tag');
}
passed('an address with a sign-in part is never counted, nor sent with the pages around it');

// 4. Moving about the app.
{
  const page = await open('/explore', { title: 'Explore' });
  page.go('/listing/1', { title: 'Laksa' });
  page.settle();
  page.go('/explore/chats/42?token=SECRET', { title: 'Chat · Sellio' });
  page.settle();
  page.go('/store/beijing-dumplings', { title: 'Beijing Dumplings' });
  page.settle();
  page.go('/explore', { title: 'Explore' });
  page.settle();
  page.go('/explore', { title: 'Explore' }); // a window opened over the page: the same address
  page.settle();
  assert.deepEqual(page.hits, [
    { name: 'page_view', page_location: 'https://sellio.sg/explore', page_title: 'Explore', page_referrer: '' },
    { name: 'page_view', page_location: 'https://sellio.sg/listing/1', page_title: 'Laksa', page_referrer: 'https://sellio.sg/explore' },
    { name: 'page_view', page_location: 'https://sellio.sg/explore', page_title: 'Explore', page_referrer: 'https://sellio.sg/listing/1' },
  ], "each page once, none of Google's own counts, nothing from the chat or the shop");
  assert.equal(page.scripts().length, 1, 'the tag is loaded once');
}
{
  const page = await open('/listing/1');
  for (const n of [2, 3, 4, 5]) { page.go(`/listing/${n}`, { replace: true }); page.at(700); } // swiping through the feed
  page.settle();
  assert.deepEqual(views(page), ['https://sellio.sg/listing/1', 'https://sellio.sg/listing/5'], 'the item stayed on, not the ones swiped past');
  page.go('/explore');
  page.settle();
  page.window.history.back(); // (jsdom goes back on the page's clock)
  page.settle();
  assert.deepEqual(views(page).slice(2), ['https://sellio.sg/explore', 'https://sellio.sg/listing/5'], 'Back counts the page gone back to, once');
}
passed("moving about the app: each page once, never Google's own count of it");

// 5. What the tag may do by itself. (Its link, form and scroll events ask the same switch.)
const may = (page) => { const before = page.hits.length; page.send('its own event', {}); return page.hits.length > before; };
for (const [where, yes] of [['/', true], ['/privacy', true], ['/terms', true], ['/explore', false], ['/listing/1', false], ['/Auth', false], ['/Join', false], ['/Account', false]]) {
  const page = await open(where);
  assert.equal(may(page), yes, `${where}: its own events ${yes ? 'count' : 'do not'}`);
  page.go('/Dashboard');
  assert.equal(may(page), false, `${where}, moving on: disabled before the address changes`);
  page.settle();
  assert.equal(may(page), false, `${where}, then the shop workspace`);
}
{
  const page = await open('/');
  page.window.history.pushState({ sellioOverlay: true }, '');
  assert.equal(may(page), true, 'a window opened over the start page changes nothing');
  page.window.location.hash = '#pricing';
  page.at(0);
  assert.equal(may(page), false, 'a link within the page: disabled until the tag has looked at the address');
  page.settle();
  assert.equal(may(page), true);
  assert.equal(views(page).length, 1, 'the same page is not counted again');
  const leaving = (from) => { const before = from.hits.length; from.window.dispatchEvent(new from.window.Event('pagehide')); return from.hits.slice(before).map((hit) => [hit.name, hit.page_location]); };
  const auth = await open('/Auth');
  assert.deepEqual(leaving(auth), [['user_engagement', 'https://sellio.sg/auth']], 'leaving: how long the page was looked at');
  const shop = await open('/explore');
  shop.go('/Orders');
  assert.deepEqual(leaving(shop), [], 'leaving on the way to a page that is not measured');
  shop.settle();
  assert.deepEqual(leaving(shop), [], "leaving the shop's workspace");
  const kept = await open('/Auth');
  kept.window.dispatchEvent(new kept.window.Event('pagehide'));
  kept.window.dispatchEvent(Object.assign(new kept.window.Event('pageshow'), { persisted: true }));
  assert.equal(may(kept), false, 'shown again from memory: disabled again');
}
{
  const page = await ready(visit('/Auth'));
  page.at(1600);
  const push = page.window.dataLayer.push;
  page.load();
  assert.equal(page.window[OFF], true, "disabled again once the tag has taken the page view (its event_callback)");
  assert.notEqual(page.window.dataLayer.push, push);
  const slow = await ready(visit('/Auth'));
  slow.at(1600);
  slow.load();
  slow.window.dataLayer.push = () => 0; // a tag that never calls back
  slow.go('/Join');
  slow.at(1600);
  assert.equal(slow.window[OFF], false);
  slow.at(1000);
  assert.equal(slow.window[OFF], true, 'and after a second in any case');
}
passed('Google\'s own events (links, forms, scrolling) on the start page, privacy and terms only; the time spent as the visitor leaves');

// 6. The cookie bar.
const cookies = (page) => page.window.document.cookie.split('; ').map((cookie) => cookie.split('=')[0]).filter((name) => name !== 'sellio_cookie_consent').sort();
{
  const page = await open('/', { cookie: null });
  expectNothing(page, 'before Allow');
  page.choose(true);
  assert.equal(page.scripts().length, 1, 'Allow: the tag loads at once');
  page.load();
  assert.deepEqual(views(page), ['https://sellio.sg/'], 'and this page is counted');
  for (const name of ['_ga', '_ga_1E8QCDD5BC', '_gcl_aw', '_gcl_gs', 'app_session']) page.window.document.cookie = `${name}=1; Path=/; Domain=.sellio.sg`;
  page.window.document.cookie = '_gcl_au=1; Path=/';
  page.choose(false);
  assert.deepEqual(cookies(page), ['app_session'], "Decline removes Google's cookies and no others");
  assert.equal(may(page), false, 'Decline: disabled at once');
  page.go('/explore');
  page.settle();
  page.go('/');
  page.settle();
  assert.equal(views(page).length, 1, 'nothing more is counted');
  page.choose(true);
  assert.deepEqual([page.scripts().length, views(page).length], [1, 2], 'Allow again: counted again, the tag still loaded once');
}
{
  const page = await open('/store/beijing-dumplings', { cookie: null });
  page.choose(true);
  expectNothing(page, 'Allow on a page that is not measured');
  page.go('/explore');
  page.settle();
  assert.deepEqual(views(page), ['https://sellio.sg/explore'], 'then the first measured page');
  const late = await open('/explore');
  late.go('/listing/1');
  late.at(500);
  late.choose(false); // while a page is still settling
  late.settle();
  assert.deepEqual(views(late), ['https://sellio.sg/explore']);
}
for (const [label, cookie] of [['a lapsed Allow', consent(true, { age: 2000, life: 1000 })], ['no choice', null], ['declined', consent(false)]]) {
  const page = await open('/store/beijing-dumplings', { cookie, others: '_ga=1 _ga_1E8QCDD5BC=1 _gcl_aw=1 _gallery=1 app_session=1' });
  assert.deepEqual(cookies(page), ['_gallery', 'app_session'], `${label}: cookies left from before go`);
}
passed('the cookie bar: Allow starts it at once; Decline, or a lapsed Allow, ends it and removes its cookies');

// 7. The build, when there is one.
const built = await stat(path.join(app, 'dist/index.html')).then(() => true, () => false);
if (built) {
  for (const file of ['dist/index.html', 'dist/privacy/index.html', 'dist/terms/index.html', 'dist/app.html', 'dist/store.html', 'dist/explore.html']) {
    const html = await readFile(path.join(app, file), 'utf8');
    assert.equal(html.split('<script id="sellio-google-analytics">').length, 2, `${file}: the script once`);
    assert.equal(html.match(SCRIPT)[1], code, `${file}: as written in index.html`);
    assert.ok(html.indexOf('id="sellio-google-analytics"') < html.indexOf('</head>'), `${file}: in the head`);
  }
  const traces = [];
  const scan = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await scan(full);
      else if (/\.(?:html|js|css|json)$/.test(entry.name) && /googletagmanager|sellio-google-analytics|G-1E8QCDD5BC/.test(await readFile(full, 'utf8'))) traces.push(full);
    }
  };
  await scan(path.join(app, 'dist-app'));
  assert.deepEqual(traces, [], 'dist-app names neither the tag nor the property');
  const policy = await readFile(path.join(app, 'dist/privacy/index.html'), 'utf8');
  for (const word of ['Google Analytics', '<code>_ga</code>', `<code>_ga_${ID.slice(2)}</code>`, '<code>_gcl</code>', 'https://policies.google.com/technologies/partner-sites']) {
    assert.ok(policy.includes(word), `the Privacy Policy names ${word}`);
  }
  passed('build: every website page has the script once in the head; the apps carry none; the Privacy Policy names it and its cookies');
} else {
  console.log('SKIP build checks (no dist/: run npm run build first)');
}

console.log(`\n${passes} checks passed`);
