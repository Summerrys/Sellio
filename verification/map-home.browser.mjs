// Sellio's Home on the map (Alvin, 30 Dec 2026: "the map in 3D … to show the location of the users", "when
// users decide to type in the searchbar it will show up the explore page", "if users decide to play the
// gamification it will minimize into just a searchbar"), in the built website itself (npm run build first),
// in a real Chrome, with a stand-in database that plays by the live server's rules (verification/world-home/)
// and made-up streets (verification/map-home/tiles.mjs). What it checks:
//   - who gets it: Sellio's admins and nobody else. Someone else's Home, and a visitor's, is Explore as before:
//     neither the map nor the game is downloaded, no 3D is asked for, nobody's place is asked for;
//   - an admin opens Sellio: the map under the launch splash, over where they are, with the shops near them;
//   - before they share their place: every shop, and a button that asks; a "no" is said plainly;
//   - what leaves the phone about where they are is rounded to a hundred metres;
//   - the search bar opens Explore over the map, and Cancel, Back and "Map" come back;
//   - a listing and Back: the same results at the same height, and the map as it was;
//   - Play: the game with the search bar alone; Explore over it; "Map", Home and Back leave it; "Open Sellio in";
//   - a business: its Orders tab stands clear of everything, on any height of phone;
//   - a shop's card: its items, the way there, walking there in the game;
//   - a seller puts their shop on the map, on Home and in Settings: it opens on the shop's own address, or where the
//     phone is; they type another, move the map, or tap "I'm here now". The exact spot is kept, a home seller's too,
//     who is told so before saving; what can't be saved. Sellers have it in Settings before shoppers have the map;
//   - no 3D, no connection, a database that doesn't know places yet: Sellio still works;
//   - Sell opens its form over the map and over the game, which stands still under it;
//   - a computer, an unfolded phone, a tablet, a phone held sideways, and the other languages;
//   - nothing of the game's picture goes missing behind a panel.
// How the game plays is checked on the game alone; the real streets by map-tiles.browser.mjs.
// Run: node verification/map-home.browser.mjs /tmp/sellio-verification [folder for pictures] [part, e.g. game]
// (playwright or playwright-core there; Chrome at CHROME_PATH or /usr/bin/google-chrome. Without a
// graphics card it draws in software: allow ten minutes.)
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { DESK, PHONE, setUp, WHO_KEPT } from './world-home/site.mjs';

const SITE = 'https://sellio.sg', HERE = [103.7791, 1.43552];
const shots = process.argv[3] || null;
if (shots) await mkdir(shots, { recursive: true });
const { browser, device } = await setUp(process.cwd(), process.argv[2] || '/tmp/sellio-verification');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(ok, name, detail) {
  if (ok) { passed += 1; console.log(`  PASS ${name}`); } else { failed += 1; console.log(`  FAIL ${name}${detail === undefined ? '' : `  -> ${JSON.stringify(detail).slice(0, 500)}`}`); }
}
const only = process.argv[4] ? new RegExp(process.argv[4], 'i') : null;
const all = [];
const section = async (name, run) => {
  if (only && !only.test(name)) return;
  console.log(name);
  try { await run(); } catch (e) { check(false, `${name}: ran to its end`, e.message.split('\n')[0]); }
  for (const d of all) await d.close(); // (each map left open slows down the rest)
};
const PLAYED = { ...WHO_KEPT, 'sellio-world-coached': '1' }; // an admin whose phone knows it, past the first tips
async function phone(options = {}) {
  const d = await device({ view: PHONE, storage: PLAYED, world: { hero: 'kai' }, at: HERE, ...options });
  const { page } = d, desk = options.view === DESK; all.push(d);
  d.go = (to) => page.goto(`${SITE}${to}`);
  d.until = (fn, arg, timeout = 45000) => page.waitForFunction(fn, arg, { timeout, polling: 60 }).then(() => true, () => false);
  d.there = (selector) => page.locator(selector).count();
  d.text = (selector) => page.locator(selector).first().innerText().catch(() => '');
  d.tap = (selector) => (desk ? page.click(selector) : page.tap(selector));
  d.cls = (name) => page.evaluate((n) => !!document.querySelector('.hm')?.classList.contains(n), name);
  d.is = async (...names) => { for (const n of names) if (!(await d.until((x) => !!document.querySelector('.hm')?.classList.contains(x), n, 8000))) return false; return true; };
  d.map = () => d.until(() => !!document.querySelector('.hm.map-up'));
  d.game = () => d.until(() => !!document.querySelector('.pw-hud') && !document.querySelector('.pw-loading'), null, 90000);
  d.explore = () => d.until(() => !!document.querySelector('[data-testid="explore-header"]') && document.querySelectorAll('[data-testid="item-card"]').length > 0);
  d.where = () => page.evaluate(() => location.pathname + location.search);
  d.seen = () => page.evaluate(() => [...window.__seen]);
  d.drawing = async () => { const n = await page.evaluate(() => window.__draws); await sleep(900); return await page.evaluate(() => window.__draws) > n; };
  d.shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };
  // the map's own view, as numbers
  d.view = () => page.evaluate(() => { const m = window.__sellioHome?.current.map?.map; return m && { zoom: +m.getZoom().toFixed(2), at: m.getCenter().toArray().map((v) => +v.toFixed(4)), moving: m.isMoving() }; });
  // (the whole word: "Home" has "me" in it)
  d.bar = (label) => { const tab = page.locator('nav[data-tour="bottom-nav"] a').filter({ hasText: new RegExp(`^${label}$`) }); return desk ? tab.click() : tab.tap(); };
  return d;
}
const visible = (selector) => { const el = document.querySelector(selector), r = el?.getBoundingClientRect(); return !!r && r.width > 0 && r.top < innerHeight && r.bottom > 0 && getComputedStyle(el).visibility !== 'hidden'; };

await section('Who gets it', async () => {
  const a = await phone({ who: 'seller', storage: {}, leave: 'prompt' });
  await a.go('/explore');
  check(await a.explore(), "a home seller's Home is Explore");
  await sleep(1500);
  const heavy = (d) => d.files.filter((f) => /MapHome|maplibre|WorldGame|GameWorld|hero-/.test(f));
  check(!(await a.seen()).some((s) => s === 'map' || s === 'game') && heavy(a).length === 0 && !a.state.tiles && await a.page.evaluate(() => window.__gl) === 0, 'neither the map nor the game is downloaded, and no 3D is asked for', [heavy(a), a.state.tiles]);
  check(a.state.calls.filter((c) => c === 'am_i_sellio_admin').length <= 1 && !a.state.calls.some((c) => /^world_|explore_places|explore_near/.test(c)), 'one question to the database at most, and none about places or the game');
  check(await a.page.evaluate(() => document.querySelector('[data-testid="explore-header"]').className.includes('sticky')) && await a.there('[data-testid="explore-categories"]') === 1 && await a.there('nav[data-tour="bottom-nav"]') === 1, 'Explore as it was: its header, its categories, its bar');
  await a.go('/World'); await a.page.waitForSelector('[data-testid="world-soon"]');
  check(/coming soon/i.test(await a.text('[data-testid="world-soon"]')), '/World says it is coming soon');
  const v = await phone({ who: null, storage: {} });
  await v.go('/explore');
  check(await v.explore() && !(await v.seen()).includes('map') && !v.state.calls.includes('am_i_sellio_admin') && heavy(v).length === 0, "a visitor's Home is Explore, with nothing asked");
});

