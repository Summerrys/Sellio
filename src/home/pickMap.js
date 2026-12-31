// The map for saying where a shop is (PlacePicker.jsx): Home's own streets seen straight from above, so a door can
// be told from the one next to it. The place is the middle of what the page leaves free, where the page has its pin.
// A tap goes there, and closer; so do an address that was found and the phone's own place.
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { drawPictures } from './pins';
import { homeStyle, TINT } from './mapStyle';
import { areaName, spotName } from './names';

// close: as near as it goes by itself. enough: from here a place can be told, so it can be saved. rough: an answer that
// may be off by more metres than this brings it only part of the way.
export const DOOR = { close: 17.6, enough: 15.4, rough: 120 };
// (a tap brings it about ten times closer: from a whole island to a door in three)
const TAP = 3.4;

/**
 * start: { at: [lng, lat], zoom }. padding: what the page covers. onMoving(byHand): the map moves under the pin.
 * onPlace({ at, area, number, road, near }): it has stopped here; near: close enough, with the streets drawn, to say
 * this is the place. onFail(): no streets.
 */
export function createPickMap(host, { start, padding = {}, language = 'en', tiles, reduceMotion = false, words = {}, ...on }) {
  const box = document.createElement('div'); box.className = 'hm-map-box'; host.appendChild(box);
  const { close, enough, rough } = DOOR;
  const map = new maplibregl.Map({
    container: box, style: homeStyle({ tiles, language }), center: start.at, zoom: start.zoom, pitch: 0, bearing: 0, minZoom: 4, maxZoom: 19.4, dragRotate: false, touchPitch: false, pitchWithRotate: false, doubleClickZoom: false, renderWorldCopies: false, attributionControl: false,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2), fadeDuration: 160, canvasContextAttributes: { antialias: true },
    zoomLevelsToOverscale: undefined, // (close in, the streets come in whole tiles, so the neighbourhood's name in them is still there to read: names.js)
  });
  map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation();
  map.getCanvas().setAttribute('aria-label', words.map || 'Map');
  const pad = { top: 0, right: 0, bottom: 0, left: 0, ...padding }; map.setPadding(pad);
  drawPictures(map, TINT);

  let gone = false, streets = false, going = false;
  const centre = () => map.getCenter().toArray();
  const say = () => {
    if (gone) return;
    const at = centre();
    on.onPlace?.({ at, area: streets ? areaName(map, at, language) : null, ...(streets ? spotName(map, at, language) : { number: null, road: null }), near: streets && map.getZoom() >= enough });
  };
  // (flown to before any street is there, it would pass over nothing, and miss the neighbourhoods' names, which are read
  // from higher up: so the first flight waits for them, a moment at most)
  let ready = false, first = null;
  const drawn = new Promise((done) => { map.once('idle', done); setTimeout(done, 1500); }).then(() => { ready = true; });
  const go = (to, zoom, duration) => {
    first = null; map.stop();
    const next = { center: to, zoom, padding: { ...pad } };
    if (reduceMotion) { on.onMoving?.(false); map.jumpTo(next); return; }
    going = true; map.flyTo({ ...next, duration, essential: true });
  };
  map.on('movestart', (e) => { if (e.originalEvent) first = null; if (e.originalEvent || going) on.onMoving?.(!!e.originalEvent); }); // (not when only what the page covers has changed)
  map.on('moveend', () => { if (going) { going = false; map.setPadding({ ...pad }); } say(); });
  map.on('click', (e) => { const zoom = map.getZoom(); on.onMoving?.(true); go(e.lngLat.toArray(), zoom >= close - 0.6 ? zoom : Math.min(zoom + TAP, zoom >= enough ? close : enough + 0.9), 760); });
  map.on('sourcedata', (e) => { if (e.sourceId === 'streets' && e.tile) streets = true; });
  map.on('error', (e) => { if (e.sourceId === 'streets' && !e.tile) on.onFail?.(); });
  map.on('idle', () => { if (streets) say(); });
  return {
    map, centre,
    // (setting it stops a move, so during one it waits for the end)
    setPadding(next) { Object.assign(pad, next); if (!going) map.setPadding({ ...pad }); },
    /** To a place, near enough to tell one door from the next; not so near when it may be off by many metres. Settles once
     *  it is on its way. */
    async go(to, within = 0) {
      const fly = () => go(to, within > rough ? enough - 0.9 : close, 1300);
      if (!ready) { first = fly; await drawn; if (gone || first !== fly) return; }
      fly();
    },
    destroy() { gone = true; map.remove(); box.remove(); },
  };
}
