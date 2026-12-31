// The shops' own pictures on their pins on Home's map (Alvin, 31 Dec 2026: "the icon that's used on the shops should be
// their shop images instead of just icons"; src/home/pins.js, shopPhotos.js), in the built website (npm run build first)
// in a real Chrome, with a stand-in database, streets and pictures (verification/world-home/):
//   - a pin has its icon at once, its shop's picture as soon as that is here, and stands still while it changes;
//   - a shop without a picture, or whose picture can't be had, keeps the icon; one that failed is asked for again;
//   - a picture is fetched once, and only for shops that are in view;
//   - the chosen pin, the seller's card and "Where is your shop?" have the picture too;
//   - from far out, the person's face stands over the shops round them, not on them;
//   - someone travelling far from every shop (Alvin's own screenshots, 31 Dec 2026: from 2,713 km away their face was
//     under the header and the pin under the search bar): the map opens on the shops, and what it was fitted to stays in
//     view when the sheet moves.
//   - a name shows only where nothing covers it, and the labels of the rows fit, on the narrowest phone too.
// Run: node verification/map-pins.browser.mjs /tmp/sellio-verification [folder for pictures]
//
// SHOPS looks instead of checking, for GitHub's machine, as this workspace can't reach the real streets: Actions → Map
// check → pins. This build with the real streets, and the shops, items and pictures any visitor of sellio.sg can read;
// it changes nothing.
//   SHOPS=now                             as things are;
//   SHOPS='slug:lng,lat[:area] | …'       and as if these shops stood there (an exact spot, or by area only with its name);
//   AT=lng,lat                            where the person is.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { PHONE, setUp, SUPABASE, WHO_KEPT } from './world-home/site.mjs';

