// What the game keeps while another page of Sellio is open (Chat, Me, a listing), so that Home is
// back at once, where you left it: the island itself (off the page and at rest, see detach in
// map/GameWorld.js), the server's last answers, and the Explore window as it was. Only while
// Sellio stays open, and only for a while: the island holds a good part of a phone's graphics
// memory, so it goes after three minutes and is built again next time.
const PARK_MS = 3 * 60 * 1000;
const FRESH_MS = 15 * 60 * 1000;

let parked = null; // { world, key, timer }
/** `key` says what the island was built for; only the same one gets it back. */
export function parkWorld(world, key) {
  dropWorld();
  world.detach();
  parked = { world, key, timer: setTimeout(dropWorld, PARK_MS) };
}
export function takeWorld(key) {
  if (!parked) return null;
  if (parked.key !== key || parked.world.lost) { dropWorld(); return null; }
  const { world, timer } = parked;
  clearTimeout(timer); parked = null;
  return world;
}
export function dropWorld() {
  if (!parked) return;
  const { world, timer } = parked;
  clearTimeout(timer); parked = null;
  try { world.dispose(); } catch { /* its graphics are gone already */ }
}

const fresh = (x) => (x && Date.now() - x.at < FRESH_MS ? x.value : null);
let answers = null, explore = null;
/** The server's last answers: { user, street, fnb, items, profile }. */
export const keepAnswers = (value) => { answers = value && { value, at: Date.now() }; };
export const keptAnswers = () => fresh(answers);
/** The Explore window: { at, query, kind, scroll }. */
export const keepExplore = (value) => { explore = { value, at: Date.now() }; };
export const keptExplore = () => fresh(explore);
