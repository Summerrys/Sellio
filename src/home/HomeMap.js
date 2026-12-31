// Home's map: the real streets round the person, in 3D, with the shops near them. MapLibre draws it (free,
// open source); how it looks is in mapStyle.js. Nothing here knows about the page round it: it is given shops
// and a place, and says what was tapped.
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { drawPictures, pinName } from './pins';
import { EMPTY, FAR_OUT, GROUP, homeStyle, PIN, TINT } from './mapStyle';
import { plant } from './trees';
import { metres } from './geo';
import { areaName } from './names';
import { parkMap, takeMap } from './keep';

export const PITCH = 57, BEARING = 18;
// where to look before anyone's place or shop is known: the middle of town, where the blocks stand tall
const TOWN = { Singapore: [103.8541, 1.2866], Malaysia: [101.7118, 3.1545], Indonesia: [106.823, -6.1935], Philippines: [121.0244, 14.5547], Vietnam: [106.703, 10.776] }, TOWN_ZOOM = 15.1;
const rad = Math.PI / 180;


// The person: their hero's face in a white ring, with a point to the way they face (when the phone knows).
function youMarker(face, label) {
  const el = document.createElement('div'); el.className = 'hm-you'; el.setAttribute('role', 'img'); el.setAttribute('aria-label', label);
  el.innerHTML = '<svg class="hm-you-point" viewBox="0 0 72 72" aria-hidden="true"><path class="ring" d="M36 1.5 47.5 16.7A22.5 22.5 0 1 1 24.500 16.700Z" fill="#fff"/><circle cx="36" cy="36" r="22.500" fill="#fff"/><path class="tip" d="M36 6.500 41.600 14h-11.200Z" fill="url(#hm-p)"/><defs><linearGradient id="hm-p" x1="0" x2="1"><stop stop-color="#3b82f6"/><stop offset="1" stop-color="#9333ea"/></linearGradient></defs></svg><span class="hm-you-face"></span>';
  const set = (src) => { const f = el.querySelector('.hm-you-face'); f.style.backgroundImage = src ? `url(${src})` : ''; f.classList.toggle('none', !src); };
  set(face); return { el, point: el.querySelector('svg'), set, aim: (on) => el.classList.toggle('aimless', !on) };
}

/**
 * host: the box it fills. you: [lng, lat] or null. padding: what the page covers ({ top, bottom, left, right },
 * px). onShop(shop|null): a pin was tapped, or the open ground. onReady: the streets are drawn. onFail: they
 * can't be had (no connection). onPlace(name): what the neighbourhood round the person is called. start: where to
 * open ({ center, zoom }) when their place isn't known; without it, the middle of town.
 */
