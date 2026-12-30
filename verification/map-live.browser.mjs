// Sellio's website as it is live, opened by one of its admins: the real pages and files of sellio.sg and the real
// map tiles, in a real Chrome. Only the database is a stand-in (verification/world-home/), which doesn't know shop
// places unless PLACES=1, so nothing real is read or changed and nobody is signed in.
//   - an admin: the map of the streets round them, Explore from its search bar, the game;
//   - a home seller and a visitor: Explore as before, with nothing of the map.
// This workspace can't reach sellio.sg, so it runs on GitHub: Actions → Map check → Run workflow. Its pictures go
// into the log between BEGIN and END lines.
// Run: node verification/map-live.browser.mjs <folder with playwright> [folder for pictures]
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { PHONE, setUp, WHO_KEPT } from './world-home/site.mjs';

const SITE = 'https://sellio.sg', shots = process.argv[3] || null;
if (shots) await mkdir(shots, { recursive: true });
const { browser, device } = await setUp(process.cwd(), process.argv[2] || '/tmp/sellio-verification');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
const check = (ok, name, detail) => { if (ok) passed += 1; else failed += 1; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === undefined ? '' : `  -> ${JSON.stringify(detail).slice(0, 500)}`}`); };
async function open(options, name) {
  const d = await device({ view: { ...PHONE, deviceScaleFactor: 1.5 }, live: true, onMap: process.env.PLACES === '1', at: [103.7791, 1.43552], ...options }), { page } = d;
  d.until = (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 100 }).then(() => true, () => false);
  d.shot = async (what) => { const jpeg = await page.screenshot({ type: 'jpeg', quality: 62, ...(shots ? { path: path.join(shots, `${what}.jpg`) } : {}) }); if (process.env.CI) { console.log(`BEGIN PICTURE ${what}`); for (const line of jpeg.toString('base64').match(/.{1,3000}/g)) console.log(line); console.log('END PICTURE'); } };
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
for (const [name, options] of [['A home seller', { who: 'seller' }], ['A visitor', { who: null }]]) {
  const d = await open({ leave: 'prompt', ...options }, name);
  check(await d.until(() => document.querySelectorAll('[data-testid="item-card"]').length > 0), 'Explore'); await sleep(2500);
  check(!d.files.some((f) => /MapHome|maplibre|WorldGame/.test(f)) && await d.page.evaluate(() => !document.querySelector('.hm') && window.__gl === 0), 'with nothing of the map or the game downloaded', d.files.filter((f) => /Map|World/.test(f)));
  check(d.errors.length === 0, 'and without an error', d.errors.slice(0, 4)); await d.close();
}
await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
