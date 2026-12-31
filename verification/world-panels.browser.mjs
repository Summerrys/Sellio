// The game's panels and the shops round the hero (Alvin, 1 Jan 2027: "When walk near a store, the store becomes
// invisible. Follow by styling my store I can't see the save option and the drawer doesn't seems to be showing
// everything"), in the built website itself (npm run build first), in a real Chrome, with the stand-in database of
// verification/world-home/. What it checks:
//   - every panel of the game, on a tall phone and on a short one, stands on Sellio's own bar: all of it can be
//     reached, and its buttons are in sight;
//   - styling a stall: one you own is saved with a tap, one you don't is tried on and then unlocked, and the foot of the
//     panel always says which; the picture shows the whole stall, without the hero in front of it;
//   - the stall the hero stands at stays in the picture whichever way they look, and so do the hero;
//   - who made the streets: their names on the map at first, then an "i" that brings them back.
// Run: node verification/world-panels.browser.mjs /tmp/sellio-verification [folder for pictures] [part, e.g. panels]
// LIVE=1: on sellio.sg itself, with only the database a stand-in (Actions → Map check does), and a few pictures in the log.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { PHONE, setUp, WHO_KEPT } from './world-home/site.mjs';

const LIVE = process.env.LIVE === '1', shots = process.argv[3] || null;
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
  console.log(name);
  try { await run(); } catch (e) { check(false, `${name}: ran to its end`, e.message.split('\n')[0]); }
  while (all.length) await end(all[0]);
};
// (one done with is closed at once: every game left open is drawn on, which a small test machine has no room for)
async function end(d) { all.splice(all.indexOf(d), 1); check(d.errors.length === 0, 'nothing went wrong on the page', d.errors.slice(0, 3)); await d.close(); }
async function show(page, name) { // (in the log, as map-live.browser.mjs does)
  if (!LIVE) return;
  const data = (await page.screenshot({ type: 'jpeg', quality: 70 })).toString('base64');
  console.log(`BEGIN PICTURE ${name}`); for (let i = 0; i < data.length; i += 2000) console.log(data.slice(i, i + 2000)); console.log('END PICTURE');
}
const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
// In the game, at a spot of the island (metres; the hero looks along `heading`).
async function playing(at, { view = PHONE, ...options } = {}) {
  const d = await device({ live: LIVE, view, world: { hero: 'kai' }, storage: { ...WHO_KEPT, 'sellio-world-coached': '1', 'sellio-world-time': 'dusk', 'sellio-world-last': JSON.stringify({ day: today, x: at[0], y: at[1], heading: at[2] }) }, ...options });
  const { page } = d; all.push(d);
  await page.goto('https://sellio.sg/World');
  await page.waitForFunction(() => !!document.querySelector('.pw-hud, .pw-sheet.hero.open') && !document.querySelector('.pw-loading'), null, { timeout: 90000 });
  await sleep(2500);
  d.tap = async (selector, n = 0) => { await page.locator(selector).nth(n).evaluate((el) => el.click()); await sleep(900); };
  d.shut = async () => { await d.tap('.pw-sheet.open [data-close]'); await page.waitForFunction(() => !document.querySelector('.pw-sheet.open'), null, { timeout: 20000 }); };
  // the big button, once the hero is where they should be and it says so
  d.main = async (says) => { await page.waitForFunction((words) => new RegExp(words).test(document.querySelector('.pw-main')?.innerText || ''), says, { timeout: 45000 }); await d.tap('.pw-main'); };
  d.go = async (x, y, heading) => { await page.evaluate((p) => window.__world.placePlayer(...p), [x, y, heading]); };
  d.text = (selector) => page.locator(selector).first().innerText().catch(() => '');
  d.shot = (name) => (shots ? page.screenshot({ path: path.join(shots, `${name}.png`) }) : null);
  d.show = (name) => show(page, name);
  // the open panel, measured once what it shows has come in
  d.panel = async (name) => {
    // (open, and done sliding up)
    await page.waitForFunction(() => {
      const top = document.querySelector('.pw-sheet.open')?.getBoundingClientRect().top, was = window.__panelTop; window.__panelTop = top; return top !== undefined && top === was;
    }, null, { timeout: 20000, polling: 700 }).catch(() => { /* said below */ });
    const m = await page.evaluate(() => {
      const el = document.querySelector('.pw-sheet.open'); if (!el) return null;
      const bar = document.querySelector('nav[data-tour="bottom-nav"]').getBoundingClientRect(), box = el.getBoundingClientRect(), list = el.querySelector('.pw-scroll');
      if (list) list.scrollTop = 1e6;
      const end = list?.lastElementChild?.getBoundingClientRect(), shown = list?.getBoundingClientRect();
      const buttons = [...el.querySelectorAll('button')].filter((b) => b.offsetParent && !b.closest('.pw-scroll')).map((b) => b.getBoundingClientRect());
      const top = (b) => { const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!hit && el.contains(hit); };
      return { top: Math.round(box.top), foot: Math.round(box.bottom - bar.top), end: end && shown ? Math.round(end.bottom - shown.bottom) : 0, inSight: buttons.every((b) => b.bottom <= bar.top && b.top >= box.top && top(b)), room: shown ? Math.round(shown.height) : null };
    });
    check(m && Math.abs(m.foot) <= 1 && m.top > 40, `${name}: stands on Sellio's bar`, m);
    check(m && m.inSight, `${name}: its buttons are in sight`, m);
    check(m && m.end <= 1 && (m.room === null || m.room >= 60), `${name}: all of it can be reached`, m);
    await d.shot(name.replace(/\W+/g, '-'));
  };
  return d;
}

