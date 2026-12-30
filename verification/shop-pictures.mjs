// The shops' own pictures, for their pins on Home's map (src/home/pins.js; Alvin, 31 Dec 2026: "the icon that's used on
// the shops should be their shop images instead of just icons"): whether each can be had, and drawn on a canvas, which a
// browser allows only when the picture's server does (CORS). Reads what any visitor of sellio.sg can, and changes nothing.
// This workspace can't reach sellio.sg, so it runs on GitHub: Actions → Map check → Run workflow → Shops' pictures.
// Run: node verification/shop-pictures.mjs <folder with playwright> [--show: the pictures too, small, in the log]
//      LOOK_UP="Ghim Moh Market | MY: Austin Crest": where the address search says these are.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
let playwright; try { playwright = require('playwright'); } catch { playwright = require('playwright-core'); }
const worker = await readFile('public/_worker.js', 'utf8'), URL_ = /https:\/\/[a-z]+\.supabase\.co/.exec(worker)[0], KEY = /SUPABASE_ANON_KEY = '([^']+)'/.exec(worker)[1];
const shops = await fetch(`${URL_}/rest/v1/rpc/explore_shops`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.json());
const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' }), page = await browser.newPage();
await page.goto('https://sellio.sg/manifest.json');
let bad = 0;
for (const shop of shops) {
  if (!shop.shop_logo_url) { console.log(`     ${shop.shop_name}: no picture (its pin keeps the icon)`); continue; }
  const got = await page.evaluate(async (src) => {
    const t = performance.now(), size = performance.getEntriesByName(src).length, img = new Image(); img.crossOrigin = 'anonymous'; img.src = src;
    try { await img.decode(); } catch (e) { return { error: e.message }; }
    const el = document.createElement('canvas'), c = el.getContext('2d'), side = Math.min(img.naturalWidth, img.naturalHeight); el.width = 240; el.height = 240;
    c.fillStyle = '#fff'; c.fillRect(0, 0, 240, 240); c.imageSmoothingQuality = 'high'; c.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 240, 240);
    try { return { w: img.naturalWidth, h: img.naturalHeight, ms: Math.round(performance.now() - t), size, small: el.toDataURL('image/jpeg', 0.86) }; } catch (e) { return { error: `not to be drawn: ${e.message}` }; }
  }, shop.shop_logo_url);
  if (got.error) bad += 1;
  console.log(`${got.error ? 'FAIL' : 'PASS'} ${shop.shop_name}: ${got.error || `${got.w} × ${got.h}, ${got.ms} ms`}`);
  if (got.small && process.argv.includes('--show')) { console.log(`BEGIN PICTURE ${shop.shop_slug}`); for (const line of got.small.split(',')[1].match(/.{1,3000}/g)) console.log(line); console.log('END PICTURE'); }
}
await browser.close();
for (const asked of (process.env.LOOK_UP || '').split('|').map((w) => w.trim()).filter(Boolean)) {
  const [, land, words] = /^(?:(MY|ID|PH|VN):)?\s*(.+)$/.exec(asked), box = { MY: '99.4,0.7,119.5,7.5', ID: '94.7,-11.2,141.1,6.2', PH: '116.7,4.4,126.8,21.3', VN: '102.1,8.3,109.6,23.6' }[land] || '103.55,1.13,104.15,1.5';
  const found = await fetch(`https://photon.komoot.io/api/?${new URLSearchParams({ q: words, bbox: box, limit: '6', lang: 'default' })}`).then((r) => r.json()).catch((e) => ({ error: e.message }));
  console.log(`${asked} ->`, JSON.stringify((found.features || []).map((f) => ({ ...Object.fromEntries(['name', 'housenumber', 'street', 'district', 'city', 'postcode', 'osm_value', 'type'].filter((k) => f.properties[k]).map((k) => [k, f.properties[k]])), at: f.geometry.coordinates.map((v) => +v.toFixed(5)) })))); await new Promise((r) => { setTimeout(r, 1200); });
}
process.exit(bad ? 1 : 0);