await section('An admin opens Sellio', async () => {
  const first = await phone({ storage: { 'sellio-world-coached': '1' } });
  await first.go('/explore');
  check(await first.map() && (await first.seen()).includes('explore'), 'the very first time on a phone: Explore, then the map once Sellio knows');
  const o = await phone({ splash: true });
  await o.context.addInitScript(() => { window.__gone = null; const id = setInterval(() => { if (document.documentElement.hasAttribute('data-sellio-launch')) { window.__up = true; return; } if (window.__up) { window.__gone = { map: !!document.querySelector('.hm.map-up') }; clearInterval(id); } }, 30); });
  await o.go('/explore'); await o.map(); await o.until(() => !!window.__gone);
  check((await o.page.evaluate(() => window.__gone))?.map === true, "Sellio's launch splash stays up until the streets are drawn", await o.page.evaluate(() => window.__gone));
  await sleep(2600);
  check(await o.is('is-map', 'at-half'), 'the map, with the search bar halfway');
  const v = await o.view();
  check(v && v.zoom > 14.9 && Math.hypot(v.at[0] - HERE[0], v.at[1] - HERE[1]) < 0.002, 'over where they are, near enough to see the streets', v);
  check(await o.page.evaluate(visible, '.hm-you'), 'their hero marks the spot');
  check(await o.text('[data-testid="explore-location"]') === 'Marsiling', 'the place is named at the top', await o.text('[data-testid="explore-location"]'));
  check(await o.text('.hf-near h2') === 'Near you' && await o.there('.hf-card:not(.hf-ghost)') >= 8 && /\bm$/.test(await o.text('.hf-card small:last-child')), 'what is for sale near them, with how far it is', await o.text('.hf-card'));
  check(/\d+ coins waiting/.test(await o.text('.hf-world')), "today's coins on the game's card", await o.text('.hf-world'));
  check(await o.there('nav[data-tour="bottom-nav"] a') === 5, "Sellio's own bar is under it");
  await o.page.evaluate(() => document.querySelector('.hm-credit button')?.click()); await sleep(200);
  check(/OpenMapTiles.*OpenStreetMap/s.test(await o.text('.hm-credit')), 'the makers of the streets are named');
  const sent = o.state.asked.explore_near;
  check(sent && sent.p_lat === 1.436 && sent.p_lng === 103.779, 'only a rounded place leaves the phone', sent);
  await o.shot('phone-home');
  check(await o.page.evaluate(() => { const ids = window.__sellioHome.current.map.map.queryRenderedFeatures({ layers: ['shops', 'groups'] }).length; return ids; }) > 0, 'the shops are on the map');
  await o.tap('.hf-kind >> nth=4'); await sleep(900);
  check(await o.page.evaluate(() => window.__sellioHome.current.map.map.querySourceFeatures('shops').filter((f) => !f.properties.cluster).every((f) => f.properties.type === 'merchant')), 'Merchants leaves only merchants on it');
  await o.tap('.hf-kind >> nth=4'); await sleep(500);
  check(await o.page.locator('.hf-kind').first().getAttribute('aria-selected') === 'true', 'tapped again, all of them');
  await o.tap('.hm-grab'); check(await o.is('at-mini'), 'the handle puts the sheet away: more of the map');
  await o.shot('phone-map');
  await o.tap('.hm-grab'); check(await o.is('at-half'), 'and brings it back');
});

await section('Before they share where they are', async () => {
  const o = await phone({ leave: 'prompt' });
  await o.go('/explore'); await o.map(); await sleep(2200);
  const v = await o.view();
  check(v.zoom < 14.6 && !(await o.there('.hm-you')), 'every shop, and nobody marked', v);
  check(await o.there('[data-testid="home-ask"]') === 1 && /Show shops near me/.test(await o.text('[data-testid="home-ask"]')), 'a button asks for their place, not a pop-up of its own'); await o.shot('phone-unknown');
  check(o.state.asked.explore_near === undefined, 'nothing about their place is sent');
  await o.context.grantPermissions(['geolocation'], { origin: SITE }); await o.tap('[data-testid="home-ask"]');
  check(await o.until(() => !!document.querySelector('.hm-you'), null, 9000), 'shared: they are on the map'); await sleep(3000);
  check((await o.view()).zoom > 14.9 && await o.there('[data-testid="home-ask"]') === 0, 'and the map goes to them', await o.view());
  const n = await phone({ leave: 'denied' }); await n.context.addInitScript(() => { navigator.geolocation.getCurrentPosition = (_ok, no) => setTimeout(() => no({ code: 1 }), 50); });
  await n.go('/explore'); await n.map(); await sleep(800); await n.tap('[data-testid="home-ask"]');
  check(await n.until(() => /can’t see where you are/.test(document.body.innerText), null, 6000), 'refused: it says what to do'); await sleep(400);
  check(await n.there('[data-testid="home-ask"]') === 1 && await n.is('at-half'), 'and Home goes on without it');
  // (as today: nobody has put their shop on the map)
  const e = await phone({ leave: 'prompt', onMap: false }); await e.go('/explore'); await e.map(); await sleep(2400); const town = await e.view();
  check(town.zoom > 14.8 && Math.abs(town.at[0] - 103.854) < 0.003 && await e.page.evaluate(() => window.__sellioHome.current.map.map.getPitch()) > 50, 'no shop on the map either: the middle of town, in 3D', town); await e.shot('phone-town');
  const cdp = await e.context.newCDPSession(e.page), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', 200, 330); for (let i = 1; i <= 14; i += 1) { await touch('touchMove', 200, 330 - i * 14); await sleep(16); } await touch('touchEnd'); await sleep(1800);
  const looked = await e.view(); await e.page.reload(); await e.map(); await sleep(2400); const again = await e.view();
  check(Math.hypot(looked.at[0] - town.at[0], looked.at[1] - town.at[1]) > 0.0005 && Math.hypot(looked.at[0] - again.at[0], looked.at[1] - again.at[1]) < 0.0003, 'moved by hand: it opens there the next time', { town, looked, again });
  e.errors.splice(0, e.errors.length, ...e.errors.filter((x) => !/404/.test(x)));
});

await section('The search bar', async () => {
  const o = await phone(); await o.go('/explore'); await o.map(); await sleep(2000);
  await o.tap('[data-testid="home-search"]');
  check(await o.is('at-full') && await o.page.evaluate(() => document.activeElement?.type === 'search'), 'a tap opens Explore over the map, ready to type');
  check(await o.until(() => document.querySelectorAll('[data-testid="item-card"]').length > 5) && await o.there('[data-testid="explore-shops-rail"]') === 1, 'with shops and listings'); await o.shot('phone-search');
  await o.page.keyboard.type('kueh'); check(await o.until(() => { const c = [...document.querySelectorAll('[data-testid="item-card"]')]; return c.length > 0 && c.every((x) => /kueh/i.test(x.textContent)); }), 'typing searches');
  await o.page.evaluate(() => document.activeElement.blur()); await sleep(300);
  await o.tap('[data-testid="explore-to-map"]'); check(await o.is('at-half'), '"Map" puts the results on the map'); await sleep(1500);
  const found = await o.page.evaluate(() => [...new Set(window.__sellioHome.current.map.map.querySourceFeatures('shops').map((f) => f.properties.name).filter(Boolean))]);
  check(found.length >= 1 && found.length <= 3, 'only the shops that sell it', found); await o.shot('phone-found');
  check(await o.page.locator('input[type=search]').inputValue() === 'kueh', 'and the search is still in the bar');
  await o.tap('[aria-label="Clear search"]'); await sleep(900); check(await o.page.locator('input[type=search]').inputValue() === '' && await o.is('at-half'), 'cleared: every shop again');
  await o.tap('[data-testid="home-search"]'); await o.is('at-full'); await o.page.goBack(); check(await o.is('at-half') && await o.where() === '/explore', "the phone's Back leaves the search for the map");
  await sleep(500); await o.tap('[data-testid="home-search"]'); await o.is('at-full'); await o.tap('button:has-text("Cancel")'); check(await o.is('at-half'), 'so does Cancel');
  await sleep(500); await o.tap('[data-testid="home-search"]'); await o.is('at-full'); await o.page.evaluate(() => document.activeElement.blur()); await sleep(300); await o.tap('[data-testid="explore-to-map"]'); check(await o.is('at-half') && await o.until(() => !!document.querySelector('.hf-kind'), null, 3000), 'and "Map" with nothing typed: the shortcuts are back');
  await sleep(500); await o.tap('.hf-near header button'); check(await o.is('at-full'), '"See all" pulls Explore up'); await sleep(500);
  await o.page.goBack(); check(await o.is('at-half') && await o.where() === '/explore', 'and Back lets it down again');
  await sleep(500); await o.tap('.hf-near header button'); await o.is('at-full'); await sleep(500); await o.bar('Home'); check(await o.is('at-half'), 'as does Home');
});