const SHORT = { ...PHONE, viewport: { width: 360, height: 640 } };
for (const [size, view] of [['a tall phone', PHONE], ['a short phone', SHORT]]) {
  await section(`Panels, ${size}`, async () => {
    const mine = await playing([80.5, -55.2, -2.2], { view });
    await mine.main('My stall'); await mine.panel(`my stall, ${size}`);
    await mine.tap('.pw-sheet.open .pw-actions .pw-ghost'); await sleep(900); await mine.panel(`style, ${size}`);
    await mine.tap('.pw-sheet.open .pw-item', 1); await mine.panel(`style trying, ${size}`); await mine.shut();
    await mine.tap('.pw-coins'); await mine.panel(`today, ${size}`); await mine.shut();
    await mine.tap('.pw-acts .pw-round', 1); await mine.panel(`help, ${size}`); await mine.shut();
    await mine.tap('.pw-mini'); await mine.panel(`hop, ${size}`); await end(mine);
    const cafe = await playing([-58.9, -73.8, Math.PI], { view }); await cafe.main('^Visit'); await cafe.panel(`cafe, ${size}`); await cafe.shut();
    await cafe.page.evaluate(() => window.__world.walkToLease('fnb', 3)); await cafe.page.waitForFunction(() => /lease/i.test(document.querySelector('.pw-sheet.open')?.innerText || ''), null, { timeout: 60000 }); await cafe.panel(`lease, ${size}`); await cafe.shut();
    await cafe.go(86.8, -78, Math.PI / 2); await cafe.main('Free'); await cafe.panel(`free lot, ${size}`); await end(cafe);
    const fresh = await playing([84, -40, 0], { view, world: { hero: null } }); await fresh.panel(`heroes, ${size}`);
  });
}

