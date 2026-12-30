// Sellio World as Sellio's Home (Alvin, 24 Dec 2026: "when they load Sellio, it will straight away
// bring them into the gameplay" and "push to live and only for admins to try first"), in the built
// website itself (npm run build first), in a real Chrome, with a stand-in database that plays by the
// live server's rules (verification/world-home/). What it checks:
//   - who gets it: Sellio's admins and nobody else. Someone else's Home, and a visitor's, is Explore
//     as before: none of the game is downloaded, no 3D is asked for, /World says it's coming soon;
//   - an admin opens Sellio: straight into the game under the launch splash, no Explore first, no
//     front page; the very first time on a phone Explore shows until Sellio knows they're an admin;
//   - someone new picks a hero at the gate, once, and the server is told;
//   - Sellio's own bar and header are the real ones: Listings and back, the new-listing form over
//     the game (which stands still under it), Home closes what is open; the phone's Back too;
//   - another page and back: the game is there on its first picture, as it was;
//   - the Explore window shows Explore's own cards: a listing and back to the same place in the
//     list, likes, search, categories, "Take me there"; the filter button opens Explore itself with
//     the same search, and "Back to the game" comes back;
//   - "Open Sellio in: List": Home is Explore, with a way into the game;
//   - no 3D, or no connection: Explore instead, never a dead end;
//   - an unfolded phone or a tablet: nothing over the walking stick, shops' panels at the side;
//   - nothing of the picture goes missing behind a panel (Chrome 159: see .pw-canvas in world.css).
// How it plays (the camera, walking, coins, every door) is checked on the game alone.
// Run: node verification/world-home.browser.mjs /tmp/sellio-verification [folder for pictures] [part, e.g. window]
// (playwright or playwright-core there; Chrome at CHROME_PATH or /usr/bin/google-chrome. Without a
// graphics card it draws in software: allow five minutes.)
//
// RETIRED, 30 Dec 2026: Home is the map of the streets round you now, with the game a tap away on it, so nobody
// gets what this checks any more. map-home.browser.mjs checks the new Home and took over what still holds.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { DESK, PHONE, setUp, WHO_KEPT } from './world-home/site.mjs';

console.log('Retired: run verification/map-home.browser.mjs instead.');
process.exit(0);

const SITE = 'https://sellio.sg';
const shots = process.argv[3] || null;
if (shots) await mkdir(shots, { recursive: true });
const { browser, device } = await setUp(process.cwd(), process.argv[2] || '/tmp/sellio-verification');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(ok, name, detail) {
  if (ok) { passed += 1; console.log(`  PASS ${name}`); } else { failed += 1; console.log(`  FAIL ${name}${detail === undefined ? '' : `  -> ${JSON.stringify(detail).slice(0, 400)}`}`); }
}
const only = process.argv[4] ? new RegExp(process.argv[4], 'i') : null;
const all = [];
const section = async (name, run) => {
  if (only && !only.test(name)) return;
  console.log(name); await run();
  for (const d of all) await d.close(); // (each game left open slows down the rest)
};
const PLAYED = { ...WHO_KEPT, 'sellio-world-coached': '1' }; // an admin whose phone knows it, past the first tips
async function phone(options = {}) {
  const d = await device({ view: PHONE, storage: PLAYED, world: { hero: 'kai' }, ...options });
  const { page } = d; all.push(d);
  d.seen = () => page.evaluate(() => [...window.__seen]);
  d.there = (selector) => page.locator(selector).count();
  d.text = (selector) => page.locator(selector).first().innerText().catch(() => '');
  d.tap = (selector) => (options.view === DESK ? page.click(selector) : page.tap(selector));
  d.until = (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 60 }).then(() => true, () => false);
  d.game = () => d.until(() => !!document.querySelector('.pw-hud') && !document.querySelector('.pw-loading'));
  d.explore = () => d.until(() => !!document.querySelector('[data-testid="explore-header"]') && document.querySelectorAll('[data-testid="item-card"]').length > 0 && !document.querySelector('.pw'));
  d.at = () => page.evaluate(() => (document.querySelector('.ex')?.className.match(/at-(\w+)/) || [])[1]);
  d.where = () => page.evaluate(() => location.pathname + location.search);
  d.drawing = async () => { const n = await page.evaluate(() => window.__draws); await sleep(900); return await page.evaluate(() => window.__draws) > n; };
  d.shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };
  // (the whole word: "Home" has "me" in it)
  d.bar = (label) => { const tab = page.locator('nav[data-tour="bottom-nav"] a').filter({ hasText: new RegExp(`^${label}$`) }); return options.view === DESK ? tab.click() : tab.tap(); };
  return d;
}