await section('A listing and back', async () => {
  const o = await phone({ view: { ...PHONE, viewport: { width: 412, height: 915 } } }); await o.go('/explore'); await o.map(); await sleep(2200);
  await o.page.evaluate(() => { document.querySelector('.maplibregl-canvas').dataset.mark = 'mine'; window.__sellioHome.current.map.map.jumpTo({ center: [103.7815, 1.4371], zoom: 16.4 }); }); await sleep(500);
  await o.page.tap('.hf-card >> nth=0', { position: { x: 40, y: 14 } });
  check(await o.until(() => location.pathname.startsWith('/listing/') && !document.querySelector('.hm')), 'a card opens the listing'); await sleep(600);
  await o.page.goBack(); check(await o.until(() => !!document.querySelector('.hm.map-up')), 'Back: Home again'); await sleep(900);
  const v = await o.view();
  check(await o.page.evaluate(() => document.querySelector('.maplibregl-canvas')?.dataset.mark === 'mine') && Math.abs(v.zoom - 16.4) < 0.3 && Math.abs(v.at[0] - 103.7815) < 0.0015, 'the same map, where it was left', v);
  await o.tap('[data-testid="home-search"]'); await o.is('at-full'); await o.page.keyboard.type('a'); await o.until(() => /Results/.test(document.querySelector('#explore-feed-heading')?.textContent || '') && document.querySelectorAll('[data-testid="item-card"]').length > 10); await o.page.evaluate(() => document.activeElement.blur());
  const y = await o.page.evaluate(() => { window.scrollTo(0, 620); return window.scrollY; }); await sleep(300); const asked = o.state.calls.filter((c) => c === 'explore_search').length;
  await o.page.evaluate(() => [...document.querySelectorAll('[data-testid="item-card"] a')].find((a) => a.getBoundingClientRect().top > 200).click());
  await o.until(() => location.pathname.startsWith('/listing/')); await sleep(600); await o.page.goBack(); await o.until(() => !!document.querySelector('.hm.at-full')); await sleep(500);
  check(Math.abs(await o.page.evaluate(() => window.scrollY) - y) < 4 && y > 300 && /Results for “a”/.test(await o.text('#explore-feed-heading')), 'from the results: the same results, at the same height', [y, await o.page.evaluate(() => window.scrollY), await o.text('#explore-feed-heading')]);
  check(o.state.calls.filter((c) => c === 'explore_search').length <= asked + 1, 'without asking for them again', [asked, o.state.calls.filter((c) => c === 'explore_search').length]);
  await o.page.goBack(); check(await o.is('at-half') && await o.where() === '/explore', 'and Back from there is the map');
  await o.bar('Me'); await o.until(() => location.pathname === '/explore/me'); await sleep(400); await o.bar('Home'); check(await o.until(() => !!document.querySelector('.hm.map-up')) && await o.is('at-half'), 'Me and Home: the map');
});

await section('Playing the game', async () => {
  const o = await phone(); await o.go('/explore'); await o.map(); await sleep(1500);
  check(await o.page.evaluate(() => window.__gl) >= 1 && !(await o.seen()).includes('game'), 'the game waits until it is asked for');
  await o.tap('[data-testid="home-play"]'); check(await o.game(), 'Play opens it'); await sleep(1500);
  check(await o.is('is-game', 'at-mini') && await o.page.evaluate(visible, '[data-testid="explore-search-ring"]') && await o.page.evaluate(visible, '[data-testid="home-to-map"]') && await o.there('.ex') === 0, 'with the search bar and "Map" alone, and no window of its own'); await o.shot('phone-game');
  const at = await o.page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), ring = r('[data-testid="explore-search-ring"]'); return { bar: r('nav[data-tour="bottom-nav"]').top, ring: [ring.top, ring.bottom], main: r('.pw-main').bottom, stick: r('.pw-stick .pw-stick-base').bottom }; });
  check(at.ring[1] <= at.bar && at.main < at.ring[0] && at.stick < at.ring[0], 'the thumbs are above the search bar', at);
  await o.tap('.pw-acts .pw-round >> nth=1'); await sleep(700); check(await o.there('.pw-sheet.open') === 1 && !(await o.page.evaluate(visible, '[data-testid="explore-search-ring"]')), 'a panel of the game puts the search bar away');
  check(/The map of the streets around you/.test(await o.text('.pw-sheet.open')), 'its settings: "Open Sellio in" the map or the game');
  await o.tap('.pw-seg[aria-label="Open Sellio in"] button:has-text("Game")'); await sleep(200); await o.page.goBack(); await sleep(700);
  check(await o.there('.pw-sheet.open') === 0 && await o.is('is-game') && await o.page.evaluate(visible, '[data-testid="explore-search-ring"]'), "the phone's Back closes it, still in the game");
  await o.tap('[data-testid="home-search"]'); check(await o.is('is-game', 'at-full') && await o.until(() => document.querySelectorAll('[data-testid="item-card"]').length > 5), 'the search bar opens Explore over the game'); await sleep(400); await o.shot('phone-game-search');
  check(/Back to the game/.test(await o.text('[data-testid="explore-to-map"]')), 'with the way back');
  await o.page.evaluate(() => document.activeElement.blur()); await sleep(200); await o.tap('[data-testid="explore-to-map"]'); check(await o.is('is-game', 'at-mini'), 'which goes back to it');
  await sleep(400); await o.tap('[data-testid="home-to-map"]'); check(await o.is('is-map', 'at-half'), '"Map" is the way out'); await sleep(1500); check(await o.there('.pw') === 0 && (await o.view()).zoom > 14.9, 'to the streets round them', await o.view());
  await o.tap('.hm-play'); check(await o.game(), 'the round button plays too'); await sleep(600); await o.page.goBack(); check(await o.is('is-map', 'at-half') && await o.where() === '/explore', "the phone's Back leaves the game for the map");
  await sleep(900); await o.tap('[data-testid="home-play"]'); await o.game(); await sleep(500); await o.bar('Home'); check(await o.is('is-map'), 'and so does Home');
  await o.tap('[data-testid="home-play"]'); await o.game(); await sleep(500); await o.bar('Me'); await o.until(() => location.pathname === '/explore/me'); await sleep(300); await o.page.goBack(); check(await o.until(() => !!document.querySelector('.hm.is-game') && !!document.querySelector('.pw-hud'), null, 20000), 'another page and back: still in the game');
  await sleep(600); const form = () => /New Listing/.test(document.body.innerText) && [.1, .5, .9].every((y) => !document.elementFromPoint(innerWidth / 2, innerHeight * y)?.closest('.pw,.hm'));
  const closed = () => !/New Listing/.test(document.body.innerText);
  await o.tap('nav[data-tour="bottom-nav"] [data-tour="sell-shortcut"]'); check(await o.until(form, null, 20000), 'Sell opens the new-listing form, on top of the game'); await sleep(1200); check(!(await o.drawing()), 'which stands still under it');
  await o.page.goBack(); check(await o.until(closed, null, 10000) && await o.is('is-game') && await o.there('.pw-hud') === 1, "the phone's Back closes it, with the game still there"); await sleep(700); check(await o.drawing(), 'and moving again');
  await o.bar('Home'); await o.is('is-map'); await sleep(900); await o.tap('nav[data-tour="bottom-nav"] [data-tour="sell-shortcut"]'); check(await o.until(form, null, 20000), 'and on top of the map'); await sleep(400); await o.page.goBack(); check(await o.until(closed, null, 10000) && await o.is('is-map', 'at-half') && await o.where() === '/explore', 'with the map under it');
  const g = await phone({ storage: { ...PLAYED, 'sellio-world-start': 'game' } }); await g.go('/explore');
  check(await g.game() && await g.is('is-game'), '"Open Sellio in: Game" opens the game'); await sleep(500); await g.tap('[data-testid="home-to-map"]'); check(await g.map() && await g.is('is-map', 'at-half'), 'and its map is a tap away');
  const w = await phone(); await w.go('/World'); check(await w.game() && await w.is('is-game', 'at-mini') && await w.where() === '/World', '/World is the game, with the same search bar');
  await w.tap('[data-testid="home-to-map"]'); check(await w.map(), 'and the same map');
  const n = await phone({ storage: WHO_KEPT, world: {} }); await n.go('/explore'); await n.map(); await sleep(1200);
  check(/Pick a hero and start/.test(await n.text('.hf-world')), 'someone without a hero is asked to pick one'); await n.tap('[data-testid="home-play"]'); check(await n.until(() => !!document.querySelector('.pw-sheet.hero.open') && !document.querySelector('.pw-loading'), null, 90000), 'and does so at the gate');
});