await section('Styling a stall', async () => {
  const o = await playing([80.5, -55.2, -2.2]);
  await o.tap('.pw-main'); await o.tap('.pw-sheet.open .pw-actions .pw-ghost'); await sleep(1500);
  check(/Saved/.test(await o.text('[data-testid="stall-saved"]')), 'it opens on "Saved"', await o.text('.pw-sheet.open .pw-buybar'));
  const seen = await o.page.evaluate(() => { const w = window.__world, s = w.layout.solids.find((q) => q.slot === 0), top = document.querySelector('.pw-sheet.open').getBoundingClientRect().top, y = [0, 3.6].map((up) => w.screenPoint(s.x, s.y, up).y); return { top, y }; });
  check(seen.y[1] > 0 && seen.y[0] < seen.top + 12, 'the whole stall is above the panel', seen); await o.show('panel-style');
  await o.tap('.pw-sheet.open .pw-item', 1);
  check(/Chalkboard/.test(await o.text('[data-testid="stall-trying"]')) && /Unlock for 10/.test(await o.text('[data-testid="stall-trying"] button')), 'one you don\'t own is tried on, with its price on the button', await o.text('.pw-sheet.open .pw-buybar'));
  await o.tap('[data-testid="stall-trying"] button'); await sleep(600);
  check(/Saved/.test(await o.text('[data-testid="stall-saved"]')) && o.state.calls.includes('world_buy_cosmetic'), 'unlocked, it is saved');
  await o.tap('.pw-sheet.open .pw-item', 0); await sleep(600);
  check(o.state.calls.includes('world_equip_cosmetic') && /Saved\. Timber Board is on your stall/.test(await o.text('.pw-toasts')), 'one you own is saved with a tap, and it says so', await o.text('.pw-toasts'));
  await o.tap('[data-testid="stall-saved"] button'); check(await o.page.locator('.pw-sheet.open').count() === 0, '"Done" closes it');
});

await section('Beside a stall', async () => {
  const o = await playing([80.5, -55.2, -2.2]);
  const look = async (x, y) => {
    const gone = [];
    await o.page.evaluate(([a, b]) => window.__world.placePlayer(a, b, 0), [x, y]);
    for (let i = 0; i < 8; i++) { await o.page.evaluate(() => window.__world.lookBy(Math.PI / 4, 0)); await sleep(1300); if ((await o.page.evaluate(() => window.__world.gone())).includes(0)) gone.push(i); }
    return gone;
  };
  for (const [name, x, y] of [['at its corner', 80.5, -55.2], ['in front of it', 80.9, -57], ['behind it', 76.2, -57]]) { const gone = await look(x, y); check(gone.length === 0, `${name}, the stall stays whichever way they look`, gone); await o.shot(`beside-${name.split(' ')[0]}`); await o.show(`beside-${name.split(' ')[0]}`); }
});

await section('Who made the streets', async () => {
  const d = await device({ live: LIVE, view: PHONE, storage: { ...WHO_KEPT }, world: { hero: 'kai' }, at: [103.7791, 1.43552] }), { page } = d; all.push(d);
  await page.goto('https://sellio.sg/explore'); await page.waitForFunction(() => !!document.querySelector('.hm.map-up'), null, { timeout: 60000 });
  const says = () => page.locator('.hm-credit').first().innerText(), names = /OpenMapTiles.*OpenStreetMap/s;
  check(names.test(await says()), 'their names are on the map as it opens', await says());
  await sleep(6500); check(!names.test(await says()) && await page.locator('.hm-credit button[aria-label="About this map"]').count() === 1, 'after a few seconds there is only the "i"', await says()); await show(page, 'map-credit');
  await page.tap('.hm-credit button'); await sleep(300); check(names.test(await says()) && await page.locator('.hm-credit a[href="https://www.openstreetmap.org/copyright"]').count() === 1, 'which brings them back, with the way to the licence');
  await page.mouse.move(200, 260); await page.touchscreen.tap(150, 260); await sleep(400); check(!names.test(await says()), 'a touch on the map puts them away');
  await page.evaluate(() => document.querySelector('nav[data-tour="bottom-nav"] a[href="/explore/me"]').click()); await page.waitForFunction(() => location.pathname === '/explore/me'); await sleep(500); await page.goBack(); await sleep(1200);
  check(!names.test(await says()), 'back from another page, they stay put away', await says());
});

console.log(`\n${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
