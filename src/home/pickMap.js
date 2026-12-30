// The map for saying where a shop is (PlacePicker.jsx): Home's own streets seen straight from above, so a door can
// be told from the one next to it. The place is the middle of what the page leaves free. A tap goes there, and
// closer; so does the phone's own place.
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { mapPicture } from './pins';
import { EMPTY, homeStyle, TINT } from './mapStyle';
import { areaName, spotName } from './names';

// A home seller is shown by area: the middle of a square of 0.005 degrees (about 550 m). The database rounds
// the same way (app.place_square), so what they see here is what shoppers get.
const STEP = 0.005, middle = (v) => +((Math.floor(v / STEP) + 0.5) * STEP).toFixed(4);
export const squareOf = ([lng, lat]) => [middle(lng), middle(lat)];
const outline = ([x, y]) => { const h = STEP / 2; return [[[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h], [x - h, y - h]]]; };

// close: as near as it goes by itself. enough: from here a place can be told, so it can be saved.
export const DOOR = { close: 17.6, enough: 15.4 }, AREA = { close: 14.7, enough: 13.4 };
// (a tap brings it about ten times closer: from a whole island to a door in three)
const TAP = 3.4;

/**
 * start: { at: [lng, lat], zoom }. area: a home seller's square instead of a point. shop: { name, icon }. padding:
 * what the page covers. onMoving(): the map moves under the pin. onPlace({ at, area, number, road, near }): it has
 * stopped here; near: close enough, with the streets drawn, to say this is the place. onFail(): no streets.
 */
export function createPickMap(host, { start, area = false, shop, padding = {}, language = 'en', tiles, reduceMotion = false, words = {}, ...on }) {
  const box = document.createElement('div'); box.className = 'hm-map-box'; host.appendChild(box);
  const { close, enough } = area ? AREA : DOOR;
  const style = homeStyle({ tiles, language });
  style.sources.square = { type: 'geojson', data: EMPTY };
  style.layers.splice(style.layers.findIndex((l) => l.id === 'villages'), 0, // (under the names)
    { id: 'square', type: 'fill', source: 'square', paint: { 'fill-color': TINT.home[1], 'fill-opacity': 0.16 } },
    { id: 'square-edge', type: 'line', source: 'square', layout: { 'line-join': 'round' }, paint: { 'line-color': TINT.home[1], 'line-width': 2.5, 'line-opacity': 0.85 } });
  const map = new maplibregl.Map({
    container: box, style, center: start.at, zoom: start.zoom, pitch: 0, bearing: 0, minZoom: 4, maxZoom: 19.4, dragRotate: false, touchPitch: false, pitchWithRotate: false, doubleClickZoom: false, renderWorldCopies: false, attributionControl: false,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2), fadeDuration: 160, canvasContextAttributes: { antialias: true },
  });
  map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation();
  map.getCanvas().setAttribute('aria-label', words.map || 'Map');
  const pad = { top: 0, right: 0, bottom: 0, left: 0, ...padding }; map.setPadding(pad);
  map.setMissingStyleImageResolver((id) => {
    const made = mapPicture(id, TINT);
    if (made && !map.hasImage(id)) map.addImage(id, made.image, { pixelRatio: made.ratio });
  });

  let gone = false, streets = false, drawn = null, going = false;
  const centre = () => map.getCenter().toArray();
  // the square under the middle, and in it the pin as shoppers will see it (over a whole country there is none)
  const draw = () => {
    if (!area || !map.getSource('square')) return;
    const near = map.getZoom() > enough - 1, c = squareOf(centre()), key = near ? c.join() : '';
    if (key === drawn) return;
    drawn = key;
    map.getSource('square').setData(near ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: outline(c) } } : EMPTY);
    map.getSource('chosen').setData(near ? { type: 'Feature', properties: { name: shop.name, type: 'home', pin: `pin-home-${shop.icon}` }, geometry: { type: 'Point', coordinates: c } } : EMPTY);
  };
  const say = () => {
    if (gone) return;
    const c = centre(), at = area ? squareOf(c) : c, named = streets ? areaName(map, c, language) : null;
    on.onPlace?.({ at, area: named, ...(area || !streets ? { number: null, road: null } : spotName(map, c, language)), near: streets && map.getZoom() >= enough });
  };
  const go = (to, zoom, duration) => {
    map.stop();
    const next = { center: to, zoom, padding: { ...pad } };
    if (reduceMotion) { on.onMoving?.(); map.jumpTo(next); return; }
    going = true; map.flyTo({ ...next, duration, essential: true });
  };
  map.on('style.load', draw); map.on('move', draw);
  map.on('movestart', (e) => { if (e.originalEvent || going) on.onMoving?.(); }); // (not when only what the page covers has changed)
  map.on('moveend', () => { if (going) { going = false; map.setPadding({ ...pad }); } say(); });
  map.on('click', (e) => { const zoom = map.getZoom(); go(e.lngLat.toArray(), zoom >= close - 0.6 ? zoom : Math.min(zoom + TAP, zoom >= enough || area ? close : enough + 0.9), 760); });
  map.on('sourcedata', (e) => { if (e.sourceId === 'streets' && e.tile) streets = true; });
  map.on('error', (e) => { if (e.sourceId === 'streets' && !e.tile) on.onFail?.(); });
  map.on('idle', () => { if (streets) say(); });
  map.once('load', draw);
  return {
    map,
    // (setting it stops a move, so during one it waits for the end)
    setPadding(next) { Object.assign(pad, next); if (!going) map.setPadding({ ...pad }); },
    /** To a place, near enough to tell one door from the next; not so near when it is only known within so many metres. */
    go: (to, within = 0) => go(to, within > (area ? 500 : 120) ? enough - 0.9 : close, 1300),
    destroy() { gone = true; map.remove(); box.remove(); },
  };
}
