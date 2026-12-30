// Home's map: the real streets round the person, in 3D, with the shops near them. MapLibre draws it (free,
// open source); how it looks is in mapStyle.js. Nothing here knows about the page round it: it is given shops
// and a place, and says what was tapped.
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { groupPin, parkPin, shopPin, stationPin, trainPin } from './pins';
import { EMPTY, homeStyle, TINT } from './mapStyle';
import { plant } from './trees';
import { metres } from './geo';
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
  const pad = { top: 0, right: 0, bottom: 0, left: 0, ...padding }; map.setPadding(pad);
  let list = shops, chosen = null, gone = false, here = you, way = heading, ready = false, streets = false;
  const mark = youMarker(face, words.you || 'You are here'), marker = new maplibregl.Marker({ element: mark.el, anchor: 'center' });
  // (the point follows the streets as the map turns and tilts)
  const turn = () => { if (!here || way == null) return; const a = map.project(here), b = map.project([here[0] + Math.sin(way * rad) * 2e-4, here[1] + Math.cos(way * rad) * 2e-4]); mark.point.style.transform = `rotate(${Math.round(Math.atan2(b.x - a.x, a.y - b.y) / rad)}deg)`; };
  map.on('move', turn);
  function stand() { mark.aim(way != null); if (here) { marker.setLngLat(here).addTo(map); turn(); } else marker.remove(); map.getSource('here')?.setData(here ? { type: 'Point', coordinates: here } : EMPTY); }

  /* the pictures: each is drawn when the map first needs it */
  map.setMissingStyleImageResolver((id) => {
    const [, type, icon, up] = id.match(/^pin-(merchant|home)-([a-z]+)(-on)?$/) || [];
    const made = id === 'room' ? { image: { width: 48, height: 48, data: new Uint8Array(48 * 48 * 4) }, ratio: 1 } : id === 'park' ? parkPin() : id === 'group' ? groupPin(['#3b82f6', '#9333ea']) : id === 'train' ? trainPin() : id.startsWith('mrt-') ? stationPin(id.slice(4).split('-')) : type ? shopPin(icon, TINT[type], !!up) : null;
    if (made && !map.hasImage(id)) map.addImage(id, made.image, { pixelRatio: made.ratio });
  });

  /* the shops */
  // Where a place is on the screen; once a move has begun, where it will be at its end (aim): the names take their
  // sides for that view before it starts, so none jumps when it is over.
  let aim = null;
  const spot = (at) => {
    if (!aim) return map.project(at);
    const to = (p) => maplibregl.MercatorCoordinate.fromLngLat(p), c = to(aim.center), p = to(at), size = 512 * 2 ** (aim.zoom ?? map.getZoom()), turned = aim.bearing * rad, tilt = (aim.pitch ?? map.getPitch()) * rad;
    const east = (p.x - c.x) * size, north = (c.y - p.y) * size, x = east * Math.cos(turned) - north * Math.sin(turned), y = east * Math.sin(turned) + north * Math.cos(turned);
    const W = box.clientWidth, H = box.clientHeight, eye = H / 2 / Math.tan((map.getVerticalFieldOfView() * rad) / 2), k = eye / Math.max(eye * 0.1, eye + y * Math.sin(tilt));
    return { x: pad.left + (W - pad.left - pad.right) / 2 + x * k, y: pad.top + (H - pad.top - pad.bottom) / 2 - y * Math.cos(tilt) * k };
  };
  // A shop's name goes beside its pin, else under or over it: where it is whole on the screen and clear of the
  // person's marker, the other pins and the names before it (the nearest shops come first).
  const pen = document.createElement('canvas').getContext('2d'), sizes = new Map();
  const size = (s) => {
    const key = `${s.name}\n${s.line}`;
    if (!sizes.has(key)) { const long = (text, font) => { pen.font = font; return pen.measureText(text || '').width; }, a = long(s.name, '600 13px Inter, sans-serif'), b = long(s.line, '500 11px Inter, sans-serif'); sizes.set(key, { w: Math.min(182, Math.max(a, b)), h: 16 * Math.ceil(a / 182) + 14 * Math.ceil(b / 182) }); }
    return sizes.get(key);
  };
  const off = (px) => (px > 0 ? 12 + px : 0); // (what the screen's edge would cut off it)
  const cut = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  function sidesFor(rows) {
    const W = box.clientWidth, H = box.clientHeight, left = pad.left + 6, right = W - pad.right - 6, points = rows.map((r) => spot(r.at)), names = [];
    const pins_ = points.map((p) => [p.x - 17, p.y - 17, p.x + 17, p.y + 17]), me = here && spot(here), mine = me && [me.x - 25, me.y - 25, me.x + 25, me.y + 25];
    return rows.map((r, i) => {
      const { x, y } = points[i], first = x > (left + right) / 2 ? 'right' : 'left';
      if (x < left - 40 || x > right + 40 || y < -40 || y > H + 40) return first;
      const { w, h } = size(r), at = { left: [x + 21, y - h / 2, x + 21 + w, y + h / 2], right: [x - 21 - w, y - h / 2, x - 21, y + h / 2], top: [x - w / 2, y + 22, x + w / 2, y + 22 + h], bottom: [x - w / 2, y - 22 - h, x + w / 2, y - 22] };
      const cost = (b) => (mine && cut(b, mine) ? 200 : 0) + off(Math.max(left - b[0], b[2] - right)) + pins_.reduce((n, p, j) => n + (j !== i && cut(b, p) ? 40 : 0), 0) + names.reduce((n, p) => n + (cut(b, p) ? 50 : 0), 0);
      const best = [first, first === 'left' ? 'right' : 'left', 'top', 'bottom'].map((side, n) => ({ side, cost: cost(at[side]) + n })).sort((a, b) => a.cost - b.cost)[0];
      if (best.cost < 40) names.push(at[best.side]);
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
    const rows = list.filter((s) => s.at && s.id !== chosen?.id).map((s) => ({ id: s.id, name: s.name, line: s.line, type: s.type, icon: s.icon, at: spotOf(s) })), side = sidesFor(rows);
    return { type: 'FeatureCollection', features: rows.map((r, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: r.at }, properties: { id: r.id, name: r.name, line: r.line, type: r.type, pin: `pin-${r.type}-${r.icon}`, rank: i, side: side[i] } })) };
  };
  let sides = '';
  function draw() {
    if (gone || !map.getSource('shops')) return;
    const now = features(); sides = now.features.map((f) => f.properties.side[0]).join('');
    map.getSource('shops').setData(now);
    map.getSource('chosen').setData(chosen?.at ? { type: 'Feature', geometry: { type: 'Point', coordinates: spotOf(chosen) }, properties: { name: chosen.name, type: chosen.type, pin: `pin-${chosen.type}-${chosen.icon}` } } : EMPTY);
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
      // the quarter or town they are in; failing that, whatever small place is near, then the city
      const RANK = [{ quarter: 1, suburb: 1.6, village: 1, town: 1.8 }, { neighbourhood: 1, hamlet: 1, isolated_dwelling: 1 }, { borough: 1, city: 1 }], REACH = [4500, 3000, 40000];
      const around = shapes('place', ['match', ['get', 'class'], RANK.flatMap((r) => Object.keys(r)), true, false]).map((f) => ({ name: f.properties[`name:${language === 'zh' ? 'zh-Hans' : language}`] || f.properties[`name:${language}`] || f.properties['name:en'] || f.properties.name, kind: f.properties.class, away: metres(here, f.geometry.type === 'MultiPoint' ? f.geometry.coordinates[0] : f.geometry.coordinates) })).filter((p) => p.name);
      const best = RANK.map((r, i) => around.filter((p) => r[p.kind] && p.away * r[p.kind] < REACH[i]).sort((a, b) => a.away * r[a.kind] - b.away * r[b.kind])[0]).find(Boolean);
      if (best) { named = here; on.onPlace(best.name); }
    }
  };
  map.on('idle', settle);

  /* hands */
  map.on('click', (e) => {
    const area = [[e.point.x - 14, e.point.y - 14], [e.point.x + 14, e.point.y + 14]];
    const hit = map.queryRenderedFeatures(area, { layers: ['chosen', 'shops', 'groups', 'shop-names'].filter((id) => map.getLayer(id)) })[0];
    if (hit?.layer.id === 'groups') { map.getSource('shops').getClusterExpansionZoom(hit.properties.cluster_id).then((z) => map.easeTo({ center: hit.geometry.coordinates, zoom: Math.min(z + 0.4, 17), duration: 600 })); return; }
    if (hit?.layer.id === 'chosen') return;
    on.onShop?.(hit ? list.find((s) => s.id === hit.properties.id) || null : null);
  });
  map.on('dragstart', (e) => { if (e.originalEvent) on.onHand?.(); });
  map.on('moveend', () => { aim = null; if (!gone && features().features.map((f) => f.properties.side[0]).join('') !== sides) draw(); });
  map.on('moveend', () => on.onMoved?.({ bearing: map.getBearing(), pitch: map.getPitch(), zoom: map.getZoom(), center: map.getCenter().toArray() }));

  const ease = (o) => (reduceMotion ? map.jumpTo(o) : map.easeTo({ essential: true, ...o }));
  // (a move still going is over first: what it leaves at its end is not for the one that begins)
  const go = (to, o) => { map.stop(); aim = to; draw(); ease({ ...to, ...o }); };
  const handle = {
    map, language,
    get ready() { return ready; },
    setShops(next) { list = next; spread(); draw(); },
    /** The chosen shop: a bigger pin, and the view comes to it. */
    choose(shop, { move = true } = {}) { chosen = shop; const at = shop?.at && spotOf(shop); if (at && move) go({ center: at, zoom: Math.max(map.getZoom(), 16.6), pitch: PITCH, bearing: map.getBearing() }, { duration: 750 }); else draw(); },
    /** What the page covers from now on; the next move takes it into account. */
    cover(next) { Object.assign(pad, next); },
    setPadding(next, duration = 320) { Object.assign(pad, next); if (duration) ease({ padding: { ...pad }, duration }); else map.setPadding({ ...pad }); },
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
    /** The person and these places, all in view. */
    fit(places, duration = 1100, closest = 16.2) {
      const from = here || places[0]; if (!from) return;
      const b = new maplibregl.LngLatBounds(from, from); places.forEach((p) => b.extend(p));
      map.setPadding({ ...pad }); // (the camera for these bounds is worked out inside what is free now)
      const cam = map.cameraForBounds(b, { padding: { top: 44, bottom: 40, left: 56, right: 70 }, maxZoom: closest, bearing: 0 });
      if (!cam) return;
      go({ center: maplibregl.LngLat.convert(cam.center).toArray(), zoom: cam.zoom, pitch: cam.zoom < 11.5 ? 18 : cam.zoom < 13.5 ? 34 : 48, bearing: 0 }, { padding: { ...pad }, duration });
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
