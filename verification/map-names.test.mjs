// What the map calls the place under the pin (src/home/names.js): spotName on made-up lines round one spot, in metres, and
// areaName on the names the real tiles have round it (31 Dec 2026: a home seller in Woodlands was told "Johor Bahru").
// Run from the app root: node verification/map-names.test.mjs
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({ entryPoints: ['src/home/names.js'], bundle: true, write: false, format: 'esm', logLevel: 'error' });
const { areaName, spotName } = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
const at = [103.8, 1.4], kx = 111320 * Math.cos((1.4 * Math.PI) / 180), place = ([x, y]) => [at[0] + x / kx, at[1] + y / 110574];
const map = (roads, houses = []) => ({
  querySourceFeatures: (_, { sourceLayer }) => (sourceLayer === 'transportation_name'
    ? roads.map(([name, line, kind = 'minor', subclass]) => ({ properties: { name, class: kind, subclass }, geometry: { type: 'LineString', coordinates: line.map(place) } }))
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
say('the road, though a park connector beside it is nearer', [['Park Connector', [[-80, -4], [80, -4]], 'path', 'cycleway'], ['Street 13', [[-80, -14], [80, -14]]]], [], { number: null, road: 'Street 13' });
say('a footpath where there is no road', [['Park Connector', [[-80, -4], [80, -4]], 'path', 'cycleway']], [], { number: null, road: 'Park Connector' });
say('a street for walking is a street', [['Haji Lane', [[-80, -4], [80, -4]], 'path', 'pedestrian'], ['Street 13', [[-80, -14], [80, -14]]]], [], { number: null, road: 'Haji Lane' });

const near = (places) => ({ querySourceFeatures: () => places.map(([name, kind, coordinates]) => ({ properties: { name, class: kind }, geometry: { type: 'Point', coordinates } })) });
const called = (name, spot, places, want) => { assert.equal(areaName(near(places), spot, 'en'), want, name); passes += 1; console.log(`PASS ${name}`); };
const MARSILING = [103.77905, 1.43545], JB = ['Johor Bahru', 'city', [103.7605, 1.4596]], SG = ['Singapore', 'city', [103.8516, 1.2904]], WOODLANDS = ['Woodlands', 'suburb', [103.7863, 1.4359]];
called('in Woodlands, never the city across the strait, nor just Singapore', MARSILING, [JB, SG], null);
called('its own quarter', MARSILING, [JB, SG, WOODLANDS, ['Marsiling', 'quarter', [103.7752, 1.4355]]], 'Marsiling');
called('its town, where no quarter is known', MARSILING, [JB, SG, WOODLANDS], 'Woodlands');
called('not an election district', [103.78837, 1.311], [SG, ['Ulu Pandan Single Member Constituency', 'suburb', [103.78, 1.313]], ['Holland Village', 'suburb', [103.7955, 1.3115]]], 'Holland Village');
called('in Johor Bahru, its city, and nothing across the strait', [103.7636, 1.4622], [JB, SG, WOODLANDS], 'Johor Bahru');
console.log(`${passes} checks passed`);