await section('Who gets it', async () => {
  const a = await phone({ who: 'seller', storage: {} });
  await a.page.goto(`${SITE}/explore`);
  check(await a.explore(), "a home seller's Home is Explore");
  await sleep(1500);
  check(!(await a.seen()).includes('game') && !a.files.some((f) => /WorldHome|GameWorld/.test(f)) && await a.page.evaluate(() => window.__gl) === 0, 'none of the game is downloaded, and no 3D is asked for', a.files.filter((f) => /World/.test(f)));
  check(await a.there('[data-testid="explore-to-world"]') === 0, 'and nothing points to it');
  check(a.state.calls.filter((c) => c === 'am_i_sellio_admin').length <= 1 && !a.state.calls.some((c) => c.startsWith('world_')), 'one question to the database at most, and none about the game');
  await a.page.goto(`${SITE}/World`); await a.page.waitForSelector('[data-testid="world-soon"]');
  check(/coming soon/i.test(await a.text('[data-testid="world-soon"]')), '/World says it is coming soon');
  const v = await phone({ who: null, storage: {} });
  await v.page.goto(`${SITE}/explore`);
  check(await v.explore() && !(await v.seen()).includes('game') && !v.state.calls.includes('am_i_sellio_admin'), "a visitor's Home is Explore, with nothing asked");
  await v.page.goto(`${SITE}/World`); check(await v.until(() => !!document.querySelector('[data-testid="world-soon"]')), 'and /World says the same to them');
});