await section('A business', async () => {
  // Its bar has Counter in the middle and Orders is a tab on the edge (components/navigation/OrdersTab.jsx): on Home it
  // stands clear of what is there, wherever the sheet is, and in the game too
  for (const [name, width, height] of [['a tall phone', 412, 892], ['a phone', 390, 844], ["a phone's browser", 390, 664], ['a small phone', 360, 640], ['the smallest', 375, 553]]) {
    const o = await phone({ who: 'merchant', view: { viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } }); await o.go('/explore'); await o.map(); await o.until(() => !!document.querySelector('[data-testid="orders-tab"]'), null, 15000); await sleep(2400);
    const look = () => o.page.evaluate(() => {
      const tab = document.querySelector('[data-testid="orders-tab"]'), r = tab?.getBoundingClientRect(); if (!r || getComputedStyle(tab).visibility === 'hidden') return 'no tab';
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!tab.contains(hit)) return `covered by ${hit?.className || hit?.tagName}`;
      const on = [...document.querySelectorAll('.hm-play,.hm-ctl button,.hm-credit,[data-testid="explore-search-ring"],[data-testid="explore-top-actions"]>*,[data-testid="explore-location"],.hm-shop,.hf-kind,.hf-tool,.hf-world,.pw-acts button,.pw-stick-base,.pw-mission,.pw-coins,.pw-mini,.hm-to-map')].filter((el) => { const b = el.getBoundingClientRect(), s = getComputedStyle(el); return b.width && s.visibility !== 'hidden' && s.opacity !== '0' && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top && !(el.closest('.hm-page') && !el.closest('.hm-ride') && getComputedStyle(el.closest('.hm-explore>.relative') || el).opacity === '0'); });
      return on.length ? `over ${on.map((el) => el.className || el.tagName).join(' | ')}` : null;
    });
    const half = await look(); if (width === 390) await o.shot(`business-${height}`);
    await o.tap('.hm-grab'); await sleep(700); const mini = await look();
    await o.tap('.hm-play'); await o.game(); await sleep(1600); const game = await look(); if (width === 390) await o.shot(`business-${height}-game`);
    check(!half && !mini && !game, `${name} (${width} × ${height}): the Orders tab is in the open, over nothing`, { half, mini, game });
    if (height === 844) {
      await o.tap('.pw-acts .pw-round >> nth=1'); await sleep(700); check(await look() === 'no tab', 'away while a panel of the game is open'); await o.page.goBack(); await sleep(600);
      await o.tap('[data-testid="home-to-map"]'); await o.is('is-map'); await sleep(1200); await o.tap('[data-testid="home-search"]'); await o.is('at-full'); await sleep(500); const r = await o.page.evaluate(() => document.querySelector('[data-testid="orders-tab"]').getBoundingClientRect().top); check(r > 400 && !(await look())?.startsWith('covered'), 'on Explore it is where it always was', r);
      await o.tap('[data-testid="explore-to-map"]'); await o.is('at-half'); await sleep(600); await o.tap('[data-testid="orders-tab"]'); check(await o.until(() => /orders/i.test(location.pathname), null, 8000), 'and a tap opens Orders', await o.where());
    }
  }
});

await section("A shop's card", async () => {
  const o = await phone(); await o.go('/explore'); await o.map(); await sleep(2600);
  // (a tap on its pin, with the map brought over it)
  const pick = async (which) => {
    const shop = o.state.marked.find((x) => x.country === 'Singapore' && which(x));
    await o.page.evaluate(({ lng, lat }) => window.__sellioHome.current.map.map.jumpTo({ center: [lng, lat], zoom: 17.6, pitch: 0 }), shop); await sleep(1200);
    const at = await o.page.evaluate(({ id }) => { const m = window.__sellioHome.current.map.map, f = m.queryRenderedFeatures({ layers: ['shops'] }).find((x) => x.properties.id === id), p = f && m.project(f.geometry.coordinates); return p && [p.x, p.y]; }, shop);
    if (at) await o.page.touchscreen.tap(...at);
    await o.until(() => !!document.querySelector('[data-testid="home-shop"]'), null, 5000); await sleep(1000); return `${shop.name.trim() === (await o.text('[data-testid="home-shop"] h2')) ? '' : `not ${shop.name}: `}${await o.text('[data-testid="home-shop"]')}`;
  };
  const m = await pick((x) => x.type === 'merchant');
  check(/Shop/.test(m) && /\d+ (m|km)/.test(m) && /Open until 21:00|Opens at 09:00/.test(m) && /Directions/.test(m) && /Visit shop/.test(m), 'a merchant: how far, its hours, directions', m); await o.shot('phone-shop');
  await o.page.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; }); await o.tap('.hm-shop-go button:has-text("Directions")');
  check(/google\.com\/maps\/dir\/\?api=1&destination=1\.4\d+%2C103\.7\d+/.test((await o.page.evaluate(() => window.__opened))[0] || ''), 'the way there opens in Maps', await o.page.evaluate(() => window.__opened));
  await o.page.goBack(); check(await o.until(() => !document.querySelector('[data-testid="home-shop"]'), null, 4000) && await o.where() === '/explore', "the phone's Back closes the card"); await sleep(500);
  const old = await pick((x) => x.type === 'individual' && !x.exact);
  check(/Home seller/.test(old) && /about \d/.test(old) && /by area only/i.test(old) && !/Directions/.test(old), 'a home seller saved by area, before the exact spot was kept: no directions', old); await o.shot('phone-home-seller-area'); await o.page.goBack(); await sleep(500);
  const h = await pick((x) => x.type === 'individual' && x.exact);
  check(/Home seller/.test(h) && /\d+ (m|km)/.test(h) && !/about \d/.test(h) && /Sells from home\. Chat with them before you go\./.test(h) && /Directions/.test(h), 'a home seller: their spot, the way there, and "chat first"', h); await o.shot('phone-home-seller');
  await o.tap('.hm-shop-go button:has-text("In the game")'); check(await o.game() && await o.is('is-game'), '"In the game" opens it'); check(await o.until(() => !!document.querySelector('.pw-sheet.open'), null, 90000), 'and walks the hero to its door');
});

// "Where is your shop?" (src/home/PlacePicker.jsx), as numbers and words
const picker = (o) => ({
  open: () => o.until(() => !!window.__pick && !!document.querySelector('[data-testid="place-picker"] canvas')),
  gone: () => o.until(() => !document.querySelector('[data-testid="place-picker"]'), null, 6000),
  still: async () => { await o.until(() => window.__pick && !window.__pick.map.isMoving() && window.__pick.map.areTilesLoaded() && !document.querySelector('.pp.moving'), null, 9000); await sleep(350); },
  view: () => o.page.evaluate(() => { const m = window.__pick.map; return { zoom: +m.getZoom().toFixed(2), at: m.getCenter().toArray() }; }),
  // (it goes to the shop's address, or to where the phone is, by itself)
  there: async (at) => { await o.until((to) => { const m = window.__pick?.map; if (!m || m.isMoving()) return false; const c = m.getCenter(); return m.getZoom() > 17.5 && Math.hypot((c.lng - to[0]) * 111290, (c.lat - to[1]) * 110574) < 2; }, at, 15000); },
  found: () => o.page.locator('[data-testid="place-found"] li').allInnerTexts(),
  type: async (words) => { await o.tap('[data-testid="place-words-field"]'); await o.page.fill('[data-testid="place-words-field"]', ''); await o.page.keyboard.type(words); },
  line: () => o.text('[data-testid="place-line"]'), words: async () => (await o.there('[data-testid="place-words"]') ? o.text('[data-testid="place-words"]') : ''),
  ready: () => o.page.evaluate(() => !document.querySelector('[data-testid="place-save"]').disabled),
  // (where a place is on the screen, and what is under a point of it)
  spot: (at) => o.page.evaluate((p) => { const { x, y } = window.__pick.map.project(p); return [x, y]; }, at),
  under: (x, y) => o.page.evaluate(([a, b]) => window.__pick.map.unproject([a, b]).toArray(), [x, y]),
  pin: () => o.page.evaluate(() => { const el = document.querySelector('.pp-pin'), r = el?.getBoundingClientRect(); return el && getComputedStyle(el).opacity === '1' ? [r.left, r.top] : null; }),
});
const apart = (a, b) => Math.hypot((a[0] - b[0]) * 111290, (a[1] - b[1]) * 110574); // metres
const BLOCK = [103.78117, 1.436105]; // 102 Woodlands Street 13, the address in its profile (world-home/site.mjs)