const SITE = 'https://sellio.sg', HERE = [103.7791, 1.43552], shots = process.argv[3] || null;
if (shots) await mkdir(shots, { recursive: true });
const real = globalThis.fetch, { browser, device } = await setUp(process.cwd(), process.argv[2] || '/tmp/sellio-verification');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
const check = (ok, name, detail) => { if (ok) passed += 1; else failed += 1; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === undefined ? '' : `  -> ${JSON.stringify(detail).slice(0, 500)}`}`); };
// The shops' names on the map, and those under something the page has over it.
const names = (d) => d.page.evaluate(() => { const m = window.__sellioHome.current.map.map, all = {}, over = ['.hm-ctl', '.hm-credit', '.hm-grab', '.hm-play', '[data-testid="explore-search-ring"]'].map((x) => [x, document.querySelector(x).getBoundingClientRect()]); for (const f of m.queryRenderedFeatures({ layers: ['shop-names'] })) all[f.properties.name] = f.properties; const under = over.flatMap(([x, b]) => m.queryRenderedFeatures([[b.left, b.top], [b.right, b.bottom]], { layers: ['shop-names'] }).map((f) => `${f.properties.name} ${x} ${JSON.stringify([b.left, b.top, b.right, b.bottom].map(Math.round))} ${JSON.stringify(m.project(f.geometry.coordinates))} ${f.properties.side}`)); return { all: Object.keys(all), under, wide: Object.values(all).map((p) => p.wide) }; });
async function open(options) {
  const d = await device({ view: PHONE, storage: { ...WHO_KEPT, 'sellio-world-coached': '1' }, world: { hero: 'kai' }, at: HERE, ...options }), { page } = d;
  d.until = (fn, arg, timeout = 45000) => page.waitForFunction(fn, arg, { timeout, polling: 60 }).then(() => true, () => false);
  d.still = () => d.until(() => { const m = window.__sellioHome?.current.map?.map; return !!m && !m.isMoving() && m.areTilesLoaded(); }).then(() => sleep(700));
  d.shot = async (name, more = {}) => {
    const jpeg = await page.screenshot({ type: 'jpeg', quality: 78, ...more, ...(shots && { path: path.join(shots, `${name}.jpg`) }) });
    if (process.env.CI) { console.log(`BEGIN PICTURE ${name}`); for (const line of jpeg.toString('base64').match(/.{1,3000}/g)) console.log(line); console.log('END PICTURE'); }
  };
  await page.goto(`${SITE}/explore`); d.up = await d.until(() => !!document.querySelector('.hm.map-up'));
  return d;
}
const picks = [{ id: 'x1', name: 'Something nice', price: 12, image_url: null }];
const shop = (n, more) => ({ id: `s${n}`, slug: `shop-${n}`, name: `Shop ${n}`, logo_url: null, type: 'individual', industry: null, country: 'Singapore', currency: 'SGD', exact: true, area: 'Marsiling', kinds: ['goods'], open_now: null, opens: null, closes: null, in_world: false, picks, ...more });

if (process.env.SHOPS) {
  const worker = await readFile('public/_worker.js', 'utf8'), KEY = /SUPABASE_ANON_KEY = '([^']+)'/.exec(worker)[1];
  const ask = (name, args = {}) => real(`${SUPABASE}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) }).then((r) => r.json());
  const [all, now, items] = [await ask('explore_shops'), await ask('explore_places'), await ask('explore_search', { p_sort: 'best', p_limit: 60 })];
  const asked = process.env.SHOPS.trim() === 'now' ? [] : process.env.SHOPS.split('|').map((words) => {
    const [slug, at, area] = words.split(':').map((x) => x.trim()), s = all.find((x) => x.shop_slug === slug), [lng, lat] = (at || '').split(',').map(Number), own = items.filter((x) => x.shop_slug === slug);
    if (!s) throw new Error(`no shop ${slug}`);
    return shop(slug, { id: s.shop_id, slug, name: s.shop_name, logo_url: s.shop_logo_url, type: s.shop_type, industry: s.shop_type === 'merchant' ? 'f&b' : null, country: lat > 1.475 ? 'Malaysia' : 'Singapore', currency: own[0]?.currency || 'SGD', lng, lat, exact: !area, area: area || null,
      picks: own.slice(0, 3).map((x) => ({ id: x.product_id, name: x.product_name, price: x.price, image_url: x.image_url })) });
  });
  const places = [...now.filter((p) => !asked.some((q) => q.id === p.id)), ...asked]; console.log(`  On the map now: ${now.map((p) => p.slug).join(', ')}${asked.length ? `. As if there: ${asked.map((p) => p.slug).join(', ')}` : ''}`);
  const answers = Object.fromEntries(['explore_feed', 'explore_search', 'explore_near', 'explore_kinds', 'explore_merchants', 'explore_shops', 'explore_similar'].map((name) => [name, (args) => ask(name, args)]));
  const d = await open({ places, answers, real: true, added: true, view: { ...PHONE, viewport: { width: 360, height: 780 }, deviceScaleFactor: 3 }, at: process.env.AT ? process.env.AT.split(',').map(Number) : HERE });
  check(d.up, 'the map is up'); await d.page.addStyleTag({ content: '[data-install-banner]{display:none!important}' });
  await d.still(); await sleep(5000); await d.shot('pins-half');
  const sheet = async (at) => { await d.page.evaluate((x) => window.__sellioHome.current.setAt(x), at); await sleep(1500); await d.still(); await sleep(2500); };
  await sheet('mini'); await d.shot('pins-mini'); await sheet('full'); await d.shot('pins-full'); await sheet('half');
  for (const p of places.filter((x) => x.country === 'Singapore').slice(0, 5)) { await d.page.evaluate((id) => window.__sellioHome.current.showShop(id), p.id); await sleep(1500); await d.still(); await sleep(3000); await d.shot(`pins-${p.slug}`); }
  check(d.errors.length === 0, 'without an error', d.errors.slice(0, 4)); await d.close(); await browser.close(); process.exit(failed ? 1 : 0);
}

