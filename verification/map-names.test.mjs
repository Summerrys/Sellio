// What the map calls the place under the pin (src/home/names.js spotName), on made-up lines round one spot, in metres.
// Run from the app root: node verification/map-names.test.mjs
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({ entryPoints: ['src/home/names.js'], bundle: true, write: false, format: 'esm', logLevel: 'error' });
const { spotName } = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
const at = [103.8, 1.4], kx = 111320 * Math.cos((1.4 * Math.PI) / 180), place = ([x, y]) => [at[0] + x / kx, at[1] + y / 110574];
const map = (roads, houses = []) => ({
  querySourceFeatures: (_, { sourceLayer }) => (sourceLayer === 'transportation_name'
    ? roads.map(([name, line, kind = 'minor']) => ({ properties: { name, class: kind }, geometry: { type: 'LineString', coordinates: line.map(place) } }))
    : houses.map(([housenumber, x, y]) => ({ properties: { housenumber }, geometry: { type: 'Point', coordinates: place([x, y]) } }))),
});
let passes = 0;
const say = (name, roads, houses, want) => { assert.deepEqual(spotName(map(roads, houses), at, 'en'), want, name); passes += 1; console.log(`PASS ${name}`); };
const side = ['Street 12', [[0, -36], [-40, -90]]];
say('at a junction, the road that runs past and not the side street that ends there', [side, ['Street 13', [[-80, -36], [0, -36], [90, -36]]]], [['102', 3, 2]], { number: '102', road: 'Street 13' });
say('also when the map has that road in two parts', [side, ['Street 13', [[-80, -36], [0, -36]]], ['Street 13', [[0, -36], [90, -36]]]], [], { number: null, road: 'Street 13' });
say('a side street that is plainly nearer', [['Close', [[0, -10], [0, -60]]], ['Avenue', [[-80, -60], [80, -60]]]], [], { number: null, road: 'Close' });
say('never an expressway', [['BKE', [[-80, -20], [80, -20]], 'motorway'], ['Street 1', [[-80, -50], [80, -50]]]], [], { number: null, road: 'Street 1' });
say('nothing when there is nothing near', [['Far away', [[-80, -160], [80, -160]]]], [['9', 60, 0]], { number: null, road: null });
console.log(`${passes} checks passed`);