await section('An admin opens Sellio', async () => {
  const first = await phone({ storage: { 'sellio-world-coached': '1' } });
  await first.page.goto(`${SITE}/explore`);
  check(await first.game() && (await first.seen()).includes('explore'), 'the very first time on a phone: Explore, then the game once Sellio knows');
  const o = await phone({ splash: true });
  await o.context.addInitScript(() => { window.__gone = null; const at = setInterval(() => { if (document.documentElement.hasAttribute('data-sellio-launch')) { window.__up = true; return; } if (window.__up) { window.__gone = { game: !!document.querySelector('.pw-hud') && !document.querySelector('.pw-loading'), white: !!document.querySelector('.pw-loading') }; clearInterval(at); } }, 10); });
  await o.page.goto(`${SITE}/explore`); await o.game(); await o.until(() => !!window.__gone); await sleep(200);
  const seen = await o.seen();
  check(!seen.includes('explore') && seen.includes('game'), 'after that: straight into the game, with no Explore first', seen);
  check((await o.page.evaluate(() => window.__gone))?.game === true, "Sellio's launch splash stays up until the game can be seen", await o.page.evaluate(() => window.__gone));
  check(/Welcome back, Alvin/.test(await o.text('.pw-area')), 'with a hello by name', await o.text('.pw-area'));
  await o.shot('phone-home');
  await sleep(4200);
  check(await o.there('nav[data-tour="bottom-nav"]') === 1 && await o.page.locator('nav[data-tour="bottom-nav"] a').count() === 5, "Sellio's own bar is under it: Home, Listings, Sell, Chat, Me");
  check(await o.page.title() === 'Sellio World', 'the page is called Sellio World', await o.page.title());
  const strip = await o.page.evaluate(() => ({ bar: document.querySelector('nav[data-tour="bottom-nav"]').getBoundingClientRect().top, strip: document.querySelector('.ex-peek').getBoundingClientRect(), main: document.querySelector('.pw-main').getBoundingClientRect().bottom }));
  check(strip.strip.bottom <= strip.bar + 1 && strip.main < strip.strip.top, 'the Explore strip sits on the bar, the big button above it', strip);

  console.log('Another page of Sellio, and back');
  await o.page.evaluate(() => { document.querySelector('.pw-canvas').dataset.mark = 'mine'; });
  await o.bar('Listings');
  check(await o.until(() => location.pathname === '/explore/listings' && !document.querySelector('.pw')), 'Listings opens, and the game is gone from the page');
  const back = await o.page.evaluate(() => new Promise((done) => {
    const home = [...document.querySelectorAll('nav[data-tour="bottom-nav"] a')].find((a) => /Home/.test(a.textContent)), t0 = performance.now();
    const look = () => { if (document.querySelector('.pw')) requestAnimationFrame(() => done({ ms: Math.round(performance.now() - t0), same: document.querySelector('.pw-canvas')?.dataset.mark === 'mine', loading: !!document.querySelector('.pw-loading'), hud: !!document.querySelector('.pw-hud') })); else requestAnimationFrame(look); };
    home.click(); look();
  }));
  check(back.same && back.hud && !back.loading, `Home: the same game, on the first picture (${back.ms} ms here)`, back);
  await sleep(700); check(!/Welcome back/.test(await o.text('.pw-area.show')) && await o.where() === '/explore', 'and no second hello');
  await o.bar('Me'); await o.until(() => location.pathname === '/explore/me'); await o.page.goBack();
  check(await o.until(() => !!document.querySelector('.pw-hud')) && await o.page.evaluate(() => document.querySelector('.pw-canvas').dataset.mark === 'mine'), "the phone's Back from Me comes back to it too");

  console.log('What opens over the game');
  await sleep(500);
  await o.tap('.pw-acts .pw-round >> nth=1'); await sleep(500); check(await o.there('.pw-sheet.open') === 1, 'a panel opens');
  await o.page.goBack(); await sleep(700); check(await o.there('.pw-sheet.open') === 0 && await o.where() === '/explore' && await o.there('.pw-hud') === 1, "the phone's Back closes it, and stays in the game");
  await o.tap('.pw-acts .pw-round >> nth=1'); await sleep(400); await o.tap('.pw-sheet.open [data-close]'); await sleep(500);
  await o.tap('.ex-find'); await sleep(700); check(await o.at() === 'full', 'the search opens the whole list');
  await o.bar('Home'); await sleep(700); check(await o.at() === 'peek' && await o.where() === '/explore', 'Home closes it: back in the game');
  await o.tap('nav[data-tour="bottom-nav"] [data-tour="sell-shortcut"]');
  const form = () => /New Listing/.test(document.body.innerText) && [.1, .5, .9].every((y) => !document.elementFromPoint(innerWidth / 2, innerHeight * y)?.closest('.pw'));
  check(await o.until(form, null, 20000), 'Sell opens the new-listing form, on top of the game'); await o.shot('phone-sell');
  await sleep(1200); check(!(await o.drawing()), 'which stands still under it');
  await o.page.goBack(); check(await o.until(() => !/New Listing/.test(document.body.innerText) && !!document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('.pw') && !!document.querySelector('.pw-hud'), null, 10000), "the phone's Back closes it, with the game still there");
  await sleep(700); check(await o.drawing(), 'and moving again');
});

