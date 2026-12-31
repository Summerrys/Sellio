// How Home's map looks (HomeMap.js draws it): the streets round the person as a small, bright model, in the
// colours of Sellio World. The shapes are OpenStreetMap's, in OpenMapTiles' layers and fields, which
// OpenFreeMap serves as tiles, free and without a key (github.com/hyperknot/openfreemap); any other host
// of the same schema works too, so TILES is the one line to change for a copy of our own.
import { SINGAPORE } from './geo';
import { NOT_OPEN, STATION_CODES } from './stations';

export const TILES = 'https://tiles.openfreemap.org/planet';

// the colours of the game's awnings: orange for merchants, purple for people who sell from home
export const TINT = { merchant: ['#fb923c', '#ea580c'], home: ['#a855f7', '#7e22ce'] };
export const PIN = 19, PIN_ON = 26; // px, from a shop's pin's middle to its edge: as it stands, and when it is chosen
// From so far out, the shops near the person would lie under their face: it stands over them, and a dot marks the spot.
export const FAR_OUT = 13.4;
// Shops less than this many px apart (at the whole zoom level below) are one circle with their number, up to this level.
export const GROUP = { radius: 42, to: 15 };
const INK = { merchant: '#b4430a', home: '#6b21a8' };
const LAND = '#f1f0f5', SEA = '#9bd8f5', GREEN = '#b9e7a2';
const FONT = { text: ['Inter Medium', 'Inter'], bold: ['Inter SemiBold', 'Inter'], heavy: ['Inter Bold', 'Inter'] };
const HALO = { 'text-halo-color': 'rgba(255,255,255,.95)', 'text-halo-width': 1.6, 'text-halo-blur': 0.2 };
export const EMPTY = { type: 'FeatureCollection', features: [] };

const is = (field, ...values) => ['match', ['get', field], values, true, false];
const not = (field, ...values) => ['match', ['get', field], values, false, true];
const line = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false];
const area = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false];
const point = ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false];
const ramp = ['==', ['get', 'ramp'], 1];
const above = not('brunnel', 'tunnel');
// a road's width in px by zoom: [zoom, width, …]
const wide = (...stops) => ['interpolate', ['exponential', 1.7], ['zoom'], ...stops];
const slim = (width, by = 0.84) => width.map((v, i) => (i >= 4 && i % 2 === 0 ? v * by : v));

// A place's name in the reader's language where the map has it, then in Latin letters, then as it is there.
const own = (language) => (language === 'zh' ? [['get', 'name:zh-Hans'], ['get', 'name:zh']] : language === 'en' ? [] : [['get', `name:${language}`]]);
const nameIn = (language) => ['coalesce', ...own(language), ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];

// A Singapore MRT or LRT station carries its lines' own signs; any other station a train.
const INSIDE = { type: 'Polygon', coordinates: [SINGAPORE] };
const stationIcon = ['case', ['within', INSIDE], ['match', ['get', 'name'], ...Object.entries(STATION_CODES).flatMap(([name, codes]) => [name, `mrt-${codes}`]), 'train'], 'train'];
// (its English name there says "station" once more)
const stationName = (language) => ['case', ['within', INSIDE], ['coalesce', ...own(language), ['get', 'name']], nameIn(language)];

const round = { 'line-cap': 'round', 'line-join': 'round' };
function road(id, filter, width, color, casing, minzoom) {
  const base = { type: 'line', source: 'streets', 'source-layer': 'transportation', filter: ['all', line, above, ...filter], layout: round };
  return [
    ...(casing ? [{ ...base, id: `${id}-edge`, minzoom: 13.8, paint: { 'line-color': casing, 'line-width': width, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 13.8, 0, 14.6, 1] } }] : []),
    { ...base, id, minzoom, paint: { 'line-color': color, 'line-width': slim(width) } },
  ];
}