await section('A seller puts a shop on the map', async () => {
  // a merchant, by hand
  const o = await phone({ who: 'merchant', leave: 'prompt', spot: {} }), p = picker(o); await o.go('/explore'); await o.map(); await o.until(() => !!document.querySelector('[data-testid="home-spot"]'), null, 15000); await sleep(1500);
  check(/Put your shop on the map/.test(await o.text('[data-testid="home-spot"]')) && await o.there('[data-testid="home-play"]') === 0 && await o.page.evaluate(visible, '.hm-play'), "a business that isn't on the map: a card asks for it in the game card's place, and Play is still there", await o.text('[data-testid="home-spot"]')); await o.shot('spot-ask');
  await o.tap('[data-testid="home-spot-add"]'); check(await p.open(), 'Add opens "Where is your shop?"'); await p.there(BLOCK); await p.still(); const first = await p.view();
  check(await o.page.evaluate(() => Math.abs(document.querySelector('.pp-card').getBoundingClientRect().bottom - innerHeight) < 1), 'its card stands at the foot of the screen');
  check(apart(first.at, BLOCK) < 2 && first.zoom === 17.6 && await p.ready() && !!(await p.pin()) && JSON.stringify(o.state.looked) === '["730102"]', 'it goes to the shop’s own address by itself, and that can be saved', { first, line: await p.line(), looked: o.state.looked }); await o.shot('spot-1-address');
  // another address, typed: a building by its name, then a street
  await p.type('cause'); check(await o.until(() => document.querySelectorAll('[data-testid="place-found"] li').length === 2, null, 6000), 'a few letters list what they may be', await p.found()); await o.shot('spot-1-typed'); check(/Causeway Point\n1 Woodlands Square, Woodlands, 738099/.test((await p.found())[0]), 'each by its name and address', await p.found());
  await o.page.locator('[data-testid="place-found"] li').first().tap(); await p.there([103.786, 1.4361]); await p.still(); check(apart((await p.view()).at, [103.786, 1.4361]) < 2 && await p.ready() && await o.there('[data-testid="place-found"]') === 0, 'a tap brings the pin to it', await p.view());
  await p.type('Woodlands Causeway'); await o.page.keyboard.press('Enter'); await o.until(() => window.__pick.map.getZoom() < 16, null, 9000); await p.still(); const road = await p.view(); check(apart(road.at, [103.7702, 1.4461]) < 5 && road.zoom < 15.4 && !(await p.ready()) && !(await p.pin()) && await p.line() === 'Type your shop’s address, or tap where it is on the map.', 'a street is too long to save: it comes near, and says how to go on', { road, line: await p.line() });
  await p.type('nowhere at all'); check(await o.until(() => /Nothing found by those words/.test(document.querySelector('[data-testid="place-found"]')?.innerText || ''), null, 6000), 'nothing by that name: it says so'); await o.tap('.pp-clear'); check(await o.there('[data-testid="place-found"]') === 0 && await o.page.inputValue('[data-testid="place-words-field"]') === '', 'and is cleared in a tap'); await o.page.evaluate(() => document.activeElement.blur()); await sleep(200);
  // by hand
  const aim = await p.under(150, 420); await o.page.touchscreen.tap(150, 420); await sleep(300); await p.still(); const second = await p.view();
  check(apart(second.at, aim) < 12 && second.zoom > 15.4 && await p.ready(), 'a tap brings that spot under the pin, closer', { off: apart(second.at, aim), second });
  // (a building whose number the map has)
  const at = await o.page.evaluate(() => { const m = window.__pick.map; return m.querySourceFeatures('streets', { sourceLayer: 'housenumber' }).map((f) => m.project(f.geometry.coordinates)).filter((q) => q.x > 60 && q.x < 330 && q.y > 120 && q.y < 560).sort((q, r) => Math.hypot(q.x - 195, q.y - 340) - Math.hypot(r.x - 195, r.y - 340)).map((q) => [q.x, q.y])[0]; });
  const door = await p.under(...at); await o.page.touchscreen.tap(...at); await sleep(300); await p.still(); const third = await p.view(), pin = await p.pin(), under = pin && await p.under(...pin);
  check(apart(third.at, door) < 3 && third.zoom === 17.6 && under && apart(under, door) < 3, 'and the next one the door, the point of the pin on it', { off: apart(third.at, door), third, pin, under: under && apart(under, door) });
  check(/^No\. 1\d\d(, near Street \d)?$/.test(await p.words()) && await p.line() === 'Move the map until the pin is on your door.', 'it says where that is', await p.words()); await o.shot('spot-2-door');
  const cdp = await o.context.newCDPSession(o.page), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', 200, 400); for (let i = 1; i <= 12; i += 1) { await touch('touchMove', 200 - i * 5, 400 - i * 3); await sleep(16); } const lifted = await o.page.evaluate(() => document.querySelector('.pp').classList.contains('moving') && document.querySelector('[data-testid="place-save"]').disabled); await sleep(200); await touch('touchEnd'); await p.still(); const moved = await p.view();
  check(lifted && apart(moved.at, third.at) > 8 && moved.zoom === 17.6, 'moved by hand, the pin lifts and lands again', { lifted, off: apart(moved.at, third.at) });
  check(!(await o.page.evaluate(() => document.getElementById('root').contains(document.activeElement))) && await o.page.evaluate(() => document.getElementById('root').inert), 'the page behind it rests');
  await o.tap('[data-testid="place-save"]'); check(await p.gone(), 'Save closes it'); const sent = o.state.asked.save_shop_place;
  check(sent && apart([sent.p_lng, sent.p_lat], moved.at) < 0.5 && sent.p_tenant_id === 'demo-mine' && !!sent.p_area, 'the door is saved, to the metre', sent);
  check(await o.until(() => /Sunny Side Bakes/.test(document.querySelector('[data-testid="home-shop"]')?.innerText || ''), null, 9000) && /is on the map/.test(await o.page.locator('[data-sonner-toast]').first().innerText().catch(() => '')), 'and its pin and card show on Home', await o.text('[data-testid="home-shop"]')); await sleep(1800); await o.shot('spot-3-saved'); check(/Shop/.test(await o.text('[data-testid="home-shop"]')) && /Directions/.test(await o.text('[data-testid="home-shop"]')), 'with the way to its door', await o.text('[data-testid="home-shop"]'));
  await o.tap('.hm-x'); await sleep(700); check(await o.there('[data-testid="home-spot"]') === 0 && await o.there('[data-testid="home-play"]') === 1 && !(await o.page.evaluate(() => document.getElementById('root').inert)), "the game's card is back");
  check(!o.errors.length, 'nothing went wrong on the way', o.errors);

  // a home seller, with no address in the profile: where the phone is
  const h = await phone({ spot: {}, leave: 'granted' }), q = picker(h); await h.go('/explore'); await h.map(); await h.until(() => !!document.querySelector('[data-testid="home-spot"]'), null, 15000); await sleep(1500);
  await h.tap('[data-testid="home-spot-add"]'); await q.open(); await q.there(HERE); await q.still(); const near = await q.view();
  check(apart(near.at, HERE) < 2 && near.zoom === 17.6 && await q.ready() && await h.text('.pp-head h1') === 'Where do you sell from?', 'it goes to where the phone is by itself, exactly', { near, off: apart(near.at, HERE) });
  check(await q.line() === 'Everyone on Sellio sees this exact spot. If you’d rather not show your home, put the pin nearby.', 'and says that everyone will see it, before it is saved', await q.line());
  const drawn = await h.page.evaluate(() => { const m = window.__pick.map; return [...new Set(m.queryRenderedFeatures().filter((f) => f.source !== 'streets').map((f) => f.layer.id))]; }), pinned = await q.pin();
  check(!drawn.length && pinned && apart(await q.under(...pinned), HERE) < 2, 'the pin stands on the spot, with nothing big drawn round it', { drawn, pinned }); await h.shot('spot-4-home');
  await h.tap('[data-testid="place-save"]'); await q.gone(); const kept = h.state.asked.save_shop_place;
  check(kept && apart([kept.p_lng, kept.p_lat], HERE) < 0.5 && !!kept.p_area, 'that spot is saved, to the metre', kept);
  await h.until(() => !!document.querySelector('[data-testid="home-shop"]'), null, 9000); await sleep(1200); check(/Sunny Side Bakes/.test(await h.text('[data-testid="home-shop"]')) && /Sells from home/.test(await h.text('[data-testid="home-shop"]')) && /Directions/.test(await h.text('[data-testid="home-shop"]')), 'and their card shows it, with the way there', await h.text('[data-testid="home-shop"]')); await h.shot('spot-5-home-saved'); check(!h.errors.length, 'nothing went wrong on the way', h.errors);
  // one saved by area, from before: it opens near it, and asks for the spot
  const w = await phone({ spot: { at: [103.7775, 1.4375], area: 'Marsiling', byArea: true }, leave: 'prompt' }), v = picker(w); await w.go('/TenantSettings?tab=selling'); await w.until(() => /Selling/.test(document.body.innerText), null, 30000); if (!(await w.there('[data-testid="selling-settings"]'))) await w.page.locator('button:has-text("Selling")').first().tap(); await w.until(() => !!document.querySelector('[data-testid="map-place-set"]'), null, 9000);
  check(/On the map by area only\. Move it to your exact spot\./.test(await w.text('[data-testid="map-place"]')), 'a place saved by area, before: Settings says so', await w.text('[data-testid="map-place"]')); await w.tap('[data-testid="map-place-set"]'); await v.open(); await v.still(); check((await v.view()).zoom === 14.7 && !(await v.ready()), 'and it can’t be saved again as it is', await v.view());
});