await section('Someone new', async () => {
  const o = await phone({ storage: WHO_KEPT, world: {} });
  await o.page.goto(`${SITE}/explore`);
  check(await o.until(() => !!document.querySelector('.pw-sheet.hero.open') && !document.querySelector('.pw-loading')) && await o.there('.pw-hero') === 7, 'the heroes wait at the gate: no front page'); await o.shot('phone-heroes');
  await sleep(500); await o.tap('.pw-hero >> nth=3'); await sleep(250); await o.tap('.pw-sheet.hero.open .pw-primary'); await sleep(250); check(/for good\?/.test(await o.text('.pw-sheet.hero.open h2')), 'it asks once more before it is final');
  await o.tap('.pw-sheet.hero.open .pw-primary'); await o.until(() => !document.querySelector('.pw-sheet.hero.open'));
  const kept = await o.state.game.session();
  check(o.state.calls.includes('world_choose_hero') && !!kept.hero && kept.hero !== 'kai', 'the choice is on the account', kept.hero);
  await o.page.reload(); await o.game(); check(await o.there('.pw-sheet.hero.open') === 0, 'and is not asked again');
});

await section('The Explore window', async () => {
  const o = await phone(); await o.page.goto(`${SITE}/explore`); await o.game(); await sleep(2500);
  check(await o.there('.ex-chip:not(.ghost)') > 3 && await o.page.locator('.ex-chip img').count() > 3, 'the strip shows what is for sale nearby, with its photos');
  await o.tap('.ex-grab'); await sleep(900); check(await o.at() === 'half', 'pulled up half way');
  await o.tap('.ex-find', { force: true }).catch(() => {}); await o.page.evaluate(() => document.querySelector('.ex-ring input').focus()); await sleep(700); await o.page.evaluate(() => document.activeElement.blur());
  check(await o.until(() => document.querySelectorAll('.ex-list [data-testid="item-card"]').length >= 20), "Explore's own cards, a page of them", await o.there('.ex-list [data-testid="item-card"]'));
  check(await o.until(() => document.querySelectorAll('.ex-list [data-testid="card-heart"]').length > 5, null, 8000), 'with their hearts'); await o.shot('phone-list');
  await o.tap('.ex-list [data-testid="card-heart"] >> nth=0'); const liked = await o.until(() => document.querySelector('.ex-list [data-testid="card-heart"]').getAttribute('aria-pressed') === 'true'); await sleep(600); check(liked && o.state.calls.includes('set_listing_like'), 'a like is a real like');
  check(await o.there('.ex-card .ex-take') > 3, '"Take me there" under a card whose shop is on the island');
  const y = await o.page.evaluate(() => { const l = document.querySelector('.ex-list'); l.scrollTop = 700; return l.scrollTop; }); await sleep(300);
  await o.page.evaluate(() => { const list = document.querySelector('.ex-list').getBoundingClientRect(); [...document.querySelectorAll('.ex-list [data-testid="item-card"] a')].find((a) => a.getBoundingClientRect().top > list.top + 20).click(); });
  check(await o.until(() => location.pathname.startsWith('/listing/')), 'a card opens the listing'); await sleep(500);
  await o.page.goBack(); await o.until(() => !!document.querySelector('.ex.at-full')); await sleep(300);
  check(await o.at() === 'full' && Math.abs(await o.page.evaluate(() => document.querySelector('.ex-list').scrollTop) - y) < 3 && y > 300, 'and Back is at the same place in the list', [y, await o.page.evaluate(() => document.querySelector('.ex-list')?.scrollTop)]);
  await o.page.fill('.ex-ring input', 'kueh'); check(await o.until(() => { const c = [...document.querySelectorAll('.ex-list [data-testid="item-card"]')]; return c.length > 0 && c.every((x) => /kueh/i.test(x.textContent)); }), 'search asks the database, as Explore does');
  check(/\d+ listings?/.test(await o.text('.ex-list h3')), 'and says how many', await o.text('.ex-list h3'));
  await o.tap('.ex-more');
  check(await o.explore() && await o.where() === '/explore?view=list' && await o.page.locator('input[type=search]').inputValue() === 'kueh', 'the filter button opens Explore itself, with the same search', await o.where()); await o.shot('phone-explore');
  check(/Back to the game/.test(await o.text('[data-testid="explore-to-world"]')), 'with the way back');
  await o.tap('[data-testid="explore-to-world"]'); check(await o.until(() => !!document.querySelector('.pw-hud')) && await o.where() === '/explore', 'which goes back to the game');
  await sleep(500); if (await o.at() !== 'peek') { await o.bar('Home'); await sleep(700); }
  await o.tap('.ex-find'); await sleep(600); await o.page.fill('.ex-ring input', ''); await o.page.evaluate(() => document.activeElement.blur()); await o.page.evaluate(() => [...document.querySelectorAll('.ex-kind')].find((b) => /Merchants/.test(b.textContent)).click());
  check(await o.until(() => document.querySelectorAll('.ex-rows .ex-card').length > 0), 'Merchants lists the storefronts'); await o.shot('phone-merchants');
  await o.tap('.ex-rows .ex-take >> nth=0'); await sleep(600); check(await o.at() === 'peek', '"Take me there" goes back to the game');
  check(await o.until(() => document.querySelector('.pw-sheet.storefront.open'), null, 90000), 'and walks the hero to the door', await o.text('.pw-mini-name'));
});

