// Google Analytics, end to end in real Chrome on the built website (npm run build first), served as https://sellio.sg the
// way public/_worker.js routes it. Everything a page sends to Google is caught here and answered: nothing reaches the
// reports. By default Google's tag is a stand-in that does what the real one does; with LIVE=1 it is the real one, fetched
// from Google (Actions → Google Analytics check: GitHub's computers can reach it).
// What the real tag does by itself, seen on 2 Jan 2027 on a page with a made-up token in its address: it sent the address
// whole (only emails in it redacted), sent it again with the first form started, its # part too, sent every outside link
// followed, and 1 s after each change of address counted the new one, with the old one as its referrer. Starting up, it
// counted a page short enough to fit the screen as scrolled to its end, and, if it wasn't disabled, kept the ad's click
// (gclid) in a cookie.
// 1. The start page from a Google ad: nothing before the cookie bar's Allow; then one page view, the ad's reference kept and
//    the rest of the address not; scrolling and the Google Play link count.
// 2. Privacy and Terms: a page view each. Decline: its cookies go, and nothing more is sent.
// 3. Explore and moving about the app: each page once; a chat's address, outside links and forms never.
// 4. Signing in: nothing while the address has a token; the page once it is clean; no typed detail, form or link with it.
// 5. Storefronts, shops' workspaces, a courier's link, Sellio's app and the preview address: nothing.
// Run: node verification/google-analytics.browser.mjs /tmp/sellio-verification
// (needs playwright there, or playwright-core and a Chrome: CHROME_PATH, default /usr/bin/google-chrome)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const app = process.cwd();
const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
let chromium;
let executablePath;
try { ({ chromium } = require('playwright')); } catch {
  ({ chromium } = require('playwright-core'));
  executablePath = process.env.CHROME_PATH || '/usr/bin/google-chrome';
}

const LIVE = process.env.LIVE === '1';
const ID = 'G-1E8QCDD5BC';
const TAG = `https://www.googletagmanager.com/gtm.js?id=${ID}`;
// Made up; none of it may reach Google.
const PHONE = '91234567';
const SECRETS = ['SECRET', PHONE, 'buyer.person', 'hunter2hunter2'];
const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', ico: 'image/x-icon', woff2: 'font/woff2', mp4: 'video/mp4', webm: 'video/webm', txt: 'text/plain', xml: 'application/xml', webmanifest: 'application/manifest+json' };
const GOOGLE = /(^|\.)(google-analytics\.com|googletagmanager\.com|doubleclick\.net|googleadservices\.com|googlesyndication\.com|google\.com(\.sg)?|google\.[a-z]+)$/;

// The stand-in: what the real tag did, sent the same way (a request to /g/collect per event).
const STAND_IN = `(function () {
  var ID = '${ID}', OFF = 'ga-disable-' + ID, set = {}, here = function () { return location.href.split('#')[0]; };
  var send = function (name, params) {
    if (window[OFF] === true) return;
    document.cookie = '_ga=1; Max-Age=34560000; Path=/; Domain=.sellio.sg';
    document.cookie = '_ga_' + ID.slice(2) + '=1; Max-Age=34560000; Path=/; Domain=.sellio.sg';
    if (!live && /[?&]gclid=/.test(location.search)) document.cookie = '_gcl_aw=1; Max-Age=7776000; Path=/; Domain=.sellio.sg'; // as it starts only
    var all = Object.assign({ page_location: here(), page_title: document.title, page_referrer: document.referrer }, set, params);
    var q = new URLSearchParams({ v: 2, tid: ID, en: name, dl: all.page_location, dt: all.page_title, dr: all.page_referrer });
    Object.keys(params).forEach(function (key) { if (!/^page_|_callback$/.test(key)) q.set('ep.' + key, params[key]); });
    fetch('https://analytics.google.com/g/collect?' + q, { method: 'POST', mode: 'no-cors', keepalive: true });
  };
  var take = function (args) {
    if (args[0] === 'set') Object.assign(set, args[1]);
    if (args[0] === 'js' && set.send_page_view !== false) send('page_view', {});
    if (args[0] === 'event') { send(args[1], args[2] || {}); if (args[2] && args[2].event_callback) setTimeout(args[2].event_callback, live ? 5 : 40); }
  };
  // The first events wait for the tag to get going; it looks how far the page is scrolled before it calls back.
  var queue = window.dataLayer, waiting = queue.slice(), began = false, live = false;
  queue.push = function () { for (var i = 0; i < arguments.length; i++) began ? take(arguments[i]) : waiting.push(arguments[i]); return 0; };
  setTimeout(function () { began = true; waiting.forEach(take); live = true; setTimeout(depth, 10); }, 120);
  var seen = here(), changed = function () { setTimeout(function () { var was = seen; seen = here(); if (seen !== was) send('page_view', { page_location: seen, page_referrer: was, its_own: 1 }); }, 1000); };
  ['pushState', 'replaceState'].forEach(function (name) { var change = history[name]; history[name] = function () { change.apply(history, arguments); changed(); }; });
  addEventListener('popstate', changed);
  document.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[href]'); if (a && /^http/.test(a.href) && a.hostname !== location.hostname) send('click', { link_url: a.href, outbound: true }); }, true);
  var forms = []; document.addEventListener('focusin', function (e) { var f = e.target.form; if (f && forms.indexOf(f) < 0) { forms.push(f); send('form_start', { form_destination: f.action }); } }, true);
  var scrolled = false, depth = function () { if (!scrolled && (scrollY + innerHeight) >= document.documentElement.scrollHeight * 0.9) { scrolled = true; send('scroll', { percent_scrolled: 90 }); } };
  addEventListener('scroll', depth);
  addEventListener('pagehide', function () { send('user_engagement', {}); });
})();`;