await section("What the seller's step does when it can't", async () => {
  // put off
  const o = await phone({ who: 'merchant', spot: {} }), p = picker(o); await o.go('/explore'); await o.map(); await o.until(() => !!document.querySelector('[data-testid="home-spot"]'), null, 15000); await sleep(900);
  await o.tap('[data-testid="home-spot"] .hf-later'); check(await o.until(() => !document.querySelector('[data-testid="home-spot"]') && !!document.querySelector('[data-testid="home-play"]'), null, 4000), '"Later": the game’s card'); await o.page.reload(); await o.map(); await sleep(2200);
  check(await o.there('[data-testid="home-spot"]') === 0, 'and it stays put off'); await o.page.evaluate(() => { const k = 'sellio-place-later', v = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify({ ...v, at: v.at - 8 * 864e5 })); }); await o.page.reload(); await o.map();
  check(await o.until(() => !!document.querySelector('[data-testid="home-spot"]'), null, 9000), 'for a week');
  // ways out: the phone's Back, Escape, the cross
  for (const [name, out] of [["the phone's Back", () => o.page.goBack()], ['Escape', () => o.page.keyboard.press('Escape')], ['the cross', () => o.tap('.pp-round')]]) { await sleep(500); await o.tap('[data-testid="home-spot-add"]'); await p.open(); await sleep(500); await out(); check(await p.gone() && await o.where() === '/explore' && await o.there('[data-testid="home-spot"]') === 1, `${name} closes it, on Home as it was`, await o.where()); }
  check(o.state.asked.save_shop_place === undefined, 'with nothing saved'); check(!o.errors.length, 'and no errors', o.errors);
  // not allowed to look; no connection
  const n = await phone({ who: 'merchant', leave: 'denied', spot: {} }), r = picker(n); await n.go('/explore'); await n.map(); await n.until(() => !!document.querySelector('[data-testid="home-spot"]'), null, 15000); await sleep(900); await n.tap('[data-testid="home-spot-add"]'); await r.open(); await r.there(BLOCK); await r.still();
  await n.tap('[data-testid="place-here"]'); check(await n.until(() => /can’t see where you are/.test(document.querySelector('[data-testid="place-line"]')?.innerText || ''), null, 5000), 'a "no" to its place is said plainly, and by hand still works', await r.line()); await n.shot('spot-6-denied');
  await n.page.touchscreen.tap(195, 380); await sleep(300); await r.still(); await n.page.touchscreen.tap(195, 380); await sleep(300); await r.still(); n.state.offline = true; await n.tap('[data-testid="place-save"]');
  check(await n.until(() => /couldn’t reach Sellio|You’re offline/.test(document.querySelector('[data-testid="place-line"]')?.innerText || ''), null, 20000) && await r.ready(), 'no connection: it says so, and keeps the place to try again', await r.line()); n.state.offline = false; await n.tap('[data-testid="place-save"]'); check(await r.gone(), 'and then it is saved');
  // no address search
  const s = await phone({ who: 'merchant', leave: 'prompt', spot: {}, finds: false }), f = picker(s); await s.go('/explore'); await s.map(); await s.until(() => !!document.querySelector('[data-testid="home-spot"]'), null, 15000); await sleep(900); await s.tap('[data-testid="home-spot-add"]'); await f.open(); await sleep(1500); await f.still();
  check(apart((await f.view()).at, [103.787, 1.437]) < 5 && !(await f.ready()) && !/isn’t answering/.test(await f.line()), 'no address search: it stays over the part of town in the address, with no complaint', { view: await f.view(), line: await f.line() });
  await f.type('causeway'); check(await s.until(() => /The address search isn’t answering just now\. Move the map by hand instead\./.test(document.querySelector('[data-testid="place-line"]')?.innerText || ''), null, 9000), 'typed all the same: it says to do it by hand', await f.line());
  // who isn't offered it
  for (const [name, spot] of [['a shop with nothing for sale', { onSale: false }], ['staff who may not change its settings', { refuse: 'not_allowed' }], ['a shop that is on the map', { at: [103.7805, 1.4345], area: 'Woodlands Street 13' }], ['a database without places', null]]) {
    const x = await phone({ who: 'merchant', spot }); await x.go('/explore'); await x.map(); await sleep(2600); x.errors.splice(0, x.errors.length, ...x.errors.filter((e) => !/404|400/.test(e)));
    check(await x.there('[data-testid="home-spot"]') === 0 && await x.there('[data-testid="home-play"]') === 1 && !x.errors.length, `${name}: not asked`, x.errors);
  }
});

await section("The seller's step on other screens", async () => {
  // the pin stands in the middle of what is free of the card, wherever that is, and everything is in reach
  for (const [name, width, height, touch, language] of [['a small phone, in Malay', 360, 640, true, 'ms'], ['the narrowest', 320, 568, true, 'en'], ['a folding phone, open', 749, 827, true, 'id'], ['a tablet, in Chinese', 820, 1180, true, 'zh'], ['a phone held sideways', 844, 390, true, 'en'], ['a computer', 1280, 800, false, 'en']]) {
    const o = await phone({ who: 'merchant', spot: {}, storage: { ...PLAYED, sellio_app_language: language }, view: { viewport: { width, height }, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1 } }), p = picker(o); await o.go('/explore'); await o.map(); await o.until(() => !!document.querySelector('[data-testid="home-spot-add"]'), null, 15000); await sleep(1500);
    await o.page.locator('[data-testid="home-spot-add"]:visible').first().click(); await p.open(); await p.there(BLOCK); await p.still(); await o.page.click('[data-testid="place-here"]'); await sleep(500); await p.still(); const pin = await p.pin(), under = pin && await p.under(...pin);
    const fits = await o.page.evaluate(() => {
      const box = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }, hit = (s) => { const el = document.querySelector(s), r = el.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return el.contains(e); };
      return { card: box('.pp-card'), head: box('.pp-head'), reach: ['.pp-round', '[data-testid="place-words-field"]', '[data-testid="place-find"]', '[data-testid="place-save"]', '[data-testid="place-here"]'].every(hit), cut: [...document.querySelectorAll('.pp-card button,.pp-head h1')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.innerText), over: document.documentElement.scrollWidth > innerWidth };
    });
    const [l, t, r, b] = fits.card, foot = Math.abs(l + r - width) < width * 0.1, middle = foot ? [width / 2, (fits.head[3] + t) / 2] : l > width / 2 ? [l / 2, height / 2] : [(r + width) / 2, height / 2];
    check(under && apart(under, HERE) < 2 && Math.abs(pin[0] - middle[0]) < 6 && Math.abs(pin[1] - middle[1]) < 34 && fits.reach && !fits.cut.length && !fits.over && b <= height, `${name} (${width} × ${height})`, { pin, middle, off: under && apart(under, HERE), ...fits });
  }
});

