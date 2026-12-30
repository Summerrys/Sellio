// Home's map on the real streets: the tiles Sellio uses (src/home/mapStyle.js, TILES), asked for as the
// website asks for them, and the map itself in a real Chrome (verification/map-home/page.js).
//   - the tiles answer, to a page of another website, and may be kept;
//   - they still have the layers and fields the map draws from (a change there would leave it blank);
//   - the map draws in Singapore, Johor Bahru, Kuala Lumpur and Jakarta, without an error;
//   - the neighbourhood round a person has a name, and the MRT stations have their signs;
//   - no connection: the map says so, instead of a blank page.
// This workspace can't reach the tiles, so it runs on GitHub: Actions → Map check → Run workflow
// (.github/workflows/map-check.yml). Its pictures go into the log between BEGIN and END lines.
// Run: node verification/map-tiles.browser.mjs <folder with playwright, @mapbox/vector-tile and pbf> [folder for pictures]
import { createRequire } from 'node:module';
import http from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const deps = process.argv[2] || '/tmp/sellio-verification', shots = process.argv[3] || null;
if (shots) await mkdir(shots, { recursive: true });
const root = process.cwd();
const require = createRequire(path.join(deps, 'package.json'));
let playwright; try { playwright = require('playwright'); } catch { playwright = require('playwright-core'); }
const { chromium } = playwright;
const { VectorTile } = await import(pathToFileURL(require.resolve('@mapbox/vector-tile')).href);
const pbf = await import(pathToFileURL(require.resolve('pbf')).href);
const Pbf = pbf.PbfReader || pbf.default;
const { build } = createRequire(path.join(root, 'package.json'))('esbuild');
const TILES = process.env.TILES_URL || (await readFile(path.join(root, 'src/home/mapStyle.js'), 'utf8')).match(/export const TILES = '([^']+)'/)[1]; // (TILES_URL: another host of the same tiles)
let passed = 0, failed = 0;
const check = (ok, name, detail) => { if (ok) passed += 1; else failed += 1; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === undefined ? '' : `  -> ${JSON.stringify(detail).slice(0, 400)}`}`); };

console.log(`The tiles: ${TILES}`);
const origin = { headers: { Origin: 'https://sellio.sg' } };
const about = await fetch(TILES, origin), info = await about.json();
check(about.ok && about.headers.get('access-control-allow-origin') === '*', 'another website may read them', Object.fromEntries(about.headers));
check(info.maxzoom >= 14 && Array.isArray(info.tiles), 'and they go down to zoom 14', info.maxzoom);
console.log('  credit asked for:', String(info.attribution).replace(/<[^>]+>/g, '').trim());
const spot = (lng, lat, z) => [z, Math.floor(((lng + 180) / 360) * 2 ** z), Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z)];
const PLACES = { Marsiling: [103.7791, 1.43552], Tampines: [103.9432, 1.3533], 'Upper Thomson': [103.8335, 1.3545], 'Johor Bahru': [103.7414, 1.4927], 'Kuala Lumpur': [101.6869, 3.139], Jakarta: [106.8272, -6.1754] };
for (const [name, [lng, lat]] of Object.entries(PLACES)) {
  const [z, x, y] = spot(lng, lat, 14), t = Date.now();
  const r = await fetch(info.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y), origin), bytes = new Uint8Array(await r.arrayBuffer());
  const vt = new VectorTile(new Pbf(bytes)), of = (layer) => { const l = vt.layers[layer]; return l ? Array.from({ length: l.length }, (_, i) => l.feature(i)) : []; };
  const heights = {}; let whole = 0; for (const f of of('building')) { const n = f.loadGeometry().length; whole += n; const h = f.properties.render_height ?? 'none'; heights[h] = (heights[h] || 0) + n; }
  const tall = Object.entries(heights).filter(([h]) => Number(h) >= 27).reduce((a, [, n]) => a + n, 0);
  const kinds = (layer, field = 'class') => { const out = {}; for (const f of of(layer)) { const k = f.properties[field]; out[k] = (out[k] || 0) + 1; } return out; };
  console.log(`${name}: ${r.status}, ${Math.round(bytes.length / 1024)} KB in ${Date.now() - t} ms, kept: ${r.headers.get('cache-control')}`);
  console.log('  layers', Object.fromEntries(Object.entries(vt.layers).map(([k, l]) => [k, l.length])));
  console.log(`  buildings ${whole}, of them ${tall} from 27 m up, ${heights[5] || 0} with no height given; heights`, JSON.stringify(heights).slice(0, 700));
  console.log('  roads', kinds('transportation'), 'grass', kinds('landcover', 'subclass'), 'ground', kinds('landuse'));
  console.log('  places', of('place').map((f) => `${f.properties.name} (${f.properties.class} ${f.properties.rank ?? ''})`).join(', '));
  console.log('  stations', of('poi').filter((f) => f.properties.class === 'railway').map((f) => `${f.properties.name}/${f.properties.subclass}`).join(', '));
  console.log('  parks', of('poi').filter((f) => f.properties.class === 'park').map((f) => f.properties.name).join(', ').slice(0, 300), '| numbers', of('housenumber').slice(0, 12).map((f) => f.properties.housenumber).join(' '));
  check(r.ok && whole > 0 && of('transportation').length > 0 && of('building').some((f) => f.properties.render_height !== undefined), `${name}: streets and buildings, with heights`);
}

console.log('The map');
const text = { name: 'worker', setup(b) { b.onResolve({ filter: /^map-worker-text$/ }, () => ({ path: path.join(root, 'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs'), namespace: 'text' })); b.onLoad({ filter: /.*/, namespace: 'text' }, async (a) => ({ contents: await readFile(a.path, 'utf8'), loader: 'text' })); } };
const out = await build({ entryPoints: [path.join(root, 'verification/map-home/page.js')], bundle: true, write: false, format: 'esm', outdir: '/x', alias: { '@': path.join(root, 'src') }, plugins: [text], logLevel: 'error' });
const files = { '/': ['text/html; charset=utf-8', `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet"><link rel="stylesheet" href="/page.css"><style>html,body{margin:0}</style><div class="hm"><div id="map" class="hm-map" style="inset:0"></div></div><script type="module" src="/page.js"></script>`] };
for (const f of out.outputFiles) files[`/${path.basename(f.path)}`] = [f.path.endsWith('.css') ? 'text/css' : 'text/javascript', f.path.endsWith('.css') ? `${f.text}\n${await readFile(path.join(root, 'src/home/home.css'), 'utf8')}` : f.text];
const server = http.createServer((q, r) => { const f = files[q.url.split('?')[0]]; r.writeHead(f ? 200 : 404, { 'content-type': f ? f[0] : 'text/plain' }); r.end(f ? f[1] : ''); });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function open(query, { offline = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1.5 }), page = await context.newPage(), errors = [];
  if (offline) await context.route((u) => new URL(TILES).host === u.host, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 300))); page.on('console', (m) => { if (/error|warning/.test(m.type()) && !/GL Driver Message|favicon/.test(m.text()) && !/404/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  await page.goto(`${base}${query}${process.env.TILES_URL ? `&tiles=${encodeURIComponent(TILES)}` : ''}`); await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 60000 }).catch(() => {});
  const idle = () => page.evaluate(() => new Promise((ok) => { const m = window.m.map; if (m.loaded() && !m.isMoving() && m.areTilesLoaded()) setTimeout(ok, 700); else { m.once('idle', () => setTimeout(ok, 700)); setTimeout(ok, 15000); } }));
  if (!offline) { await idle(); await idle(); }
  return { page, context, errors };
}
const SHOPS = JSON.stringify([{ id: 'kopi', name: "Kopi's Yard", type: 'merchant', icon: 'coffee', at: [103.781188, 1.436097], line: 'Café · 240 m' }]);
const VIEWS = {
  'Marsiling, as a person there sees it': `?you=103.7791,1.43552&h=62&shops=${encodeURIComponent(SHOPS)}`, 'Block 102, close': '?at=103.7809,1.4365&z=17.4', 'Woodlands from higher up': '?at=103.785,1.436&z=14.9&b=0', 'All of Singapore': '?low=60', Tampines: '?you=103.9432,1.3533', 'Upper Thomson': '?you=103.8335,1.3545',
  'Johor Bahru': '?you=103.7414,1.4927', 'Kuala Lumpur': '?you=101.6869,3.139', Jakarta: '?you=106.8272,-6.1754&lang=id', 'Marsiling in Chinese': '?you=103.7791,1.43552&lang=zh', 'A Malaysian buyer before sharing': '?country=Malaysia&low=60', 'The north, from the sky': '?at=103.79,1.42&z=12.4&pitch=20&b=0',
};
for (const [name, query] of Object.entries(VIEWS)) {
  const { page, context, errors } = await open(query);
  const got = await page.evaluate(() => { const m = window.m.map, n = (id) => m.queryRenderedFeatures(undefined, { layers: [id] }).length; return { ready: window.__ready, failed: window.__failed, place: window.__place, zoom: +m.getZoom().toFixed(2), buildings: n('buildings'), roads: n('street') + n('main') + n('fast'), stations: [...new Set(m.queryRenderedFeatures(undefined, { layers: ['stations'] }).map((f) => f.properties.name))].slice(0, 9), parks: [...new Set(m.queryRenderedFeatures(undefined, { layers: ['park-names'] }).map((f) => f.properties.name))].slice(0, 6), trees: n('trees'), pins: n('shops') }; });
  check(!!got.ready && !got.failed && got.roads > 0 && errors.length === 0, `${name}: drawn in ${got.ready} ms`, { ...got, errors: errors.slice(0, 3) }); console.log('   ', JSON.stringify(got));
  if (/you=/.test(query)) check(!!got.place, `  the neighbourhood is called ${got.place}`);
  const jpeg = await page.screenshot({ type: 'jpeg', quality: 62, ...(shots ? { path: path.join(shots, `${name.replace(/[^a-z]+/gi, '-')}.jpg`) } : {}) });
  if (process.env.CI) { console.log(`BEGIN PICTURE ${name.replace(/[^a-z]+/gi, '-')}`); for (const line of jpeg.toString('base64').match(/.{1,3000}/g)) console.log(line); console.log('END PICTURE'); }
  await context.close();
}
const none = await open('?you=103.7791,1.43552', { offline: true });
check(await none.page.evaluate(() => !!window.__failed && !window.__ready), 'no connection: the map says it has no streets', await none.page.evaluate(() => [window.__failed, window.__ready]));
await browser.close(); server.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