// public/_worker.js's routing, for any host serving the build.
function fileFor(pathname) {
  if (pathname === '/') return 'index.html';
  if (pathname === '/privacy' || pathname === '/terms') return `${pathname.slice(1)}/index.html`;
  if (pathname.startsWith('/store/')) return 'store.html';
  if (pathname === '/explore' || /^\/listing\/[^/]+$/.test(pathname)) return 'explore.html';
  const name = pathname.slice(pathname.lastIndexOf('/') + 1);
  if (name.includes('.') && !name.endsWith('.html')) return decodeURIComponent(pathname.slice(1));
  return 'app.html';
}

const browser = await chromium.launch({ executablePath, headless: true });
let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };

async function newSite({ hosts = ['sellio.sg'], cookie = null, app: inApp = false, viewport = { width: 1280, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  const site = { context, tagLoads: 0, sent: [] };
  await context.exposeBinding('__sentByBeacon', (_source, entry) => { site.sent.push(entry); });
  await context.addInitScript(() => { // what a page sends as it goes isn't always seen on its way
    const beacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, data) => { window.__sentByBeacon({ url: String(url), body: typeof data === 'string' ? data : '', beacon: true }); return beacon(url, data); };
  });
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.href === TAG) {
      site.tagLoads += 1;
      return LIVE ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: STAND_IN });
    }
    if (GOOGLE.test(url.hostname) && !/^(fonts|play)\.google/.test(url.hostname)) {
      if (request.resourceType() !== 'ping') site.sent.push({ url: url.href, body: request.postData() || '', referer: request.headers().referer || '' }); // (a beacon is noted above, with its body)
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': 'https://sellio.sg', 'access-control-allow-credentials': 'true' }, body: '' });
    }
    if (/^(play\.google\.com|wa\.me)$/.test(url.hostname)) return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Elsewhere</title>' });
    if (!hosts.includes(url.hostname)) return route.abort();
    const file = fileFor(url.pathname);
    try {
      return route.fulfill({ status: 200, contentType: TYPES[file.split('.').pop()] || 'application/octet-stream', body: await readFile(path.join(app, 'dist', file)) });
    } catch {
      return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' });
    }
  });
  if (cookie !== null) {
    const updatedAt = Date.now() - 1000;
    const value = encodeURIComponent(JSON.stringify({ version: 1, analytics: cookie, updatedAt, expiresAt: updatedAt + 180 * 24 * 60 * 60 * 1000 }));
    await context.addCookies(hosts.map((domain) => ({ name: 'sellio_cookie_consent', value, domain, path: '/', secure: true, sameSite: 'Lax' })));
  }
  if (inApp) await context.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }; });
  site.page = await context.newPage();
  return site;
}
// The events in what was sent: Google packs some of them several to a request, one on each line.
const events = (site) => site.sent.filter(({ url }) => new URL(url).pathname.endsWith('/g/collect') && !url.includes('doubleclick')).flatMap(({ url, body }) => {
  const shared = Object.fromEntries(new URL(url).searchParams);
  return (body ? body.split(/\r?\n/).filter(Boolean) : ['']).map((line) => ({ ...shared, ...Object.fromEntries(new URLSearchParams(line)) }));
}).filter((event) => event.en);
const names = (site) => events(site).map((event) => event.en);
const views = (site) => events(site).filter((event) => event.en === 'page_view');
const brief = (event) => [event.dl, event.dr || ''];
const googleCookies = async (site) => (await site.context.cookies()).map((cookie) => cookie.name).filter((name) => /^_(ga|gcl)/.test(name)).sort();
const quiet = (site, ms = LIVE ? 9000 : 3500) => site.page.waitForTimeout(ms); // settled (1.6 s), the tag loaded, and Google's tag holds some events for 5 s
function expectClean(site, label) {
  for (const { url, body, referer = '' } of site.sent) {
    const text = [url, body, referer].map((part) => { try { return decodeURIComponent(part); } catch { return part; } }).join('\n');
    for (const secret of SECRETS) assert.ok(!text.includes(secret), `${label}: ${secret} was sent to ${new URL(url).hostname}: ${text.slice(0, 600)}`);
  }
}
// What a person could do that Google's tag would send by itself: follow a link with their phone number, fill in a form.
const followAndFill = async (page) => {
  await page.evaluate((phone) => {
    const box = Object.assign(document.createElement('div'), { id: 'test-extras' });
    box.style.cssText = 'position:fixed;inset:0 auto auto 0;z-index:2147483647;background:#fff;padding:8px';
    box.innerHTML = `<a id="test-help" target="_blank" href="https://wa.me/6589627927?text=My%20registered%20phone%20is%3A%20%2B65${phone}">Help</a>
      <form id="test-form"><input id="test-email"><input id="test-phone" type="tel"><button id="test-send">Send</button></form>`;
    document.body.append(box);
    box.querySelector('form').addEventListener('submit', (event) => event.preventDefault());
  }, PHONE);
  const [tab] = await Promise.all([page.context().waitForEvent('page'), page.click('#test-help')]);
  await tab.close();
  await page.fill('#test-email', 'buyer.person@example.com');
  await page.fill('#test-phone', `+65${PHONE}`);
  await page.click('#test-send');
  await page.evaluate(() => document.querySelector('#test-extras').remove());
};
// To another page of the app, as react-router's links go. (A key first: an address added with no tap takes the place of the
// one before it, lib/useBackToClose.js.)
const goTo = async (page, to) => {
  await page.keyboard.press('Shift');
  await page.evaluate((address) => {
    window.history.pushState({ idx: (window.history.state?.idx ?? 0) + 1, key: String(Math.random()) }, '', address);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  }, to);
};

