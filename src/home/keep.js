// What Home keeps while another page of Sellio is open (a listing, Chat, Me), so that Back finds it as it was:
// the map itself, off the page and at rest, and what was open over it. Only while Sellio stays open, and only
// for a while: the map holds a good part of a phone's graphics memory, so it goes after three minutes.
const MAP_MS = 3 * 60 * 1000, HOME_MS = 15 * 60 * 1000;

let map = null; // { handle, key, timer }
export function dropMap() {
  if (!map) return;
  const { handle, timer } = map;
  clearTimeout(timer); map = null;
  try { handle.destroy(); } catch { /* its graphics are gone already */ }
}
/** `key`: what the map was made for (its language); only the same one gets it back. */
export function parkMap(handle, key) {
  dropMap();
  handle.detach();
  map = { handle, key, timer: setTimeout(dropMap, MAP_MS) };
}
export function takeMap(key) {
  if (!map) return null;
  if (map.key !== key) { dropMap(); return null; }
  const { handle, timer } = map;
  clearTimeout(timer); map = null;
  return handle;
}

let home = null;
export const keepHome = (value) => { home = value && { value, at: Date.now() }; };
export const keptHome = () => (home && Date.now() - home.at < HOME_MS ? home.value : null);

// Where they last looked on the map by hand, when Sellio doesn't know where they are: it opens there the next time.
// On this phone only.
const VIEW = 'sellio-home-view';
export function keepView({ center, zoom }) { try { localStorage.setItem(VIEW, JSON.stringify({ center: center.map((v) => +v.toFixed(5)), zoom: +zoom.toFixed(2) })); } catch { /* storage unavailable */ } }
export function keptView() {
  try { const v = JSON.parse(localStorage.getItem(VIEW)); return v?.center?.every(Number.isFinite) && v.zoom > 13 && v.zoom < 20 ? v : null; } catch { return null; }
}
