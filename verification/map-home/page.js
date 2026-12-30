// A bare page with Home's map in it (src/home/HomeMap.js), for verification/map-tiles.browser.mjs.
// ?tiles= the tiles' address (Sellio's own choice without it), you=lng,lat, h= the way they face, at=, z=, pitch=, b=, country=, lang=
import { createHomeMap, setMapWorker } from '../../src/home/HomeMap.js';
import { metres } from '../../src/home/geo.js';
import worker from 'map-worker-text';

setMapWorker(URL.createObjectURL(new Blob([worker], { type: 'text/javascript' })));
const q = new URLSearchParams(location.search);
const pair = (s) => (s ? s.split(',').map(Number) : null);
const shops = JSON.parse(q.get('shops') || '[]');
const you = pair(q.get('you')), at = pair(q.get('at'));
window.__log = [];
window.m = createHomeMap(document.getElementById('map'), {
  you, heading: q.get('h') ? +q.get('h') : null, country: q.get('country'), shops, tiles: q.get('tiles') || undefined, language: q.get('lang') || 'en',
  padding: { top: 54, bottom: Number(q.get('low') || 300), left: 0, right: 0 }, reduceMotion: q.get('move') !== '1',
  onReady: () => { window.__ready = Math.round(performance.now()); if (you) window.m.home(0); if (at) window.m.map.jumpTo({ center: at, zoom: +(q.get('z') || 16), pitch: +(q.get('pitch') || 57), bearing: +(q.get('b') || 18) }); },
  onFail: () => { window.__failed = Math.round(performance.now()); },
  onPlace: (name) => { window.__place = name; },
  onShop: (s) => window.__log.push(s ? s.id : null),
});
window.metres = metres;
