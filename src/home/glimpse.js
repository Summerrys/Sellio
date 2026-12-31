// A small still map with one shop in its middle, as shoppers will see it (components/home/PlaceGlimpse.jsx): Home's own streets,
// tilt and colours, and its pin and name as Home has them once the shop is chosen. Nothing to touch, so the page round it
// scrolls as usual.
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { BEARING, PITCH } from './HomeMap';
import { homeStyle, TINT } from './mapStyle';
import { drawPictures, pinName } from './pins';

/** shop: { name, type, icon, logo }; at: [lng, lat]. show(shop, at) changes either. */
export function createGlimpse(host, { shop, at, zoom = 16.5, language = 'en', tiles, label = 'Map' }) {
  const box = document.createElement('div'); box.style.cssText = 'position:absolute;inset:0'; host.appendChild(box);
  const map = new maplibregl.Map({
    container: box, style: homeStyle({ tiles, language }), center: at, zoom, pitch: PITCH - 9, bearing: BEARING, interactive: false, attributionControl: false,
    renderWorldCopies: false, pixelRatio: Math.min(window.devicePixelRatio || 1, 2), fadeDuration: 0, canvasContextAttributes: { antialias: true },
  });
  map.setPadding({ top: 34, bottom: 4, left: 0, right: 0 }); // (the pin stands on the place, its name is under it)
  map.getCanvas().setAttribute('aria-label', label); map.getCanvas().tabIndex = -1;
  drawPictures(map, TINT);
  let now = { shop, at };
  const draw = () => map.getSource('chosen')?.setData({ type: 'Feature', geometry: { type: 'Point', coordinates: now.at }, properties: { name: now.shop.name, type: now.shop.type, pin: pinName(now.shop) } });
  map.on('load', draw);
  map.on('error', (e) => console.warn('The small map:', e.error?.message || e)); // (offline: the pin alone)
  return {
    map,
    show(nextShop, nextAt) { now = { shop: nextShop, at: nextAt }; map.jumpTo({ center: nextAt }); draw(); },
    destroy() { map.remove(); box.remove(); },
  };
}