export function createHomeMap(host, { you = null, heading = null, country = null, start = null, shops = [], padding = {}, language = 'en', words = {}, tiles, reduceMotion = false, face = null, view = {}, ...events }) {
  const on = events; // onShop, onReady, onFail, onMoved, onHand, onPlace: replaced when another page takes the map over
  const box = document.createElement('div'); box.className = 'hm-map-box'; host.appendChild(box);
  const centre = start?.center || TOWN[country] || TOWN.Singapore, zoom = start?.zoom || TOWN_ZOOM;
  const map = new maplibregl.Map({
    container: box, style: homeStyle({ tiles, language }), center: you || centre, zoom: you ? 16.1 : zoom, pitch: PITCH, bearing: BEARING, minZoom: 3.4, maxZoom: 19, maxPitch: 72, renderWorldCopies: false,
    attributionControl: false, pixelRatio: Math.min(window.devicePixelRatio || 1, 2), dragRotate: true, touchPitch: true, fadeDuration: 180, maxTileCacheSize: 60, canvasContextAttributes: { antialias: true, powerPreference: 'high-performance' }, ...view,
  });
  map.getCanvas().setAttribute('aria-label', words.map || 'Map');
  // what the page covers, and what it has over the map (buttons: [left, top, right, bottom] each, px): no name goes under it
  const pad = { top: 0, right: 0, bottom: 0, left: 0 }; let buttons = [];
  const take = ({ keep, ...sides }) => { if (keep) buttons = keep; Object.assign(pad, sides); }; take(padding); map.setPadding({ ...pad });
  let list = shops, chosen = null, gone = false, here = you, way = heading, ready = false, streets = false;
  const mark = youMarker(face, words.you || 'You are here'), marker = new maplibregl.Marker({ element: mark.el, anchor: 'center' });
  // (the point follows the streets as the map turns and tilts)
  const turn = () => { if (!here || way == null) return; const a = map.project(here), b = map.project([here[0] + Math.sin(way * rad) * 2e-4, here[1] + Math.cos(way * rad) * 2e-4]); mark.point.style.transform = `rotate(${Math.round(Math.atan2(b.x - a.x, a.y - b.y) / rad)}deg)`; };
  map.on('move', turn);
  const rise = () => mark.el.classList.toggle('over', map.getZoom() < FAR_OUT); map.on('zoom', rise); rise();
  function stand() { mark.aim(way != null); if (here) { marker.setLngLat(here).addTo(map); turn(); } else marker.remove(); map.getSource('here')?.setData(here ? { type: 'Point', coordinates: here } : EMPTY); }

  drawPictures(map, TINT);

  /* the shops */
  // Where a place is on the screen; once a move has begun, where it will be at its end (aim): the names take their
  // sides for that view before it starts, so none jumps when it is over.
  let aim = null;
  const lens = () => { const W = box.clientWidth, H = box.clientHeight; return { W, H, tilt: (aim?.pitch ?? map.getPitch()) * rad, eye: H / 2 / Math.tan((map.getVerticalFieldOfView() * rad) / 2), midX: pad.left + (W - pad.left - pad.right) / 2, midY: pad.top + (H - pad.top - pad.bottom) / 2 }; };
  const spot = (at) => {
    if (!aim) return map.project(at);
    const to = (p) => maplibregl.MercatorCoordinate.fromLngLat(p), c = to(aim.center), p = to(at), size = 512 * 2 ** (aim.zoom ?? map.getZoom()), turned = aim.bearing * rad, { tilt, eye, midX, midY } = lens();
    const east = (p.x - c.x) * size, north = (c.y - p.y) * size, x = east * Math.cos(turned) - north * Math.sin(turned), y = east * Math.sin(turned) + north * Math.cos(turned), k = eye / Math.max(eye * 0.1, eye + y * Math.sin(tilt));
    return { x: midX + x * k, y: midY - y * Math.cos(tilt) * k };
  };
  // A shop's name goes beside its pin, else under or over it: where it is whole on the screen and clear of the
  // person's marker, the other pins and the names before it (the nearest shops come first). With no such place, the
  // pin goes without its name until the map moves.
  const pen = document.createElement('canvas').getContext('2d'), sizes = new Map();
  const size = (s) => {
    const key = `${s.name}\n${s.line}`;
    if (!sizes.has(key)) { const long = (text, font) => { pen.font = font; return pen.measureText(text || '').width; }, a = long(s.name, '600 13px Inter, sans-serif'), b = long(s.line, '500 11px Inter, sans-serif'); const lines = Math.ceil(a / 182) + Math.ceil(b / 182); sizes.set(key, { w: Math.min(182, Math.max(a, b)), h: 16 * Math.ceil(a / 182) + 14 * Math.ceil(b / 182), lines }); }
    return sizes.get(key);
  };
  const off = (px) => (px > 0 ? 12 + px : 0); // (what the screen's edge would cut off it, or the page covers)
  const cut = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  function sidesFor(rows) {
    const { W, H, tilt, eye, midY } = lens(), left = pad.left + 6, right = W - pad.right - 6, high = pad.top - 6, low = H - pad.bottom + 6, points = rows.map((r) => spot(r.at)), names = [];
    // (on a tilted map the nearer pins and names are drawn larger, the farther ones smaller: MapLibre goes half as far as the streets)
    const grown = points.map((p) => 0.5 + 0.5 * Math.max(0.2, 1 + ((p.y - midY) * Math.tan(tilt)) / eye));
    // (shops this close together are one circle with a number, without names: they take no room for theirs)
    const level = Math.floor(aim?.zoom ?? map.getZoom()), world = rows.map((r) => maplibregl.MercatorCoordinate.fromLngLat(r.at)), within = level <= GROUP.to ? GROUP.radius / (512 * 2 ** level) : -1;
    const grouped = (i) => world.some((p, j) => j !== i && Math.hypot(p.x - world[i].x, p.y - world[i].y) <= within);
    const pins_ = points.map((p, i) => { const half = (PIN + 1.5) * grown[i]; return [p.x - half, p.y - half, p.x + half, p.y + half]; }), me = here && spot(here), up = (aim?.zoom ?? map.getZoom()) < FAR_OUT ? 44 : 0, mine = me && [me.x - 25, me.y - up - 25, me.x + 25, me.y - up + 25];
    return rows.map((r, i) => {
      const { x, y } = points[i], first = x > (left + right) / 2 ? 'right' : 'left';
      if (x < left - 40 || x > right + 40 || y < -40 || y > H + 40 || grouped(i)) return first;
      const k = grown[i], w = size(r).w * k, h = size(r).h * k, beside = (PIN + 5.5) * k, over = (PIN + 6.5) * k; // (from the pin's middle to its name, as in mapStyle.js)
      const at = { left: [x + beside, y - h / 2, x + beside + w, y + h / 2], right: [x - beside - w, y - h / 2, x - beside, y + h / 2], top: [x - w / 2, y + over, x + w / 2, y + over + h], bottom: [x - w / 2, y - over - h, x + w / 2, y - over] };
      const cost = (b) => (mine && cut(b, mine) ? 200 : 0) + off(Math.max(left - b[0], b[2] - right, high - b[1], b[3] - low)) + buttons.reduce((n, p) => n + (cut(b, p) ? 60 : 0), 0) + pins_.reduce((n, p, j) => n + (j !== i && cut(b, p) ? 40 : 0), 0) + names.reduce((n, p) => n + (cut(b, p) ? 50 : 0), 0);
      const best = [first, first === 'left' ? 'right' : 'left', 'top', 'bottom'].map((side, n) => ({ side, cost: cost(at[side]) + n })).sort((a, b) => a.cost - b.cost)[0];
      if (best.cost >= 40) return 'none';
      names.push(at[best.side]);
      return best.side;
    });
  }
  // Shops at one spot (home sellers of one area, two stalls under a block) stand in a ring round it, 26 m wide.
  let spots = new Map();
  function spread() {
    const by = new Map(); spots = new Map();
    for (const s of list) if (s.at) { const k = s.at.map((v) => v.toFixed(4)).join(); if (!by.has(k)) by.set(k, []); by.get(k).push(s); }
    for (const group of by.values()) group.forEach((s, i) => { const a = (i / group.length) * Math.PI * 2 + 0.6, r = group.length > 1 ? 26 + group.length * 3 : 0; spots.set(s.id, r ? [s.at[0] + (Math.cos(a) * r) / (111320 * Math.cos(s.at[1] * rad)), s.at[1] + (Math.sin(a) * r) / 110574] : s.at); });
  }
  const spotOf = (s) => spots.get(s.id) || s.at;
  const features = () => {
    const rows = list.filter((s) => s.at && s.id !== chosen?.id).map((s) => ({ id: s.id, name: s.name, line: s.line, type: s.type, pin: pinName(s), at: spotOf(s) })), side = sidesFor(rows);
    return { type: 'FeatureCollection', features: rows.map((r, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: r.at }, properties: { id: r.id, name: r.name, line: r.line, type: r.type, pin: r.pin, rank: i, side: side[i], wide: size(r).lines > 2 ? 14 : 40 } })) };
  };
  let sides = '';
  function draw() {
    if (gone || !map.getSource('shops')) return;
    const now = features(); sides = now.features.map((f) => f.properties.side[0]).join('');
    map.getSource('shops').setData(now);
    map.getSource('chosen').setData(chosen?.at ? { type: 'Feature', geometry: { type: 'Point', coordinates: spotOf(chosen) }, properties: { name: chosen.name, type: chosen.type, pin: pinName(chosen) } } : EMPTY);
  }
  // the closest zoom that still shows the second nearest shop, within reason
  function near() {
    const away = list.filter((s) => s.at).map((s) => metres(here, s.at)).sort((a, b) => a - b), reach = Math.max(170, Math.min(520, away[1] ?? away[0] ?? 260)), room = Math.min(box.clientWidth - pad.left - pad.right, box.clientHeight - pad.top - pad.bottom) * 0.4;
    return Math.max(15.1, Math.min(16.5, Math.log2((78271.5 * Math.cos(here[1] * rad) * room) / reach)));
  }
  spread();
  // (it opens a little higher and comes down to the person: the blocks rise on the way)
  if (!reduceMotion) map.jumpTo({ zoom: (you ? near() : zoom) - 0.85, pitch: 36, bearing: BEARING - 16, padding: { ...pad } });

  /* the streets coming in */
  map.on('style.load', () => { stand(); draw(); });
  // (streets: some of them have come; without any, a map that says it has loaded is an empty one)
  let shut = false;
  const begin = () => { if (ready || shut || gone) return; ready = true; clearTimeout(late); on.onReady?.(); };
  const fail = () => { if (ready || shut || gone) return; shut = true; clearTimeout(late); on.onFail?.(); };
  const settled = () => (streets ? begin() : fail());
  const late = setTimeout(settled, 12000);
  map.on('sourcedata', (e) => { if (e.sourceId === 'streets' && e.tile && e.coord !== undefined) streets = true; });
  map.on('error', (e) => { if (e.sourceId === 'streets' && !e.tile) fail(); });
  map.once('load', () => { draw(); settled(); });

  /* what the tiles don't have: trees, and the name of the neighbourhood */
  let planted = null, named = null;
  const shapes = (layer, filter) => map.querySourceFeatures('streets', { sourceLayer: layer, filter });
  const settle = () => {
    if (gone || !streets || box.style.visibility === 'hidden' || !box.isConnected) return;
    const zoomNow = map.getZoom(), middleNow = map.getCenter().toArray();
    if (zoomNow >= 14.8 && !(planted && metres(planted, middleNow) < 230)) {
      planted = middleNow;
      const half = { motorway: 13, trunk: 13, primary: 10, secondary: 9, tertiary: 6.5, minor: 5, service: 3 };
      try {
        map.getSource('trees')?.setData(plant({
          at: middleNow,
          greens: shapes('landcover', ['match', ['get', 'class'], ['grass', 'wood'], true, false]).map((f) => ({ geometry: f.geometry, dense: f.properties.class === 'wood' || /park|garden|recreation|golf/.test(f.properties.subclass || '') })),
          buildings: shapes('building'),
          streets: shapes('transportation', ['all', ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false], ['match', ['get', 'class'], Object.keys(half), true, false], ['!=', ['get', 'brunnel'], 'tunnel']]).map((f) => ({ geometry: f.geometry, half: half[f.properties.class], row: !f.properties.ramp && /primary|secondary|tertiary|minor/.test(f.properties.class) })),
        }));
      } catch (e) { console.warn('The map has no trees:', e); }
    }
    if (here && on.onPlace && !(named && metres(named, here) < 400) && zoomNow >= 13.5) {
      const name = areaName(map, here, language);
      if (name) { named = here; on.onPlace(name); }
    }
  };
  map.on('idle', settle);

  /* hands */
  map.on('click', (e) => {
    const area = [[e.point.x - 14, e.point.y - 14], [e.point.x + 14, e.point.y + 14]];
    const hit = map.queryRenderedFeatures(area, { layers: ['chosen', 'shops', 'groups', 'shop-names'].filter((id) => map.getLayer(id)) })[0];
    if (hit?.layer.id === 'groups') { framed = null; map.getSource('shops').getClusterExpansionZoom(hit.properties.cluster_id).then((z) => map.easeTo({ center: hit.geometry.coordinates, zoom: Math.min(z + 0.4, 17), duration: 600 })); return; }
    if (hit?.layer.id === 'chosen') return;
    on.onShop?.(hit ? list.find((s) => s.id === hit.properties.id) || null : null);
  });
  map.on('dragstart', (e) => { if (e.originalEvent) on.onHand?.(); });
  let framed = null; // the places the view was fitted to, until something else moves it: { places, closest, alone }
  map.on('movestart', (e) => { if (e.originalEvent) framed = null; });
  map.on('moveend', () => { aim = null; if (!gone && features().features.map((f) => f.properties.side[0]).join('') !== sides) draw(); });
  map.on('moveend', () => on.onMoved?.({ bearing: map.getBearing(), pitch: map.getPitch(), zoom: map.getZoom(), center: map.getCenter().toArray() }));

  const ease = (o) => (reduceMotion ? map.jumpTo(o) : map.easeTo({ essential: true, ...o }));
  // (a move still going is over first: what it leaves at its end is not for the one that begins. To another land it is
  // there at once and only comes down to it: nobody sees anything of the way)
  const LAND = 400000;
  const go = (to, o, fitted = null) => {
    map.stop(); framed = fitted;
    if (!reduceMotion && metres(map.getCenter().toArray(), to.center) > LAND) map.jumpTo({ ...to, zoom: to.zoom - 0.85, padding: { ...pad } });
    aim = to; draw(); ease({ ...to, ...o });
  };
  const handle = {
    map, language,
    get ready() { return ready; },
    setShops(next) { list = next; spread(); draw(); },
    /** The chosen shop: a bigger pin, and the view comes to it. */
    choose(shop, { move = true } = {}) { chosen = shop; const at = shop?.at && spotOf(shop); if (at && move) go({ center: at, zoom: Math.max(map.getZoom(), 16.6), pitch: PITCH, bearing: map.getBearing() }, { padding: { ...pad }, duration: 750 }); else draw(); },
    /** What the page covers from now on; the next move takes it into account. */
    cover(next) { take(next); },
    setPadding(next, duration = 320) {
      take(next);
      if (framed) handle[framed.alone ? 'show' : 'fit'](framed.places, duration, framed.closest); // (all of them stay in view)
      else if (duration) ease({ padding: { ...pad }, duration }); else map.setPadding({ ...pad });
    },
    /** Where the person is now ([lng, lat], or null when that isn't known), and which way they face, if known. */
    setYou(at, dir = null) { here = at; way = dir; stand(); },
    setFace(src) { mark.set(src); },
    /** Over the person, near enough to see the streets and wide enough for the nearest shops. */
    home(duration = 900, more = {}) { if (here) go({ center: here, zoom: near(), pitch: PITCH, bearing: BEARING }, { padding: { ...pad }, duration, ...more }); },
    /** The middle of a country's town, before there is anything to show in it. */
    town(name, duration = 1200) { this.view({ center: TOWN[name] || TOWN.Singapore, zoom: TOWN_ZOOM }, duration); },
    view({ center, zoom }, duration = 1200) { go({ center, zoom, pitch: PITCH, bearing: BEARING }, { padding: { ...pad }, duration }); },
    flat(flat) { ease({ pitch: flat ? 0 : PITCH, duration: 600 }); },
    /** These places alone, wherever the person is. */
    show(places, duration, closest = 13.2) { const was = here; here = null; this.fit(places, duration, closest); here = was; },
    /** The person and these places, all in view: inside what is free now, with room for their pins and names. */
    fit(places, duration = 1100, closest = 16.2) {
      const from = here || places[0], free = { w: box.clientWidth - pad.left - pad.right - 126, h: box.clientHeight - pad.top - pad.bottom - 84 }; if (!from || free.w <= 0 || free.h <= 0) return;
      const at = [from, ...places].map((p) => maplibregl.MercatorCoordinate.fromLngLat(p)), side = (k) => [Math.min(...at.map((p) => p[k])), Math.max(...at.map((p) => p[k]))], [west, east] = side('x'), [north, south] = side('y');
      const zoom = Math.max(map.getMinZoom(), Math.min(closest, Math.log2(Math.min(free.w / (east - west), free.h / (south - north)) / 512))), size = 512 * 2 ** zoom;
      const center = new maplibregl.MercatorCoordinate((west + east) / 2 + 7 / size, (north + south) / 2 - 2 / size).toLngLat().toArray(); // (56 px free at the left, 70 at the right for the buttons, 44 at the top, 40 at the bottom)
      go({ center, zoom, pitch: zoom < 11.5 ? 18 : zoom < 13.5 ? 34 : 48, bearing: 0 }, { padding: { ...pad }, duration }, { places, closest, alone: !here });
    },
    /** Down to the person, on the way into the game. */
    dive(duration = 650) { ease({ center: here || map.getCenter(), zoom: 18.7, pitch: 70, duration, easing: (t) => t * t * (3 - 2 * t) }); },
    pause() { map.stop(); box.style.visibility = 'hidden'; }, resume() { box.style.visibility = ''; map.triggerRepaint(); },
    /** Another page opened: the map waits, off the page. */
    detach() { map.stop(); box.remove(); for (const k of Object.keys(on)) delete on[k]; },
    /** …and is back, in the new page's box. */
    attach(where, events_) { Object.assign(on, events_); where.appendChild(box); box.style.visibility = ''; map.resize(); map.redraw(); },
    destroy() { gone = true; clearTimeout(late); map.remove(); box.remove(); },
    /** The page is going: the map waits for the next one (keep.js), unless it never got its streets. */
    leave() { if (ready && streets) parkMap(handle, language); else this.destroy(); },
  };
  return handle;
}

/** The map for this page: the one from last time, as it was left (`kept`), or a new one. */
export function openHomeMap(host, options) {
  const was = takeMap(options.language || 'en');
  if (!was) return createHomeMap(host, options);
  const { onShop, onReady, onFail, onMoved, onHand, onPlace, shops = [], padding = {}, face = null, you = null, heading = null } = options;
  was.kept = true;
  was.attach(host, { onShop, onReady, onFail, onMoved, onHand, onPlace });
  was.cover(padding); was.setFace(face); was.setYou(you, heading); was.setShops(shops); was.choose(null, { move: false });
  requestAnimationFrame(() => onReady?.());
  return was;
}

export const setMapWorker = (url) => maplibregl.setWorkerUrl(url);