try {
  console.log(LIVE ? "Google's own tag (LIVE=1)" : "A stand-in for Google's tag (LIVE=1 uses the real one)");

  // 1. The start page, from a Google ad.
  {
    const site = await newSite();
    const { page } = site;
    const AD = 'https://sellio.sg/?utm_source=google&utm_medium=cpc&gclid=TESTCLICK';
    await page.goto(`${AD}&ref=FRIEND&note=SECRET`, { waitUntil: 'load' });
    const allow = page.getByRole('button', { name: 'Allow' });
    await allow.waitFor({ timeout: 20000 });
    await quiet(site);
    assert.deepEqual([site.tagLoads, site.sent.length], [0, 0], 'nothing of Google Analytics before Allow');
    assert.deepEqual(await googleCookies(site), [], 'nor its cookies');
    await allow.click();
    await quiet(site);
    assert.equal(site.tagLoads, 1, 'Allow loads the tag once');
    assert.deepEqual(views(site).map(brief), [[AD, '']], 'one page view, with the ad and nothing else of the address');
    assert.match(views(site)[0].dt, /^Sellio — POS, Online Ordering & Marketplace/);
    assert.equal(views(site)[0].tid, ID);
    const kept = await googleCookies(site);
    for (const name of ['_ga', '_ga_1E8QCDD5BC', '_gcl_aw']) assert.ok(kept.includes(name), `the cookie ${name}, as the Privacy Policy says (${kept.join(', ')})`);
    for (const name of kept) assert.match(name, /^(_ga|_ga_1E8QCDD5BC|_gcl.*)$/, `only cookies the Privacy Policy names (${name})`);
    passed(`the start page from an ad: nothing before Allow, then one page view (cookies: ${kept.join(', ')})`);

    for (let i = 0; i < 3; i++) { await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(700); }
    const [shop] = await Promise.all([site.context.waitForEvent('page'), page.getByRole('link', { name: 'Sellio for Android' }).first().click()]);
    await shop.close();
    await quiet(site);
    const named = (name) => events(site).filter((event) => event.en === name);
    assert.ok(named('scroll').length >= 1, `scrolling to the end counts (${names(site)})`);
    assert.ok(named('click').some((event) => String(event['ep.link_url']).startsWith('https://play.google.com/store/apps/details')), `the Google Play link counts (${names(site)})`);
    for (const event of events(site)) assert.equal(event.dl, AD, `${event.en}: the clean address too`);
    assert.equal(views(site).length, 1, 'still one page view');
    expectClean(site, 'the start page');
    passed('the start page: scrolling and the Google Play link count, with the same clean address');

    // 2. Privacy and Terms; Decline.
    await page.goto('https://sellio.sg/privacy#cookies', { waitUntil: 'load' });
    await quiet(site);
    await page.getByRole('contentinfo').getByRole('link', { name: 'Terms & Conditions' }).click();
    await page.waitForURL('**/terms');
    await quiet(site);
    assert.deepEqual(views(site).slice(1).map(brief), [
      ['https://sellio.sg/privacy', ''], // typed, not followed: no referrer
      ['https://sellio.sg/terms', 'https://sellio.sg/privacy'],
    ]);
    passed('Privacy and Terms: a page view each, with the page before as the referrer');

    await page.getByRole('button', { name: 'Cookie settings' }).click();
    await page.getByRole('button', { name: 'Decline' }).click();
    await quiet(site);
    const before = site.sent.length;
    assert.deepEqual(await googleCookies(site), [], 'Decline removes its cookies');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await followAndFill(page);
    await quiet(site);
    await page.goto('https://sellio.sg/', { waitUntil: 'load' });
    await quiet(site);
    assert.equal(site.sent.length, before, 'nothing more is sent');
    assert.deepEqual(await googleCookies(site), [], 'and its cookies stay gone');
    passed('Decline: its cookies go, and nothing more is sent, on this page or the next');
    await site.context.close();
  }

  // 3. Explore and the app, on a phone.
  {
    const ITEM = 'https://sellio.sg/listing/35a9f64c-eef8-445d-a43a-44f27ecd65b2';
    const EXPLORE = 'https://sellio.sg/explore';
    const site = await newSite({ cookie: true, viewport: { width: 390, height: 844 } });
    const { page } = site;
    await page.goto(`${EXPLORE}?like=SECRET`, { waitUntil: 'load' });
    await quiet(site);
    assert.deepEqual(views(site).map(brief), [[EXPLORE, '']], 'Explore');
    assert.match(views(site)[0].dt, /^Sellio Explore/);
    await followAndFill(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await quiet(site);
    assert.deepEqual(names(site), ['page_view'], 'Explore: the page view alone, no links, forms or scrolling');
    await goTo(page, '/explore/chats/42?token=SECRET');
    await quiet(site);
    await followAndFill(page);
    await goTo(page, '/explore/me');
    await quiet(site);
    assert.equal(events(site).length, 1, 'nothing from a chat or Me');
    await goTo(page, `${new URL(ITEM).pathname}?chat=SECRET`);
    await quiet(site);
    await goTo(page, '/explore');
    await quiet(site);
    await page.goBack();
    assert.equal(page.url(), `${ITEM}?chat=SECRET`, 'Back');
    await quiet(site);
    assert.deepEqual(views(site).map(brief), [[EXPLORE, ''], [ITEM, EXPLORE], [EXPLORE, ITEM], [ITEM, EXPLORE]], "each page once, in order, none of Google's own counts");
    assert.deepEqual([...new Set(names(site))], ['page_view']);
    assert.equal(site.tagLoads, 1);
    expectClean(site, 'the app');
    await site.context.close();
    const ad = await newSite({ cookie: true, viewport: { width: 390, height: 844 } });
    await ad.page.goto(`${EXPLORE}?gclid=TESTCLICK&note=SECRET`, { waitUntil: 'load' });
    await quiet(ad);
    assert.deepEqual(views(ad).map(brief), [[`${EXPLORE}?gclid=TESTCLICK`, '']], 'Explore from a Google ad');
    assert.ok((await googleCookies(ad)).includes('_gcl_aw'), "the ad's click is kept for Google Ads");
    await followAndFill(ad.page);
    await quiet(ad);
    assert.deepEqual(names(ad).filter((name) => !/^(page_view|scroll)$/.test(name)), [], 'and still no links or forms');
    expectClean(ad, 'Explore from a Google ad');
    await ad.context.close();
    passed('Explore and moving about the app: each page once; chats, outside links and forms never; a Google ad is noted');
  }

  // 4. Signing in.
  {
    const site = await newSite({ cookie: true, viewport: { width: 390, height: 844 } });
    const { page } = site;
    const settleOn = (address) => page.evaluate((to) => { if (location.pathname + location.search !== to) window.history.replaceState(window.history.state, '', to); }, address);
    await page.goto('https://sellio.sg/Auth?token=cs_live_SECRET&type=magiclink', { waitUntil: 'domcontentloaded' });
    await settleOn('/Auth?token=cs_live_SECRET&type=magiclink'); // (wherever the page has gone by now)
    await page.waitForTimeout(4000);
    assert.deepEqual([site.tagLoads, site.sent.length], [0, 0], 'nothing while the address has a token');
    await settleOn('/Auth');
    await quiet(site);
    const SIGN_IN = [['https://sellio.sg/auth', '', 'Sign in · Sellio']];
    assert.deepEqual(views(site).map((event) => [...brief(event), event.dt]), SIGN_IN, 'the sign-in page, once its address is clean');
    expectClean(site, 'a sign-in link');
    await page.goto('about:blank');
    site.sent.length = 0;
    await page.goto('https://sellio.sg/Auth', { waitUntil: 'load' });
    await quiet(site);
    assert.deepEqual(views(site).map((event) => [...brief(event), event.dt]), SIGN_IN, 'the sign-in page itself');
    await page.locator('#auth-phone').fill(PHONE);
    await page.locator('#auth-password').fill('hunter2hunter2');
    await page.locator('#auth-password').press('Enter');
    await followAndFill(page);
    await quiet(site);
    assert.deepEqual(names(site), ['page_view'], 'the page view alone: no form, no link');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }))); // leaving
    await quiet(site);
    assert.deepEqual(names(site), ['page_view', 'user_engagement'], 'as the visitor leaves: the time spent there');
    assert.equal(events(site)[1].dl, 'https://sellio.sg/auth');
    await page.goto('about:blank');
    await page.goto('https://sellio.sg/Auth#access_token=SECRET&refresh_token=SECRET&expires_in=3600&token_type=bearer', { waitUntil: 'load' });
    await quiet(site);
    expectClean(site, 'signing in');
    passed('signing in: nothing while the address has a token; the page once it is clean; nothing typed, no form, no link with it');
    await site.context.close();
  }

  // 5. Where there is none.
  {
    const site = await newSite({ cookie: true });
    for (const where of ['/store/beijing-dumplings', '/Dashboard', '/Orders', '/courier/SECRET']) {
      await site.page.goto(`https://sellio.sg${where}`, { waitUntil: 'domcontentloaded' });
      await site.page.evaluate((to) => { if (location.pathname !== to) window.history.replaceState(window.history.state, '', to); }, where); // (a page that asks for sign-in moves to /Auth)
      await site.page.waitForTimeout(3000);
      assert.deepEqual([site.tagLoads, site.sent.length], [0, 0], `${where}: nothing (at ${site.page.url()})`);
    }
    await site.context.close();
    const inApp = await newSite({ cookie: true, app: true });
    await inApp.page.goto('https://sellio.sg/explore', { waitUntil: 'load' });
    await inApp.page.waitForTimeout(3000);
    assert.deepEqual([inApp.tagLoads, inApp.sent.length], [0, 0], "Sellio's app: nothing");
    await inApp.context.close();
    const preview = await newSite({ hosts: ['sellio-f1t.pages.dev'], cookie: true });
    await preview.page.goto('https://sellio-f1t.pages.dev/', { waitUntil: 'load' });
    await preview.page.waitForTimeout(3000);
    assert.deepEqual([preview.tagLoads, preview.sent.length], [0, 0], 'the preview address: nothing');
    await preview.context.close();
    passed("nothing on a storefront, in a shop's workspace, on a courier's link, in Sellio's app or at the preview address");
  }
} finally {
  await browser.close();
}
console.log(`\n${passes} checks passed`);
