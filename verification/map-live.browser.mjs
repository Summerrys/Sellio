// Sellio's website as it is live, opened by one of its admins: the real pages and files of sellio.sg and the real
// map tiles and address search, in a real Chrome. Only the database is a stand-in (verification/world-home/), so nothing
// real is read or changed and nobody is signed in.
//   - an admin: the map of the streets round them, Explore from its search bar, the game;
//   - a business puts itself on the map: by its own address, another one typed, and "I'm here now"; a home seller, who
//     has no address in the profile, where the phone is;
//   - a shop being set up: a home seller's place on the map, and a business's address with its pin (not saved until launch);
//   - a home seller and a visitor: Explore as before, with nothing of the map.
// This workspace can't reach sellio.sg, so it runs on GitHub: Actions → Map check → Run workflow. Its pictures go
// into the log between BEGIN and END lines.
// Run: node verification/map-live.browser.mjs <folder with playwright> [folder for pictures]
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { PHONE, setUp, WHO_KEPT } from './world-home/site.mjs';
import { sectorOf } from '../src/home/sectors.js';

const SITE = 'https://sellio.sg', shots = process.argv[3] || null;
if (shots) await mkdir(shots, { recursive: true });
const { browser, device } = await setUp(process.cwd(), process.argv[2] || '/tmp/sellio-verification');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
const check = (ok, name, detail) => { if (ok) passed += 1; else failed += 1; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === undefined ? '' : `  -> ${JSON.stringify(detail).slice(0, 500)}`}`); };
async function open(options, name) {
  const d = await device({ view: { ...PHONE, deviceScaleFactor: 1.5 }, live: true, at: [103.7791, 1.43552], ...options }), { page } = d;
  d.until = (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 100 }).then(() => true, () => false);
  d.shot = async (what) => { const jpeg = await page.screenshot({ type: 'jpeg', quality: 62, ...(shots ? { path: path.join(shots, `${what}.jpg`) } : {}) }); if (process.env.CI) { console.log(`BEGIN PICTURE ${what}`); for (const line of jpeg.toString('base64').match(/.{1,3000}/g)) console.log(line); console.log('END PICTURE'); } };
  // (who answers the address search, and how: Sellio's own site, or Photon itself when that is turned away)
  page.on('response', async (r) => { const { hostname, pathname } = new URL(r.url()); if (pathname === '/api/address' || hostname === 'photon.komoot.io') console.log(`  asked ${hostname}: ${r.status()}${r.ok() ? '' : ` ${(await r.text().catch(() => '')).slice(0, 160)}`}`); });
  page.on('requestfailed', (r) => { if (/api\/address|photon/.test(r.url())) console.log(`  asked ${new URL(r.url()).hostname}: ${r.failure()?.errorText}`); });
  const t = Date.now(); await page.goto(`${SITE}/explore`, { waitUntil: 'commit' }); d.took = () => Date.now() - t; console.log(name);
  return d;
}
const version = await (await browser.newContext()).request.get(`${SITE}/app-updates/manifest.json`).then((r) => r.json()).catch(() => null);
console.log(`sellio.sg serves ${version?.version}`);

const a = await open({ storage: { ...WHO_KEPT, 'sellio-world-coached': '1' }, world: { hero: 'kai' } }, 'An admin');
const up = await a.until(() => !!document.querySelector('.hm.map-up')), ms = a.took();
check(up, `the map is up (${ms} ms on GitHub's machine)`, await a.page.evaluate(() => [document.querySelector('.hm')?.className, document.body.innerText.slice(0, 200)]));
await sleep(7000); await a.shot('live-home');
check(await a.page.evaluate(() => document.querySelector('[data-testid="explore-location"]')?.innerText.trim()) === 'Marsiling', 'over where they are', await a.page.evaluate(() => document.querySelector('[data-testid="explore-location"]')?.innerText));
await a.page.tap('[data-testid="home-search"]'); check(await a.until(() => document.querySelectorAll('[data-testid="item-card"]').length > 5, null, 15000), 'the search bar opens Explore'); await sleep(600);
await a.page.evaluate(() => document.activeElement.blur()); await sleep(300); await a.page.tap('[data-testid="explore-to-map"]'); check(await a.until(() => !!document.querySelector('.hm.at-half'), null, 8000), 'and "Map" comes back'); await sleep(1500);
await a.page.tap('[data-testid="home-play"]'); check(await a.until(() => !!document.querySelector('.pw-hud') && !document.querySelector('.pw-loading'), null, 120000), 'Play opens the game'); await sleep(2500); await a.shot('live-game');
check(a.errors.length === 0, 'without an error', a.errors.slice(0, 4)); await a.close();
// "Where is your shop?" on the real streets, with the real address search: Block 102, Woodlands Street 13
const BLOCK = [103.78117, 1.436105], ADMIN = { storage: { ...WHO_KEPT, 'sellio-world-coached': '1' }, world: { hero: 'kai' }, spot: {} };
const apart = (a, b) => Math.hypot((a[0] - b[0]) * 111290, (a[1] - b[1]) * 110574); // metres
const closeUp = (d) => d.until(() => window.__pick?.map.getZoom() > 17.5, null, 25000);
const pick = (d) => ({
  ready: () => d.until(() => window.__pick && !window.__pick.map.isMoving() && window.__pick.map.areTilesLoaded() && !document.querySelector('.pp.moving'), null, 30000).then(() => sleep(1200)),
  said: () => d.page.evaluate(() => ({ line: document.querySelector('[data-testid="place-line"]')?.innerText, words: document.querySelector('[data-testid="place-words"]')?.innerText || null, area: document.querySelector('[data-testid="place-area"]')?.innerText || null, save: !document.querySelector('[data-testid="place-save"]')?.disabled, zoom: +window.__pick.map.getZoom().toFixed(2), at: window.__pick.map.getCenter().toArray().map((v) => +v.toFixed(5)) })),
});
{
  const d = await open({ who: 'merchant', at: BLOCK, leave: 'prompt', ...ADMIN }, "A business that isn't on the map"), p = pick(d);
  check(await d.until(() => !!document.querySelector('.hm.map-up [data-testid="home-spot-add"]')), 'is asked for its place'); await sleep(3000); await d.page.tap('[data-testid="home-spot-add"]'); await closeUp(d); await p.ready(); const first = await p.said(); await d.shot('live-place-address'); console.log(`  ${JSON.stringify(first)}`);
  check(first.save && first.zoom === 17.6 && apart(first.at, BLOCK) < 40 && /Woodlands Street 13/.test(first.words || ''), 'the map goes to the block in its address by itself', first);
  await d.page.tap('[data-testid="place-words-field"]'); await d.page.keyboard.type('causeway point'); const listed = await d.until(() => document.querySelectorAll('[data-testid="place-found"] [role="option"]').length > 0, null, 15000), names = await d.page.locator('[data-testid="place-found"] li').allInnerTexts(); await sleep(500); await d.shot('live-place-typed'); check(listed && /^Causeway Point/.test(names[0] || ''), 'another address, typed, is found', names);
  if (listed) { await d.page.locator('[data-testid="place-found"] li').first().tap(); await sleep(1800); await p.ready(); const mall = await p.said(); check(mall.save && apart(mall.at, [103.7862, 1.4361]) < 200, 'and the map goes there', mall); }
  if (process.env.SECTORS === '1') { // (once, when src/home/sectors.js changes: what stands at each of its places)
    console.log('BEGIN SECTORS');
    for (let n = 1; n < 83; n += 1) {
      const code = String(n).padStart(2, '0'), at = sectorOf(`Singapore ${code}0001`); if (!at) { console.log(`${code} none`); continue; }
      await d.page.evaluate((c) => window.__pick.map.jumpTo({ center: c, zoom: 13 }), at); await d.until(() => window.__pick.map.areTilesLoaded(), null, 15000); await sleep(250);
      console.log(`${code} ${await d.page.evaluate((c) => { const m = window.__pick.map, seen = new Map(); for (const layer of ['place', 'poi']) for (const f of m.querySourceFeatures('streets', { sourceLayer: layer })) { const g = f.geometry, q = g.type === 'MultiPoint' ? g.coordinates[0] : g.coordinates, name = f.properties['name:en'] || f.properties.name; if (!name || (layer === 'poi' && f.properties.class !== 'railway') || !/^(quarter|suburb|neighbourhood|railway|town|village)$/.test(f.properties.class)) continue; seen.set(name, { away: Math.round(Math.hypot((q[0] - c[0]) * 111290, (q[1] - c[1]) * 110574)), kind: f.properties.class }); } return [...seen].sort((x, y) => x[1].away - y[1].away).slice(0, 5).map(([name, v]) => `${name} ${v.kind[0]} ${v.away}m`).join(', '); }, at)}`);
    }
    console.log('END SECTORS');
  }
  await d.context.grantPermissions(['geolocation']); await d.page.tap('[data-testid="place-here"]'); await sleep(1800); await p.ready(); const here = await p.said(); await d.shot('live-place-door'); console.log(`  ${JSON.stringify(here)}`);
  check(here.save && here.zoom === 17.6 && /Woodlands Street 13/.test(here.words || '') && apart(here.at, BLOCK) < 3, '"I’m here now" finds the block and its street', here);
  await d.page.tap('[data-testid="place-save"]'); check(await d.until(() => /Sunny Side Bakes/.test(document.querySelector('[data-testid="home-shop"]')?.innerText || ''), null, 20000), 'saved, its pin and card show on Home'); await sleep(4000); await d.shot('live-place-saved'); check(d.errors.length === 0, 'without an error', d.errors.slice(0, 4)); await d.close();
  const h = await open({ at: BLOCK, ...ADMIN }, "A home seller who isn't on the map"), q = pick(h); await h.until(() => !!document.querySelector('.hm.map-up [data-testid="home-spot-add"]')); await sleep(2500); await h.page.tap('[data-testid="home-spot-add"]'); await closeUp(h); await q.ready(); const spot = await q.said(); await h.shot('live-place-home'); console.log(`  ${JSON.stringify(spot)}`);
  check(spot.save && spot.zoom === 17.6 && apart(spot.at, BLOCK) < 3 && /^Everyone on Sellio sees this exact spot/.test(spot.line) && /^(Marsiling|Woodlands)$/.test(spot.area), 'starts where the phone is, and is told that everyone sees the exact spot', spot); await h.page.tap('[data-testid="place-save"]'); await h.until(() => !!document.querySelector('[data-testid="home-shop"]'), null, 20000); const kept = h.state.asked.save_shop_place; await sleep(2500); await h.shot('live-place-home-saved');
  check(kept && apart([kept.p_lng, kept.p_lat], BLOCK) < 1 && !!kept.p_area, 'and that spot is saved', kept); check(h.errors.length === 0, 'without an error', h.errors.slice(0, 4)); await h.close();
}
{
  const HOME_AT = [103.78117, 1.43611], MALL_IS = '1 Woodlands Square, Causeway Point, Singapore 738099', apart = (p, q) => Math.hypot((p[0] - q[0]) * 111290, (p[1] - q[1]) * 110574);
  const s = await open({ who: 'seller', at: HOME_AT, spot: {}, answers: { my_shop_selling: () => null, finish_shop_setup: () => true } }, 'A home seller setting up their shop');
  await s.page.goto(`${SITE}/ShopSetup`); await s.until(() => !!document.querySelector('[data-testid="setup-next"]')); await sleep(900);
  for (let i = 0; i < 2; i += 1) { await s.page.tap('[data-testid="setup-next"]'); await sleep(900); }
  const asks = await s.until(() => !!document.querySelector('[data-testid="setup-place-set"]'), null, 20000); check(asks, 'third, they are asked for their place'); await s.shot('live-setup-ask');
  if (asks) {
    await s.page.tap('[data-testid="setup-place-set"]'); await s.until(() => !!document.querySelector('[data-testid="place-save"]:not([disabled])')); await sleep(2500); await s.page.tap('[data-testid="place-save"]');
    check(await s.until(() => !!document.querySelector('[data-testid="place-glimpse"]')), 'and shown it on a small map'); await sleep(5000); await s.shot('live-setup-set'); const kept = s.state.asked.save_shop_place, words = await s.page.evaluate(() => document.querySelector('[data-testid="setup-place"]')?.innerText);
    check(kept && apart([kept.p_lng, kept.p_lat], HOME_AT) < 3 && /Your place is set: (Marsiling|Woodlands)/.test(words), 'where the phone is, by its neighbourhood’s name', { kept, words });
  }
  check(s.errors.length === 0, 'without an error', s.errors.slice(0, 4)); await s.close();
  const form = { businessName: 'Golden Spoon Kitchen', businessType: 'f&b', country: 'Singapore', logoUrl: '', theme: '', currency: 'SGD', taxRate: 9, taxInclusive: false, businessHours: {}, tableCount: 0, branchName: 'Woodlands' };
  const n = await open({ who: 'business', spot: {}, storage: { apptelier_onboarding_state: JSON.stringify({ formData: form, currentStep: 2 }), pending_tenant_id: '5d0f6c1e-0000-4000-8000-000000000001' }, answers: { my_account_status: () => ({ email: 'someone@example.com', store: null, business_invite: { tier: 'pro' } }) } }, 'A business setting up');
  await n.page.goto(`${SITE}/Onboarding`); await n.until(() => !!document.querySelector('textarea[name="address"]')); await sleep(900); await n.page.fill('textarea[name="address"]', MALL_IS);
  check(await n.until(() => document.querySelector('[data-testid="branch-place"]')?.dataset.state === 'found' && !!document.querySelector('[data-testid="place-glimpse"]'), null, 30000), 'its address, looked up for real, is on the map'); await sleep(5000);
  const at = await n.page.evaluate(() => JSON.parse(localStorage.getItem('apptelier_onboarding_state')).formData.place); check(at && apart(at.at, [103.786, 1.4361]) < 250, 'at Causeway Point', at); check(!n.state.asked.save_shop_place, 'and nothing is saved before the shop is there');
  await n.page.evaluate(() => { document.activeElement?.blur(); document.querySelector('[data-testid="branch-place"]')?.scrollIntoView({ block: 'center' }); }); await sleep(400); await n.shot('live-setup-business'); check(n.errors.length === 0, 'without an error', n.errors.slice(0, 4)); await n.close();
}
for (const [name, options] of [['A home seller', { who: 'seller' }], ['A visitor', { who: null }]]) {
  const d = await open({ leave: 'prompt', ...options }, name);
  check(await d.until(() => document.querySelectorAll('[data-testid="item-card"]').length > 0), 'Explore'); await sleep(2500);
  check(!d.files.some((f) => /MapHome|maplibre|WorldGame/.test(f)) && await d.page.evaluate(() => !document.querySelector('.hm') && window.__gl === 0), 'with nothing of the map or the game downloaded', d.files.filter((f) => /Map|World/.test(f)));
  check(d.errors.length === 0, 'and without an error', d.errors.slice(0, 4)); await d.close();
}
await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
