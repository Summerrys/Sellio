// Where an address is, for a seller putting their shop on the map: how what people type is asked for and what comes back
// is read (src/home/address.js), who asks whom (src/lib/addressSearch.js) and what sellio.sg passes on and remembers
// (/api/address in public/_worker.js), with a stand-in for Photon that answers as the real one did on 30 Dec 2026.
// Run: node verification/address-search.test.mjs      (with a network, the real Photon: … --real)
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import worker from '../public/_worker.js';
import { addressPlaces, addressWords } from '../src/home/address.js';

let passes = 0; const passed = (name) => { passes += 1; console.log(`PASS ${name}`); };
const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-address-'));
await build({ entryPoints: ['src/lib/addressSearch.js'], outfile: path.join(tmp, 's.mjs'), bundle: true, format: 'esm', platform: 'node', alias: { '@': path.resolve('src') }, define: { 'import.meta.env': '{}' }, logLevel: 'silent' });
const { findAddress, _forgetAddresses } = await import(pathToFileURL(path.join(tmp, 's.mjs')).href); await rm(tmp, { recursive: true, force: true });
const real = globalThis.fetch, shelf = new Map(), quiet = console.info; console.info = () => {};
globalThis.caches = { default: { match: async (k) => shelf.get(k.url)?.clone(), put: async (k, v) => { shelf.set(k.url, v); } } };
let siteUp = true, siteWaits = 0, siteAsked = 0, asked = [], photon = () => [];
const site = async (url, headers = {}) => { const waits = [], res = await worker.fetch(new Request(url, { headers }), {}, { waitUntil: (p) => waits.push(p) }); await Promise.all(waits); return res; };
globalThis.fetch = async (url, o) => {
  if (String(url).startsWith('/api/')) { siteAsked += 1; if (siteWaits) await new Promise((r) => setTimeout(r, siteWaits)); return siteUp ? site(`https://sellio.sg${url}`) : new Response('{"error":"busy"}', { status: 503 }); }
  const u = new URL(url); assert.equal(u.origin, 'https://photon.komoot.io'); asked.push(u);
  if (process.argv.includes('--real')) { await new Promise((r) => setTimeout(r, 1200)); return real(url, o); }
  const a = photon(u.searchParams.get('q'), u); return typeof a === 'number' ? new Response('', { status: a }) : new Response(JSON.stringify({ features: a }));
};

if (process.argv.includes('--real')) {
  console.info = quiet;
  const cors = await real('https://photon.komoot.io/api/?q=730102&limit=1', { headers: { Origin: 'https://localhost' } }); console.log('CORS:', cors.status, cors.headers.get('access-control-allow-origin'));
  for (const [country, q] of [['Singapore', '730102'], ['Singapore', 'Blk 102 Woodlands St 13'], ['Singapore', 'Ang Mo Kio Ave 1 Blk 338'], ['Singapore', '26 Marsiling Drive #05-12 Singapore 730026'], ['Singapore', 'Causeway Point'], ['Singapore', '5 Jalan Sendudok'], ['Singapore', '102 woodl'], ['Malaysia', 'Jln Harmonium 35/1 Johor Bahru'], ['Malaysia', 'Taman Molek']]) {
    console.log(`${country} | ${q} ->`, JSON.stringify(await findAddress(q, { country }).catch((e) => e.message)));
  }
  process.exit(0);
}

const f = (properties, coordinates) => ({ type: 'Feature', properties: { osm_id: 1, country: 'Singapore', countrycode: 'SG', city: 'Singapore', ...properties }, geometry: { type: 'Point', coordinates } });
const BLOCK = f({ osm_value: 'residential', type: 'house', housenumber: '102', street: 'Woodlands Street 13', locality: 'Woodlands West', district: 'Woodlands', postcode: '730102' }, [103.7811704, 1.4361054]);
const CODE = f({ osm_value: 'postcode', type: 'other', name: '730102', district: 'Woodlands' }, [103.7811703, 1.4361054]);
const MALL = f({ osm_value: 'mall', type: 'house', name: 'Causeway Point', housenumber: '1', street: 'Woodlands Square', district: 'Woodlands', postcode: '738099' }, [103.786, 1.4361]);
const AWAY = f({ countrycode: 'US', osm_value: 'primary', type: 'street', name: 'County Road 102', city: 'Woodland' }, [-121.72, 38.67]);
const JB = f({ countrycode: 'MY', osm_value: 'unclassified', type: 'street', name: 'Jalan Harmonium 35/1', city: 'Tebrau', state: 'Johor', postcode: '81100' }, [103.7897497, 1.5560024]);
const TOWN = f({ osm_value: 'suburb', type: 'district', name: 'Woodlands' }, [103.787, 1.436]);

const w = (typed, country) => { const { words, code } = addressWords(typed, country); return code ? `${code} | ${words}` : words; };
assert.equal(w('Blk 102 Woodlands St 13'), '102 Woodlands Street 13'); assert.equal(w('Ang Mo Kio Ave 1, Blk 338 #05-123'), '338 Ang Mo Kio Avenue 1'); assert.equal(w('26 Marsiling Drive #01-02/03, Singapore 730026'), '730026 | 26 Marsiling Drive'); assert.equal(w('S(730102)'), '730102 | ');
assert.equal(w("5 St George's Lane"), "5 St George's Lane"); assert.equal(w('10 Anson Rd #10-11'), '10 Anson Road'); assert.equal(w('Unit 5 Jln Kayu'), '5 Jalan Kayu'); assert.equal(w('No. 12 Jln Harmonium 35/1, 81100 Johor Bahru', 'Malaysia'), '12 Jalan Harmonium 35/1, 81100 Johor Bahru'); assert.equal(w('Blok 5, Tmn Molek 1/12', 'Malaysia'), '5 Taman Molek 1/12');
passed('an address is asked for as people write them here: block, unit, short forms, postal code');