await section('The shop in Settings', async () => {
  const place = '[data-testid="map-place"]';
  // a business: under its address
  const o = await phone({ who: 'merchant', spot: {} }), p = picker(o); await o.go('/TenantSettings');
  const unfold = async () => { await o.until(() => /Location & Contact/.test(document.body.innerText), null, 30000); if (!(await o.until((s) => !!document.querySelector(s), `${place} button:not([aria-busy])`, 5000))) { await o.page.locator('button:has-text("Location & Contact")').first().tap(); await o.until((s) => !!document.querySelector(s), `${place} button:not([aria-busy])`, 6000); } };
  await unfold();
  await o.page.locator(place).scrollIntoViewIfNeeded(); await sleep(700); check(/Your place on Sellio’s map/.test(await o.text(place)) && /way to your door/.test(await o.text(place)) && await o.there('[data-testid="map-place-on"]') === 0 && !o.files.some((f) => /^names-|maplibre/.test(f)), 'a business: a line under its address, and no map until it is asked for', [await o.text(place), o.files.filter((f) => /names-|maplibre/.test(f))]); await o.shot('spot-settings-1');
  await o.tap('[data-testid="map-place-set"]'); await p.open(); await p.there(BLOCK); await p.still(); await o.tap('[data-testid="place-here"]'); await sleep(500); await p.still(); check((await p.view()).zoom === 17.6 && apart((await p.view()).at, HERE) < 2 && await p.ready(), '"I’m here now" puts the pin where the phone is', await p.view()); await o.shot('spot-settings-2');
  await o.tap('[data-testid="place-save"]'); await p.gone(); check(await o.until(() => /On the map: /.test(document.querySelector('[data-testid="map-place-on"]')?.innerText || ''), null, 5000), 'saved, and it says where', await o.text(place)); await sleep(500); await o.shot('spot-settings-3');
  await o.tap('[data-testid="map-place-set"]'); await p.open(); await p.still(); check((await p.view()).zoom === 17.6 && apart((await p.view()).at, HERE) < 2, '"Move it" opens on the place it has'); await o.page.goBack(); check(await p.gone() && /TenantSettings/i.test(await o.where()), "and the phone's Back leaves it there");
  await o.tap('[data-testid="map-place-see"]'); check(await o.until(() => location.pathname === '/explore' && /Sunny Side Bakes/.test(document.querySelector('[data-testid="home-shop"]')?.innerText || ''), null, 30000), '"See it on the map": Home, with its card', await o.where()); await sleep(2600); const v = await o.view(), sits = await o.page.evaluate((at) => { const m = window.__sellioHome.current.map.map, q = m.project(at), top = document.querySelector('[data-testid="home-shop"]').getBoundingClientRect().top; return { x: Math.round(q.x), y: Math.round(q.y), card: Math.round(top) }; }, HERE); check(v && v.zoom > 15.9 && apart(v.at, HERE) < 6 && Math.abs(sits.x - 195) < 6 && sits.y > 120 && sits.y < sits.card - 60, 'and its pin in the middle of the map, clear of the card', { v, sits }); await o.shot('spot-settings-4'); check(!o.errors.length, 'nothing went wrong on the way', o.errors);
  await o.go('/TenantSettings'); await unfold();
  await o.tap('[data-testid="map-place-off"]'); check(await o.until(() => !document.querySelector('[data-testid="map-place-on"]') && /Your place is kept/.test(document.querySelector('[data-testid="map-place-off-note"]')?.innerText || ''), null, 6000) && await o.there('[data-testid="map-place-see"]') === 0, '"Take it off" takes it off the map at once, and says that its place is kept', await o.text(place)); await o.page.locator(place).scrollIntoViewIfNeeded(); await sleep(400); await o.shot('spot-settings-6');
  await o.go('/explore'); await o.map(); await sleep(2400); check(await o.there('[data-testid="home-spot"]') === 0 && !(await o.page.evaluate(() => window.__sellioHome.current.map.map.getSource('shops').serialize().data.features?.some?.((f) => f.properties.id === 'demo-mine'))), 'Home doesn’t ask for it again'); await o.go('/TenantSettings'); await unfold();
  await o.tap('[data-testid="map-place-back"]'); check(await o.until(() => /On the map: /.test(document.querySelector('[data-testid="map-place-on"]')?.innerText || ''), null, 6000) && JSON.stringify(o.state.calls).includes('show_shop_place'), '"Put it back": where it was', await o.text(place));
  // a home seller: at the top of Selling
  const h = await phone({ spot: { at: [103.7775, 1.4375], area: 'Marsiling' } }); await h.go('/TenantSettings?tab=selling'); await h.until(() => !!document.querySelector('[data-testid="selling-settings"]') || /Selling/.test(document.body.innerText), null, 30000); if (!(await h.there('[data-testid="selling-settings"]'))) await h.page.locator('button:has-text("Selling")').first().tap(); await h.until((s) => !!document.querySelector(s), place, 9000); await sleep(600);
  check(/at the exact spot you choose/.test(await h.text(place)) && /On the map: Marsiling/.test(await h.text(place)), 'a home seller: the same, and that it is the exact spot', await h.text(place)); await h.shot('spot-settings-5');
  // every other seller has it too, before shoppers have the map: it says so, and has no way to a map that isn't there
  const later = /Shoppers will soon see the shops near them on a map/;
  const s = await phone({ who: 'seller', storage: {}, spot: {} }), r = picker(s); await s.go('/TenantSettings?tab=selling'); await s.until(() => /Selling/.test(document.body.innerText), null, 30000); if (!(await s.there('[data-testid="selling-settings"]'))) await s.page.locator('button:has-text("Selling")').first().tap().catch(() => {}); await s.until((sel) => !!document.querySelector(sel), `${place} button:not([aria-busy])`, 9000); await sleep(600);
  check(later.test(await s.text(place)) && !s.files.some((f) => /maplibre/.test(f)), 'another home seller: told that the map is on its way, and to set their place now', await s.text(place)); await s.shot('spot-settings-7');
  await s.tap('[data-testid="map-place-set"]'); await r.open(); await r.there(HERE); await r.still(); check(/^Everyone on Sellio sees this exact spot/.test(await s.text('[data-testid="place-line"]')), 'told before saving that everyone will see the exact spot', await s.text('[data-testid="place-line"]')); await s.tap('[data-testid="place-save"]'); await r.gone();
  check(await s.until(() => /Your place is set: /.test(document.querySelector('[data-testid="map-place-on"]')?.innerText || ''), null, 6000) && await s.there('[data-testid="map-place-see"]') === 0 && /Your place is saved/.test(await s.page.evaluate(() => document.body.innerText)), 'saved: it says so, with no way to a map they don’t have', await s.text(place)); await s.shot('spot-settings-8'); check(!s.errors.length, 'nothing went wrong on the way', s.errors);
  // from a notification ("Put your shop on the map"): straight to the step, once
  const n = await phone({ who: 'seller', storage: {}, spot: {} }), q = picker(n); await n.go('/TenantSettings?set=place'); await q.open(); check(await n.there('[data-testid="place-picker"]') === 1 && await n.page.evaluate(() => window.location.search) === '', "a notification's link opens it by itself, and leaves the address clean", await n.page.evaluate(() => window.location.href)); await n.shot('spot-asked');
  await n.tap('[data-testid="place-picker"] .pp-round'); await n.until(() => !document.querySelector('[data-testid="place-picker"]'), null, 4000); await sleep(900); check(await n.there('[data-testid="place-picker"]') === 0 && await n.there(`${place} [data-testid="map-place-set"]`) === 1 && await n.there('[data-testid="selling-settings"]') === 1, 'closed, it stays closed, on Selling', await n.text(place));
  await n.page.reload(); await n.until(() => /Selling/.test(document.body.innerText), null, 30000); await sleep(2500); check(await n.there('[data-testid="place-picker"]') === 0, 'and loading the page again doesn’t open it'); check(!n.errors.length, 'nothing went wrong on the way', n.errors);
  const k = await phone({ who: 'business', storage: {}, spot: { at: HERE, area: 'Woodlands Street 13' } }); await k.go('/TenantSettings'); await k.until(() => /Location & Contact/.test(document.body.innerText), null, 30000); await sleep(2500);
  if (!(await k.there('[data-testid="business-address-map"]'))) { await k.page.locator('button:has-text("Location & Contact")').first().tap(); await sleep(1500); }
  check(later.test(await k.text(place)) && /Your place is set: Woodlands Street 13/.test(await k.text(place)) && await k.there('[data-testid="map-place-see"]') === 0 && await k.there('[data-testid="business-address-map"]') === 1, 'and another business, under its address', await k.text(place));
});