export function homeStyle({ tiles = TILES, language = 'en' } = {}) {
  const NAME = nameIn(language);
  const fill = (id, layer, filter, color, more = {}) => ({ id, type: 'fill', source: 'streets', 'source-layer': layer, filter: ['all', area, ...filter], paint: { 'fill-color': color, 'fill-antialias': true, ...more } });
  const place = (id, classes, minzoom, maxzoom, size, more = {}) => ({
    id, type: 'symbol', source: 'streets', 'source-layer': 'place', minzoom, maxzoom, filter: ['all', point, is('class', ...classes)],
    layout: { 'text-field': NAME, 'text-font': FONT.bold, 'text-size': size, 'text-max-width': 8, 'text-padding': 10, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 50], ...more },
    paint: { 'text-color': '#5f5677', ...HALO, 'text-halo-width': 1.9 },
  });
  return {
    version: 8,
    light: { anchor: 'map', position: [1.3, 210, 38], color: '#fff6ec', intensity: 0.17 },
    sky: { 'sky-color': '#7cc4f4', 'horizon-color': '#dff0fb', 'fog-color': '#eaf1fa', 'sky-horizon-blend': 0.75, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.72, 'atmosphere-blend': 0 },
    sources: {
      streets: { type: 'vector', ...(typeof tiles === 'string' ? { url: tiles } : tiles) },
      trees: { type: 'geojson', data: EMPTY, tolerance: 0, maxzoom: 15 },
      shops: { type: 'geojson', data: EMPTY, cluster: true, clusterRadius: GROUP.radius, clusterMaxZoom: GROUP.to },
      chosen: { type: 'geojson', data: EMPTY },
      here: { type: 'geojson', data: EMPTY },
    },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': LAND } },
      fill('grass', 'landcover', [is('class', 'grass', 'wood', 'farmland')], ['match', ['get', 'subclass'], ['grass', 'meadow', 'scrub', 'grassland', 'village_green', 'flowerbed'], '#d8efcb', GREEN]),
      fill('sand', 'landcover', [is('class', 'sand')], '#f7ecd0'),
      fill('pitch', 'landuse', [is('class', 'pitch', 'playground', 'cemetery')], '#d3edc6'),
      fill('reserve', 'park', [], GREEN),
      { id: 'streams', type: 'line', source: 'streets', 'source-layer': 'waterway', filter: above, minzoom: 12, paint: { 'line-color': SEA, 'line-width': wide(12, 0.6, 15, 3, 18, 14) } },
      fill('sea', 'water', [above], SEA),
      fill('runway', 'aeroway', [not('class', 'aerodrome')], '#e4e2ec'),
      { id: 'rail', type: 'line', source: 'streets', 'source-layer': 'transportation', minzoom: 12.5, filter: ['all', line, above, is('class', 'transit', 'rail')], paint: { 'line-color': '#d4cbe4', 'line-width': wide(12.5, 0.8, 15, 2.2, 18, 9) } },
      ...road('lane', [is('class', 'service', 'track'), not('service', 'parking_aisle', 'driveway')], wide(14.4, 0.6, 15, 1, 17, 4.6, 19, 17), '#ffffff', null, 14.4),
      ...road('street', [is('class', 'minor', 'tertiary'), ['!', ramp]], wide(12, 0.4, 13, 0.7, 15, 3, 17, 12, 19, 44), '#ffffff', '#ddd5ec', 12.4),
      ...road('ramp', [is('class', 'motorway', 'trunk', 'primary', 'secondary', 'tertiary'), ramp], wide(12, 0.5, 13, 0.8, 15, 3.2, 17, 12, 19, 42), '#ffe9cf', '#ecd2b4', 12.4),
      ...road('main', [is('class', 'primary', 'secondary'), ['!', ramp]], wide(8, 0.3, 10, 0.8, 12, 1.5, 13, 2, 15, 5.6, 17, 19, 19, 66), ['interpolate', ['linear'], ['zoom'], 13, '#ffffff', 14.4, '#fff7ea'], '#e6d6c4', 8),
      ...road('fast', [is('class', 'motorway', 'trunk'), ['!', ramp]], wide(6, 0.6, 9, 1, 12, 2.4, 13, 3, 15, 7, 17, 22, 19, 74), '#ffcf98', '#eab57a', 6),
      { id: 'here-ring', type: 'circle', source: 'here', paint: { 'circle-pitch-alignment': 'map', 'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 12, 10, 16, 46, 18, 150], 'circle-color': '#8b2fc9', 'circle-opacity': 0.1, 'circle-stroke-color': '#8b2fc9', 'circle-stroke-opacity': 0.34, 'circle-stroke-width': 1.4 } },
      {
        id: 'buildings', type: 'fill-extrusion', source: 'streets', 'source-layer': 'building', minzoom: 13.8, filter: ['!', ['has', 'hide_3d']],
        paint: {
          // Painted blocks, in the pastels of the game's shophouses. The tiles don't say what a building is, but its
          // height tells: from eight storeys up it is mostly homes; and blocks of one height, built together,
          // wear one colour. What is low stays pale.
          'fill-extrusion-color': ['case', ['>=', ['coalesce', ['get', 'render_height'], 0], 27],
            ['match', ['%', ['get', 'render_height'], 6], 0, '#ffe3d3', 1, '#ffdfe9', 2, '#e9e1ff', 3, '#d8ebff', 4, '#d9f4ea', '#fff0cf'],
            ['match', ['%', ['coalesce', ['get', 'render_height'], 0], 4], 0, '#f7f4fc', 1, '#fbf6f1', 2, '#f3f3fb', '#f6f7f4']],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13.8, 0, 14.8, ['coalesce', ['get', 'render_height'], 5]],
          'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 13.8, 0, 14.8, ['coalesce', ['get', 'render_min_height'], 0]],
          'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true,
        },
      },
      { id: 'trees', type: 'fill-extrusion', source: 'trees', minzoom: 14.6, paint: { 'fill-extrusion-color': ['match', ['get', 's'], 0, '#8fd47f', 1, '#7cc96f', '#a3dd8c'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-vertical-gradient': true } },

      place('villages', ['village', 'quarter'], 12.6, 15, 12),
      place('towns', ['suburb', 'town'], 9, 14.8, ['interpolate', ['linear'], ['zoom'], 10, 11, 14, 13.5]),
      place('cities', ['city'], 4, 11.4, ['interpolate', ['linear'], ['zoom'], 4, 13, 11, 18]),
      { id: 'road-names', type: 'symbol', source: 'streets', 'source-layer': 'transportation_name', minzoom: 14.6, filter: ['all', line, is('class', 'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor')], layout: { 'symbol-placement': 'line', 'symbol-spacing': 340, 'text-field': NAME, 'text-font': FONT.text, 'text-size': ['interpolate', ['linear'], ['zoom'], 14.6, 9.5, 17, 12], 'text-max-angle': 32, 'text-pitch-alignment': 'viewport' }, paint: { 'text-color': '#7a7291', ...HALO } },
      { id: 'blocks', type: 'symbol', source: 'streets', 'source-layer': 'housenumber', minzoom: 16.7, layout: { 'text-field': ['get', 'housenumber'], 'text-font': FONT.bold, 'text-size': 10.5, 'text-padding': 14 }, paint: { 'text-color': '#9a90b4', 'text-halo-color': 'rgba(255,255,255,.85)', 'text-halo-width': 1.2 } },
      { id: 'park-names', type: 'symbol', source: 'streets', 'source-layer': 'poi', minzoom: 14, filter: ['all', point, is('class', 'park'), ['has', 'name']], layout: { 'icon-image': 'park', 'icon-size': 0.86, 'text-field': NAME, 'text-font': FONT.bold, 'text-size': 11.5, 'text-anchor': 'top', 'text-offset': [0, 0.95], 'text-max-width': 8, 'text-optional': true, 'symbol-sort-key': 30 }, paint: { 'text-color': '#2f7d32', ...HALO } },
      { id: 'reserve-names', type: 'symbol', source: 'streets', 'source-layer': 'park', minzoom: 11, filter: ['all', point, ['has', 'name']], layout: { 'icon-image': 'park', 'icon-size': 0.86, 'text-field': NAME, 'text-font': FONT.bold, 'text-size': 11.5, 'text-anchor': 'top', 'text-offset': [0, 0.95], 'text-max-width': 8, 'text-optional': true, 'symbol-sort-key': 30 }, paint: { 'text-color': '#2f7d32', ...HALO } },
      { id: 'stations', type: 'symbol', source: 'streets', 'source-layer': 'poi', minzoom: 11.6, filter: ['all', point, is('class', 'railway'), not('subclass', 'tram_stop'), ['has', 'name'], not('name', ...NOT_OPEN)], layout: { 'icon-image': stationIcon, 'icon-size': ['interpolate', ['linear'], ['zoom'], 11.6, 0.66, 15, 1], 'text-field': ['step', ['zoom'], '', 13.2, stationName(language)], 'text-font': FONT.bold, 'text-size': 11.5, 'text-anchor': 'top', 'text-offset': [0, 0.85], 'text-optional': true, 'symbol-sort-key': 20 }, paint: { 'text-color': '#3f3657', ...HALO } },

      // (names lie under the pins: the pins are placed first, so no name runs under another shop's pin)
      { id: 'shop-names', type: 'symbol', source: 'shops', filter: ['all', ['!', ['has', 'point_count']], ['!=', ['get', 'side'], 'none']], layout: {
        'symbol-sort-key': ['get', 'rank'], 'text-field': ['format', ['get', 'name'], { 'text-font': ['literal', FONT.bold] }, '\n', {}, ['get', 'line'], { 'font-scale': 0.84, 'text-font': ['literal', FONT.text] }],
        'text-font': FONT.bold, 'text-size': 13, 'text-line-height': 1.22, 'text-max-width': ['get', 'wide'], 'text-padding': 1, // (14 em, or no limit where both lines are shorter)
        // (side: where HomeMap.js found room for it, as far from the pin as it says there)
        'text-anchor': ['get', 'side'], 'text-justify': ['match', ['get', 'side'], ['left', 'right'], ['get', 'side'], 'center'],
        'text-offset': ['match', ['get', 'side'], 'right', ['literal', [-(PIN + 5.5) / 13, 0]], 'top', ['literal', [0, (PIN + 6.5) / 13]], 'bottom', ['literal', [0, -(PIN + 6.5) / 13]], ['literal', [(PIN + 5.5) / 13, 0]]] },
        paint: { 'text-color': ['match', ['get', 'type'], 'merchant', INK.merchant, INK.home], ...HALO, 'text-halo-width': 1.9 } },
      { id: 'here-dot', type: 'circle', source: 'here', maxzoom: FAR_OUT, paint: { 'circle-radius': 6, 'circle-color': '#7c3aed', 'circle-stroke-width': 2.5, 'circle-stroke-color': '#ffffff', 'circle-pitch-alignment': 'viewport' } },
      { id: 'groups', type: 'symbol', source: 'shops', filter: ['has', 'point_count'], layout: { 'icon-image': 'group', 'icon-allow-overlap': true, 'text-field': ['get', 'point_count_abbreviated'], 'text-font': FONT.heavy, 'text-size': 15, 'text-allow-overlap': true }, paint: { 'text-color': '#ffffff' } },
      { id: 'shops', type: 'symbol', source: 'shops', filter: ['!', ['has', 'point_count']], layout: { 'icon-image': ['get', 'pin'], 'icon-allow-overlap': true, 'icon-anchor': 'center', 'icon-padding': 0, 'symbol-sort-key': ['get', 'rank'] } },
      { id: 'chosen', type: 'symbol', source: 'chosen', layout: { 'icon-image': ['concat', ['get', 'pin'], '-on'], 'icon-allow-overlap': true, 'icon-anchor': 'bottom', 'icon-offset': [0, 4], 'text-field': ['get', 'name'], 'text-font': FONT.heavy, 'text-size': 14, 'text-anchor': 'top', 'text-offset': [0, 0.5], 'text-allow-overlap': true }, paint: { 'text-color': ['match', ['get', 'type'], 'merchant', INK.merchant, INK.home], ...HALO, 'text-halo-width': 2 } },
      // (the person's marker is not the map's own: an empty picture its size keeps names from running under it)
      { id: 'here-room', type: 'symbol', source: 'here', layout: { 'icon-image': 'room', 'icon-allow-overlap': true, 'icon-padding': 0, 'icon-offset': ['step', ['zoom'], ['literal', [0, -44]], FAR_OUT, ['literal', [0, 0]]] } },
    ],
  };
}