assert.deepEqual(addressPlaces([BLOCK], 'Singapore'), [{ name: '102 Woodlands Street 13', line: 'Woodlands, 730102', at: [103.78117, 1.436105], kind: 'door' }]);
assert.deepEqual(addressPlaces([AWAY, MALL, MALL, TOWN, JB], 'Singapore').map((p) => [p.name, p.line, p.kind]), [['Causeway Point', '1 Woodlands Square, Woodlands, 738099', 'door'], ['Woodlands', '', 'area']]);
assert.deepEqual(addressPlaces([JB, BLOCK], 'Malaysia').map((p) => [p.name, p.line, p.kind]), [['Jalan Harmonium 35/1', 'Tebrau, Johor, 81100', 'street']]); passed('an answer reads as the building, its area and its code, once each, in the shop’s own country only');

photon = (q) => (q === '730102' ? [CODE] : q === '730999' ? [] : /woodl/.test(q) ? [BLOCK] : []);
assert.equal((await findAddress('S(730102)'))[0].name, '730102'); asked = []; assert.equal((await findAddress('102 Woodlands Street 13 730999'))[0].name, '102 Woodlands Street 13'); assert.deepEqual(asked.map((u) => u.searchParams.get('q')), ['730999', '102 woodlands street 13']);
asked = []; await findAddress('102 woodl', { near: [103.7812, 1.4361] }); assert.deepEqual(['bbox', 'lat', 'lon', 'lang', 'limit'].map((k) => asked[0].searchParams.get(k)), ['103.55,1.13,104.15,1.5', '1.4', '103.8', 'default', '12']); asked = []; assert.deepEqual(await findAddress('ab'), []); assert.equal(asked.length, 0); passed('a postal code says it all, and one the map doesn’t know gives way to the rest; two letters aren’t asked for');
asked = []; assert.equal((await findAddress('730102'))[0].name, '730102'); assert.equal(asked.length, 0); passed('asked once, it is remembered');

let turns = 0; photon = () => { turns += 1; return turns === 1 ? 503 : [BLOCK]; }; assert.equal((await findAddress('woodlands once')).length, 1); assert.equal(turns, 2);
turns = 0; photon = () => { turns += 1; return turns <= 2 ? 503 : [BLOCK]; }; asked = []; assert.equal((await findAddress('woodlands twice')).length, 1); assert.equal(turns, 3); siteAsked = 0; photon = () => [BLOCK]; assert.equal((await findAddress('woodlands again')).length, 1); assert.equal(siteAsked, 0, 'for a while it goes to Photon at once');
_forgetAddresses(); siteUp = false; assert.equal((await findAddress('woodlands, site down')).length, 1); siteUp = true; _forgetAddresses();
photon = () => 503; await assert.rejects(findAddress('woodlands never'), /answered 503/); await assert.rejects(findAddress('woodlands never'), /answered 503/, 'nor at once'); photon = () => [BLOCK]; assert.equal((await findAddress('woodlands never')).length, 1); passed('turned away, the site tries once more and then the phone itself; a failure is thrown, and not remembered');

_forgetAddresses(); siteWaits = 4000; let t = Date.now(); assert.equal((await findAddress('woodlands, site slow')).length, 1); assert.ok(Date.now() - t < 2500, `${Date.now() - t} ms`); siteWaits = 300; asked = []; shelf.clear(); assert.equal((await findAddress('woodlands, site quick')).length, 1); await new Promise((r) => setTimeout(r, 1700)); assert.equal(asked.length, 1); siteWaits = 0;
passed('kept waiting, the phone asks as well after a second and a half; answered in time, it never does');

const at = (query, headers) => site(`https://sellio.sg/api/address?${query}`, headers);
assert.equal((await at('q=woodlands', { Origin: 'https://evil.example' })).status, 403); let r = await at('q=woodlands', { Origin: 'https://localhost' }); assert.deepEqual([r.status, r.headers.get('access-control-allow-origin'), r.headers.get('cache-control')], [200, 'https://localhost', 'no-store']); assert.equal((await at('q=woodlands', { Origin: 'https://sellio.sg' })).status, 200);
assert.equal((await at('q=ab')).status, 400); assert.equal((await at(`q=${'x'.repeat(121)}`)).status, 400); asked = []; shelf.clear(); await at('q=woodlands&bbox=1);drop&lat=1.4&lon=x&limit=999'); assert.deepEqual([asked[0].searchParams.get('bbox'), asked[0].searchParams.get('lat'), asked[0].searchParams.get('lon'), asked[0].searchParams.get('limit')], [null, '1.4', null, '12']);
r = await (await at('q=woodlands')).json(); assert.deepEqual(Object.keys(r.features[0].properties).sort(), ['countrycode', 'city', 'district', 'housenumber', 'osm_value', 'postcode', 'street', 'type'].sort()); passed('Sellio’s pages and apps may ask, other websites may not, and only an address search is passed on');
globalThis.fetch = real; console.log(`${passes} passed`);