const PHOTO = (name) => `${SUPABASE}/storage/v1/object/public/product-images/${name}.svg`;
const COLOUR = { green: '#00c853', blue: '#1565ff', red: '#e53935', teal: '#00838f' }, drawn = (name) => ({ body: `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="260"><rect width="400" height="260" fill="${COLOUR[name]}"/></svg>`, contentType: 'image/svg+xml' });
const at = (x, y) => ({ lng: HERE[0] + x, lat: HERE[1] + y }), named = (rgb) => { const near = (hex) => [1, 3, 5].every((i, n) => Math.abs(parseInt(hex.slice(i, i + 2), 16) - rgb[n]) < 26); return Object.keys(COLOUR).find((k) => near(COLOUR[k])) || (rgb[2] > rgb[1] + 60 && rgb[0] > rgb[1] + 30 ? 'icon' : rgb.join()); };
{
  let free, broken = true; const later = new Promise((r) => { free = r; });
  const places = [shop(0, { ...at(0.0016, 0.0009), logo_url: PHOTO('green') }), shop(1, { ...at(-0.0015, 0.0011), logo_url: PHOTO('blue') }), shop(2, { ...at(0.0015, -0.0012), logo_url: PHOTO('red') }), shop(3, { ...at(-0.0014, -0.0013) }), shop(4, { ...at(0.09, -0.06), logo_url: PHOTO('teal') })];
  const photos = async (url) => { const name = url.split('/').pop().split('.')[0]; if (name === 'blue') await later; return name === 'red' && broken ? null : drawn(name); };
  const d = await open({ places, photos }); console.log('The pins'); check(d.up, 'the map is up'); await d.still(); await sleep(1500);
  // the colour on the screen as it is, a little over the middle of a shop's pin (up: px). (A picture of the screen: reading it
  // from the map would make the map draw again, and a map at rest doesn't.)
  const seen = async (n, up = 11) => {
    const { x, y } = await d.page.evaluate(({ lng, lat }) => window.__sellioHome.current.map.map.project([lng, lat]), places[n]), png = await d.page.screenshot({ clip: { x: Math.round(x) - 1, y: Math.round(y - up) - 1, width: 3, height: 3 } });
    return named(await d.page.evaluate(async (b64) => { const c = new OffscreenCanvas(3, 3).getContext('2d'); c.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()), 0, 0); return [...c.getImageData(1, 1, 1, 1).data].slice(0, 3); }, png.toString('base64')));
  };
  const times = (name) => d.state.photos.filter((f) => f === `${name}.svg`).length;
  check(await seen(0) === 'green', "a shop's own picture is on its pin", await seen(0));
  check(await seen(1) === 'icon', 'one that is still on its way: the icon', await seen(1)); check(await seen(2) === 'icon', 'one that can’t be had: the icon', await seen(2)); check(await seen(3) === 'icon', 'a shop without one: the icon', await seen(3));
  check(times('teal') === 0, "a shop's that isn't in view hasn't been fetched", d.state.photos); await d.shot('pins-first');
  // every frame while the picture comes in: the icon or the picture, never a gap
  await d.page.evaluate(({ lng, lat }) => { const map = window.__sellioHome.current.map.map, all = window.__frames = []; map.on('render', () => { const gl = map.painter.context.gl, k = map.getPixelRatio(), p = map.project([lng, lat]), out = new Uint8Array(4); gl.readPixels(Math.round(p.x * k), gl.drawingBufferHeight - Math.round((p.y - 11) * k), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out); all.push([...out].slice(0, 3)); }); }, places[1]);
  free(); await d.until(() => window.__frames.length > 2, null, 8000); await sleep(1200); const frames = [...new Set((await d.page.evaluate(() => window.__frames)).map(named))];
  check(await seen(1) === 'blue' && frames.every((f) => f === 'icon' || f === 'blue'), 'it changes to the picture once that is here, without a gap', frames);
  check(times('green') === 1 && times('blue') === 1, 'each is fetched once', d.state.photos);
  // the chosen one: bigger, on a point, the picture on it
  await d.page.evaluate((id) => window.__sellioHome.current.showShop(id), places[0].id); await sleep(1500); await d.still(); check(await seen(0, 44) === 'green' && await seen(0, 5) !== 'green', 'the chosen pin has it too', [await seen(0, 44), await seen(0, 5)]); await d.shot('pins-chosen');
  check(await d.page.locator('[data-testid="home-shop"]').innerText().then((w) => /Shop 0/.test(w)), 'and its card is open'); await d.page.tap('.hm-x'); await sleep(900);
  // one that failed is asked for again as the map moves, a minute later at the earliest
  broken = false; const asked = times('red'), nudge = (by) => d.page.evaluate((x) => { const m = window.__sellioHome.current.map.map, c = m.getCenter(); m.jumpTo({ center: [c.lng + x, c.lat] }); }, by);
  await nudge(0.0001); await sleep(900); check(times('red') === asked && await seen(2) === 'icon', 'one that failed isn’t asked for at every move', [asked, times('red')]);
  await d.page.evaluate(() => { const was = Date.now; Date.now = () => was() + 61000; }); await nudge(-0.0001); await d.until(() => true); await sleep(1500); check(times('red') === asked + 1 && await seen(2) === 'red', 'but it is a minute later, and then shows', [asked, times('red'), await seen(2)]);
  await d.page.evaluate(({ lng, lat }) => window.__sellioHome.current.map.map.jumpTo({ center: [lng, lat], zoom: 16.4 }), places[4]); await d.still(); await sleep(1500); check(times('teal') === 1 && await seen(4) === 'teal', "a far shop's comes when the map goes there", d.state.photos);
  // from far out, the four near them are one group, at their place: their face stands over it
  const face = () => d.page.evaluate((here) => { const m = window.__sellioHome.current.map.map, p = m.project(here), r = document.querySelector('.hm-you-face').getBoundingClientRect(), hit = m.queryRenderedFeatures([[p.x - 12, p.y - 12], [p.x + 12, p.y + 12]], { layers: ['groups'] })[0]; return { over: Math.round(p.y - r.bottom), beside: Math.round(Math.abs(p.x - (r.left + r.width / 2))), group: hit?.properties.point_count || 0 }; }, HERE);
  await d.page.evaluate((here) => window.__sellioHome.current.map.map.jumpTo({ center: here, zoom: 11, pitch: 0, bearing: 0 }), HERE); await d.still(); await sleep(900); const out = await face(); check(out.group === 4 && out.over >= 24 && out.beside < 2, 'from far out: their face over the group round them', out); await d.shot('pins-far');
  await d.page.evaluate((here) => window.__sellioHome.current.map.map.jumpTo({ center: here, zoom: 16, pitch: 57, bearing: 18 }), HERE); await d.still(); await sleep(900); const near = await face(); check(Math.abs(near.over + 19) < 3, 'and at their place again up close', near);
  check(d.errors.length === 0, 'without an error', d.errors.slice(0, 4)); await d.close();
}
{
  // the seller's own: the card that asks, "Where is your shop?", and the pin it makes
  const d = await open({ places: [], photos: async (url) => drawn(url.split('/').pop().split('.')[0]), logo: PHOTO('green'), spot: {} }); console.log("The seller's own pin");
  const inPicture = (selector) => d.page.evaluate(async (s) => { const img = document.querySelector(s); if (!img) return [0, 0, 0]; await img.decode().catch(() => {}); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return [...x.getImageData(c.width / 2, c.height * 0.25, 1, 1).data].slice(0, 3); }, selector).then(named);
  await d.until(() => !!document.querySelector('[data-testid="home-spot"] img')); await sleep(1500); check(await inPicture('[data-testid="home-spot"] img') === 'green', "the card that asks has the shop's picture on its pin", await inPicture('[data-testid="home-spot"] img')); await d.shot('pins-card');
  await d.page.tap('[data-testid="home-spot-add"]'); await d.until(() => window.__pick?.map.getZoom() > 17.5 && !document.querySelector('.pp.moving'), null, 30000); await sleep(1500); check(await inPicture('.pp-pin img') === 'green', 'so has the pin of "Where do you sell from?"', await inPicture('.pp-pin img')); await d.shot('pins-place');
  check(d.errors.length === 0, 'without an error', d.errors.slice(0, 4)); await d.close();
}
{
  console.log('Far from every shop');
  const spots = [[103.78117, 1.43611], [103.7825, 1.4375], [103.83006, 1.42655], [103.78837, 1.311]], places = spots.map(([lng, lat], n) => shop(n, { lng, lat, exact: n === 0, logo_url: PHOTO(['green', 'blue', 'red', 'teal'][n]) })), DALI = [100.2676, 25.6065], photos = async (url) => drawn(url.split('/').pop().split('.')[0]);
  // (what is free: under the header's row, over the search bar, inside the screen)
  const free = (d, at) => d.page.evaluate((all) => { const m = window.__sellioHome.current.map.map, top = document.querySelector('[data-testid="explore-location"]').getBoundingClientRect().bottom, under = document.querySelector('[data-testid="explore-search-ring"]').getBoundingClientRect().top; return all.map((one) => m.project(one)).map((p) => (p.x > 20 && p.x < innerWidth - 20 && p.y - 20 > top && p.y + 20 < under ? 'in' : `${Math.round(p.x)},${Math.round(p.y)} (${Math.round(top)}-${Math.round(under)})`)); }, at);
  const whole = async (d, at) => { const v = await free(d, at); return { ok: v.every((x) => x === 'in'), v }; }, sheet = async (d, at) => { await d.page.evaluate((x) => window.__sellioHome.current.setAt(x), at); await sleep(1300); await d.still(); };
  const d = await open({ places, photos, at: DALI }); check(d.up, 'the map is up'); await d.still(); await sleep(1600); await d.shot('pins-abroad');
  let v = await whole(d, spots); check(v.ok, 'from 2,700 km away it opens on the shops, all of them in view', v.v);
  // (its name goes where nothing covers it: not under the map's buttons, which stand beside the southernmost shop)
  const seen = await names(d); check(['Shop 2', 'Shop 3'].every((s) => seen.all.includes(s)) && !seen.under.length && seen.wide.every((w) => w === 40), 'the two that stand alone have their names, not under the map’s buttons, its makers or the search bar, and each line whole', seen);
  check(await d.page.locator('.hf-near h2').innerText() === 'In Singapore' && await d.page.locator('.hm-far').count() === 0, 'what is for sale there, under its country', await d.page.locator('.hf-near h2').innerText());
  await sheet(d, 'mini'); v = await whole(d, spots); check(v.ok, 'with the sheet down too', v.v); await d.shot('pins-abroad-mini'); await sheet(d, 'half'); v = await whole(d, spots); check(v.ok, 'and up again', v.v);
  await d.page.tap('button[aria-label="Where I am"]'); await sleep(1600); await d.still(); v = await whole(d, [DALI]); const zoom = await d.page.evaluate(() => window.__sellioHome.current.map.map.getZoom()); check(v.ok && zoom > 15, '"Where I am" goes to their own streets', [v.v, zoom]);
  await d.page.evaluate(() => window.__sellioHome.current.goHome()); await sleep(1600); await d.still(); v = await whole(d, spots); check(v.ok, 'and Home back to the shops', v.v); await d.page.evaluate((id) => window.__sellioHome.current.showShop(id), places[2].id); await sleep(900); check(/2,[67]\d\d km/.test(await d.page.locator('[data-testid="home-shop"]').innerText()), 'a long way is written so that it can be read', await d.page.locator('[data-testid="home-shop"]').innerText()); check(d.errors.length === 0, 'without an error', d.errors.slice(0, 4)); await d.close();
  // a way off, but not travelling: them and the nearest two, whichever way the sheet goes
  const NOT_FAR = [103.95, 1.35], o = await open({ places, photos, at: NOT_FAR }); await o.still(); await sleep(1600); await o.shot('pins-way-off');
  check(/Nearest shop: (about )?1\d km/.test(await o.page.locator('.hm-far').innerText()), 'a way off: how far the nearest is', await o.page.locator('.hm-far').innerText()); v = await whole(o, [NOT_FAR, spots[2]]); check(v.ok, 'them and the nearest in view', v.v);
  await sheet(o, 'mini'); await o.page.evaluate(() => window.__sellioHome.current.look(300)); await sleep(900); await sheet(o, 'half'); v = await whole(o, [NOT_FAR, spots[2]]); check(v.ok, 'still, after it was fitted with the sheet down and the sheet came up', v.v); check(o.errors.length === 0, 'without an error', o.errors.slice(0, 4)); await o.close();
}
{
  console.log('The narrowest phone, among many shops');
  const d = await open({ view: { ...PHONE, viewport: { width: 320, height: 568 } } }); check(d.up, 'the map is up');
  for (const at of ['half', 'mini']) { await d.page.evaluate((x) => window.__sellioHome.current.setAt(x), at); await sleep(1300); await d.still(); const seen = await names(d); check((at === 'half' || seen.all.length > 1) && !seen.under.length, `names only where nothing covers them (${at === 'half' ? 'half a page' : 'the search bar alone'})`, seen); await d.shot(`pins-narrow-${at}`); }
  const labels = await d.page.evaluate(() => { window.__sellioHome.current.setAt('half'); return [...document.querySelectorAll('.hf-row')].map((row) => [...row.querySelectorAll('span')].filter((s) => s.textContent && !s.closest('i')).map((s) => { const r = document.createRange(); r.selectNodeContents(s); const b = r.getBoundingClientRect(); return [b.left, b.right]; })); });
  check(labels.length === 2 && labels.every((row) => row.length === 5 && row.every(([l, r], i) => l >= 2 && r <= 318 && (!i || l - row[i - 1][1] >= 2))), 'no label of the categories and shortcuts runs into the next', labels); check(d.errors.length === 0, 'without an error', d.errors.slice(0, 4)); await d.close();
}
await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