await section('The list as Home', async () => {
  const o = await phone({ storage: { ...PLAYED, 'sellio-world-start': 'list' } }); await o.page.goto(`${SITE}/explore`);
  check(await o.explore() && !(await o.seen()).includes('game'), '"Open Sellio in: List" opens Explore'); check(/Sellio World/.test(await o.text('[data-testid="explore-to-world"]')), 'with a way into the game');
  await o.tap('[data-testid="explore-to-world"]'); check(await o.game() && await o.where() === '/World', 'which opens it');
  await sleep(600); await o.tap('.pw-acts .pw-round >> nth=1'); await sleep(500); await o.tap('.pw-seg[aria-label="Open Sellio in"] button:has-text("World")'); await sleep(200); await o.tap('.pw-sheet.open [data-close]'); await sleep(500);
  await o.bar('Home'); check(await o.until(() => location.pathname === '/explore' && !!document.querySelector('.pw-hud')), 'set back to World, Home is the game again', await o.where());
});

await section('When something is wrong', async () => {
  const o = await phone({ webgl: false }); await o.page.goto(`${SITE}/explore`);
  check(await o.explore() && !(await o.seen()).includes('game'), 'no 3D on this device: Explore, as before');
  await o.page.goto(`${SITE}/World`); check(await o.until(() => /can’t open here/.test(document.querySelector('[data-testid="world-soon"]')?.textContent || '')), 'and /World says why');
  const n = await phone(); await n.page.goto(`${SITE}/explore/me`); await n.until(() => !!document.querySelector('nav[data-tour="bottom-nav"]')); n.state.offline = true;
  await n.bar('Home'); check(await n.until(() => /didn't load/.test(document.querySelector('.pw-loading')?.textContent || '')), 'no connection: it says so, with the list as a way out', await n.text('.pw-loading'));
  await n.tap('.pw-loading .pw-ghost'); check(await n.until(() => location.search === '?view=list' && !!document.querySelector('[data-testid="explore-header"]')), 'which opens Explore');
  n.state.offline = false; await n.tap('[data-testid="explore-to-world"]'); await n.until(() => !!document.querySelector('.pw-loading .pw-primary, .pw-hud')); if (await n.there('.pw-loading .pw-primary')) await n.tap('.pw-loading .pw-primary');
  check(await n.game() && await n.where() === '/explore', 'connected again: back to the game, which now loads');
  n.errors.splice(0, n.errors.length, ...n.errors.filter((e) => !/Failed to fetch/.test(e))); // (that was the connection)
});

await section('On a computer', async () => {
  const o = await phone({ view: DESK }); await o.page.goto(`${SITE}/explore`); await o.game(); await sleep(4500); await o.shot('desk-home');
  check(await o.page.locator('[data-testid="world-header"]').isVisible() && !(await o.page.locator('nav[data-tour="bottom-nav"]').isVisible()) && await o.page.locator('[data-testid="world-header"] nav a').count() === 4, "Sellio's header is over it, with its four tabs");
  await o.page.click('.ex-find'); await sleep(900); check(await o.until(() => document.querySelectorAll('.ex-list [data-testid="item-card"]').length > 5), 'the window opens at the side'); await o.shot('desk-list');
  await o.page.click('[data-testid="world-header"] nav a:has-text("Home")'); await sleep(500); check(await o.at() === 'peek' && await o.there('.pw-hud') === 1, 'Home closes it, and the page does not load again');
  await o.page.click('[data-testid="world-header"] nav a:has-text("Chat")'); check(await o.until(() => location.pathname === '/explore/chats'), 'the other tabs open as they do from Explore'); await o.page.click('header nav a:has-text("Home")'); check(await o.until(() => !!document.querySelector('.pw-hud') && !document.querySelector('.pw-loading')), 'and Home comes back to the game');
});

await section('An unfolded phone and a tablet', async () => {
  for (const [name, width, height] of [['a folding phone, open', 749, 827], ['one set to show more', 902, 817], ['a tablet', 1180, 820]]) {
    const o = await phone({ view: { viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } }); await o.page.goto(`${SITE}/explore`); await o.game(); await sleep(3500);
    const at = (sel) => o.page.evaluate((s) => { const el = document.querySelector(s), r = el?.getBoundingClientRect(); return !!r && !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest(s.split(' ')[0]); }, sel);
    check(await at('.pw-stick .pw-stick-base') && await at('.pw-main') && await at('.ex-find'), `${name}: the stick, the big button and the search are all in reach`); await o.shot(`wide-${width}`);
    await o.tap('.ex-find'); await o.until(() => document.querySelectorAll('.ex-list .ex-card .ex-take').length > 5); await o.page.evaluate(() => document.activeElement.blur()); await sleep(500);
    check(await o.page.evaluate(() => getComputedStyle(document.querySelector('.ex-list .ex-grid')).gridTemplateColumns.split(' ').length) >= 4, 'more cards side by side than on a phone');
    await o.tap('.ex-list .ex-take >> nth=0'); await o.until(() => document.querySelector('.pw-sheet.open'), null, 90000); await sleep(700);
    const side = await o.page.evaluate(() => { const r = document.querySelector('.pw-sheet.open').getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(innerWidth - r.right), width: innerWidth }; });
    check(side.left > side.width * 0.42 && side.right <= 24, "a shop's panel stands at the side, beside the shop and the hero", side);
  }
});

await section('The whole picture', async () => {
  // the ground behind the picture in one loud colour: any of it on screen is picture that has gone missing
  const missing = async (o, name) => {
    const png = (await o.page.screenshot()).toString('base64');
    const n = await o.page.evaluate(async (data) => { const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); const p = g.getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < p.length; i += 4) if (p[i] > 245 && p[i + 1] < 10 && p[i + 2] > 245) k += 1; return k; }, png);
    check(n < 40, `nothing missing: ${name}`, n);
  };
  for (const [name, view] of [['a phone', PHONE], ['a computer', DESK]]) {
    const o = await phone({ view }); await o.page.goto(`${SITE}/explore`); await o.game(); await o.page.addStyleTag({ content: '.pw-stage,.pw-view{background:#f0f!important}' }); await sleep(3500);
    await missing(o, `${name}, playing`); await o.page.evaluate(() => document.querySelector(getComputedStyle(document.querySelector('.ex-grab')).display === 'none' ? '.ex-find' : '.ex-grab').click()); await sleep(1300); await missing(o, `${name}, the window pulled up`);
    await o.page.keyboard.press('Escape'); await sleep(800); await o.page.evaluate(() => document.querySelector('.pw-mini').click()); await sleep(1200); await missing(o, `${name}, a panel open`);
  }
});

const errors = all.flatMap((d) => d.errors);
check(errors.length === 0, 'no errors on any page', errors.slice(0, 6));
console.log(`${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
