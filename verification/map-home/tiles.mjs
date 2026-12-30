// Made-up map tiles for Home's checks: the layers and fields of the real ones (OpenMapTiles' schema, see
// src/home/mapStyle.js), over a town of plain streets and blocks that covers the whole world. The real
// tiles are tried by verification/map-tiles.browser.mjs, on GitHub.
const varint = (n) => { const out = []; let v = n; while (v > 127) { out.push((v % 128) | 128); v = Math.floor(v / 128); } out.push(v); return out; };
const field = (id, type, bytes) => [...varint(id * 8 + type), ...(type === 2 ? varint(bytes.length) : []), ...bytes];
const text = (s) => [...new TextEncoder().encode(s)];
const zig = (n) => (n < 0 ? -n * 2 - 1 : n * 2);
function shape(type, rings) { // type 1 points, 2 lines, 3 areas; rings: [[x, y], …][]
  const out = []; let x = 0, y = 0; const go = ([a, b]) => { out.push(...varint(zig(a - x)), ...varint(zig(b - y))); x = a; y = b; };
  for (const ring of rings) { out.push(...varint(1 + 8)); go(ring[0]); if (type > 1) { const rest = ring.slice(1); out.push(...varint(2 + rest.length * 8)); rest.forEach(go); } if (type === 3) out.push(...varint(7 + 8)); }
  return out;
}
function layer(name, features) {
  const keys = [], values = [], body = [];
  const at = (list, v) => { const s = JSON.stringify(v); let i = list.findIndex((o) => JSON.stringify(o) === s); if (i < 0) { i = list.length; list.push(v); } return i; };
  for (const [type, rings, props] of features) {
    const tags = Object.entries(props).flatMap(([k, v]) => [...varint(at(keys, k)), ...varint(at(values, v))]);
    body.push(...field(2, 2, [...field(2, 2, tags), ...field(3, 0, varint(type)), ...field(4, 2, shape(type, rings))]));
  }
  return field(3, 2, [...field(15, 0, [2]), ...field(1, 2, text(name)), ...body, ...keys.flatMap((k) => field(3, 2, text(k))), ...values.flatMap((v) => field(4, 2, typeof v === 'string' ? field(1, 2, text(v)) : field(4, 0, varint(v)))), ...field(5, 0, varint(4096))]);
}
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/** One tile, as bytes. names: what the place and the station in the middle of each are called. */
export function tile(z, names = { place: 'Marsiling', station: 'Marsiling' }) {
  const streets = [], named = [], blocks = {}, numbers = [];
  const step = z >= 14 ? 512 : 1024;
  for (let i = 0; i <= 4096; i += step) for (const [l, c] of [[[[i, -64], [i, 4160]], i % 2048 ? 'minor' : 'primary'], [[[-64, i], [4160, i]], i % 2048 ? 'minor' : 'secondary']]) {
    if (z < 12 && c === 'minor') continue;
    streets.push([2, [l], { class: z < 9 ? 'motorway' : c }]); if (z >= 14) named.push([2, [l], { class: c, name: `Street ${i / 512 + 1}` }]);
  }
  streets.push([2, [[[-64, 3000], [4160, 1100]]], { class: 'motorway' }]);
  if (z >= 14) for (let i = 0; i < 8; i += 1) for (let j = 0; j < 8; j += 1) {
    if (i === 3 && j === 3) continue; // (a park)
    const h = [48, 15, 41, 5, 92, 59, 37][(i * 3 + j) % 7]; (blocks[h] ||= []).push(box(i * 512 + 110, j * 512 + 120, 290, 110), box(i * 512 + 110, j * 512 + 300, 290, 90)); numbers.push([1, [[[i * 512 + 250, j * 512 + 180]]], { housenumber: String(100 + i * 8 + j) }]);
  }
  const layers = [
    layer('water', [[3, [box(-64, 3900, 4224, 260)], { class: 'ocean' }]]), layer('landcover', [[3, [box(3 * 512 + 60, 3 * 512 + 60, 390, 390)], { class: 'grass', subclass: 'park' }]]), layer('transportation', streets),
    ...(z >= 14 ? [layer('building', Object.entries(blocks).map(([h, rings]) => [3, rings, { render_height: +h, render_min_height: 0 }])), layer('transportation_name', named), layer('housenumber', numbers)] : []),
    layer('place', [[1, [[[1800, 1500]]], { class: z >= 13 ? 'quarter' : z >= 10 ? 'suburb' : 'city', name: z >= 10 ? names.place : 'Singapore', rank: 9 }]]),
    ...(z >= 12 ? [layer('poi', [[1, [[[2600, 2300]]], { class: 'railway', subclass: 'subway', name: names.station, rank: 1 }], ...(z >= 14 ? [[1, [[[1800, 1800]]], { class: 'park', subclass: 'park', name: 'Town Park', rank: 3 }]] : [])])] : []),
  ];
  return Uint8Array.from(layers.flat());
}
export const TILES = 'https://tiles.openfreemap.org/planet';
export const tileJson = { tilejson: '3.0.0', tiles: [`${TILES}/test/{z}/{x}/{y}.pbf`], minzoom: 0, maxzoom: 14, bounds: [-180, -85.05113, 180, 85.05113], attribution: 'made up' };
/** What the tiles' address answers: { status, type, body }. */
export function answer(url) {
  const { pathname } = new URL(url);
  if (pathname === '/planet') return { status: 200, contentType: 'application/json', body: JSON.stringify(tileJson) };
  const z = pathname.match(/^\/planet\/test\/(\d+)\/\d+\/\d+\.pbf$/)?.[1];
  return z ? { status: 200, contentType: 'application/vnd.mapbox-vector-tile', body: Buffer.from(tile(+z)) } : { status: 404, contentType: 'text/plain', body: '' };
}