await section('When something is missing', async () => {
  const g = await phone({ webgl: false }); await g.go('/explore');
  check(await g.explore() && !(await g.seen()).includes('map') && await g.there('[data-testid="explore-categories"]') === 1, 'no 3D on this device: Explore, as before');
  const s = await phone({ streets: false }); await s.go('/explore');
  check(await s.until(() => !!document.querySelector('.hm.no-map.at-full')) && await s.explore(), 'no streets to be had: Explore, in the same Home'); await s.shot('phone-no-streets');
  check(await s.there('[data-testid="explore-to-map"]') === 0 && await s.there('nav[data-tour="bottom-nav"]') === 1, 'with no way to a map that is not there', [await s.page.evaluate(() => document.querySelector('.hm')?.className), await s.there('[data-testid="explore-to-map"]'), await s.there('nav[data-tour="bottom-nav"]')]);
  s.state.streets = true; await s.page.evaluate(() => window.dispatchEvent(new Event('online'))); check(await s.until(() => !!document.querySelector('[data-testid="explore-to-map"]')), 'connected again: the map is back'); await s.tap('[data-testid="explore-to-map"]'); check(await s.is('at-half', 'map-up'), 'a tap away');
  const p = await phone({ onMap: false }); await p.go('/explore'); await p.map(); await sleep(2200);
  check(await p.there('.hf-card:not(.hf-ghost)') >= 8 && await p.text('.hf-near h2') === 'Popular' && await p.page.evaluate(() => !!document.querySelector('.hm-you')), 'a database that knows no places yet: the map without shops, and what is popular', await p.text('.hf-near'));
  await p.tap('.hf-kind >> nth=1'); await sleep(900); check(p.state.calls.filter((c) => c === 'explore_places').length === 1 && p.state.calls.filter((c) => c === 'explore_near').length === 1, 'and it is asked about them once', p.state.calls.filter((c) => /places|near/.test(c)));
  p.errors.splice(0, p.errors.length, ...p.errors.filter((e) => !/404/.test(e)));
});

await section('Bigger screens', async () => {
  const o = await phone({ view: DESK }); await o.go('/explore'); await o.map(); await sleep(2600); await o.shot('desk-home');
  check(await o.is('aside') && await o.page.locator('[data-testid="explore-top-bar"] nav a').count() === 4 && !(await o.page.locator('nav[data-tour="bottom-nav"]').isVisible()), "a computer: Sellio's header over the map, the shortcuts at its left");
  await o.page.click('[data-testid="home-search-aside"]'); check(await o.is('at-full') && await o.explore() && await o.page.evaluate(() => document.activeElement?.type === 'search'), 'the search opens Explore'); await sleep(400); await o.shot('desk-search');
  await o.page.click('button:has-text("Cancel")'); check(await o.is('at-half'), 'and Cancel comes back'); await sleep(400);
  await o.page.click('.hm-panel [data-testid="home-play"]'); check(await o.game() && await o.is('is-game'), 'Play'); await sleep(1500); await o.shot('desk-game');
  await o.page.click('.hm-panel [data-testid="home-to-map"]'); check(await o.is('is-map'), 'and the map again');
  for (const [name, width, height] of [['a folding phone, open', 749, 827], ['one set to show more', 902, 817], ['a tablet', 1180, 820], ['a phone held sideways', 844, 390]]) {
    const w = await phone({ view: { viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } }); await w.go('/explore'); await w.map(); await sleep(2200); await w.shot(`wide-${width}`);
    const fits = await w.page.evaluate(() => { const play = [...document.querySelectorAll('[data-testid="home-play"]')].find((el) => el.getBoundingClientRect().width), r = play?.getBoundingClientRect(), nav = document.querySelector('nav[data-tour="bottom-nav"]')?.getBoundingClientRect(); return { play: r && r.bottom <= (nav?.height ? nav.top : innerHeight) && r.right <= innerWidth, over: document.documentElement.scrollWidth <= innerWidth }; });
    check(fits.play && fits.over, `${name}: the way into the game shows whole, nothing sticks out`, fits);
    await w.page.locator('[data-testid="home-play"]:visible').first().tap(); await w.game(); await sleep(1500); await w.shot(`wide-${width}-game`);
    const at = (selector) => w.page.evaluate((s) => [...document.querySelectorAll(s)].some((el) => { const r = el.getBoundingClientRect(), hit = r.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && (el.contains(hit) || (hit.contains(el) && !hit.contains(document.querySelector('.hm')))); }), selector);
    const reach = { stick: await at('.pw-stick .pw-stick-base'), main: await at('.pw-main'), search: await at('[data-testid="home-search"],[data-testid="home-search-aside"]'), map: await at('[data-testid="home-to-map"]') };
    check(Object.values(reach).every(Boolean), '  in the game: the stick, the big button, the search and the way out are all in reach', reach);
  }
});

await section('The whole picture', async () => {
  // (Chrome 159: see .pw-canvas in world.css.) The ground behind the game in one loud colour: any of it on
  // screen is picture that has gone missing
  const missing = async (o, name) => {
    const png = (await o.page.screenshot()).toString('base64');
    const n = await o.page.evaluate(async (data) => { const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); const p = g.getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < p.length; i += 4) if (p[i] > 245 && p[i + 1] < 10 && p[i + 2] > 245) k += 1; return k; }, png);
    check(n < 40, `nothing missing: ${name}`, n);
  };
  for (const [name, view] of [['a phone', PHONE], ['a computer', DESK]]) {
    const o = await phone({ view }); await o.go('/explore'); await o.map(); await sleep(1500); await o.page.locator('[data-testid="home-play"]:visible').first().click(); await o.game(); await o.page.addStyleTag({ content: '.pw-stage,.pw-view{background:#f0f!important}' }); await sleep(2500);
    await missing(o, `${name}, playing`); await o.page.evaluate(() => document.querySelector('.pw-mini').click()); await sleep(1200); await missing(o, `${name}, a panel open`);
  }
});

await section('Other languages', async () => {
  for (const [code, near, play] of [['zh', '附近', '开始玩'], ['ms', 'Berdekatan anda', 'Main'], ['id', 'Di sekitar Anda', 'Main']]) {
    const o = await phone({ storage: { ...PLAYED, sellio_app_language: code } }); await o.go('/explore'); await o.map(); await sleep(2200); await o.shot(`phone-${code}`);
    check(await o.text('.hf-near h2') === near && await o.text('[data-testid="home-play"]') === play, `${code}: in its words`, [await o.text('.hf-near h2'), await o.text('[data-testid="home-play"]')]);
    const out = await o.page.evaluate(() => [...document.querySelectorAll('.hf-row>*')].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.innerText)); check(out.length === 0, 'and every word fits', out);
  }
});

const errors = all.flatMap((d) => d.errors);
check(errors.length === 0, 'no errors on any page', errors.slice(0, 6));
console.log(`${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
