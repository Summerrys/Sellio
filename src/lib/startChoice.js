// An account without a shop picks what to do each time it comes to Sellio (Alvin, 29 Nov 2026:
// "when users either logout or out of the app, when they revisited, it will prompt them on the 3
// selections again"): the account page's Sell from home, Run my business and Explore and buy.
// Explore and buy holds for the rest of that visit: this browser tab, or this run of the app
// (sessionStorage, which a new tab or a fresh start of the app begins empty). Signing in again
// asks again. Layout sends Explore's home there until then; a link into Explore (a listing, a
// chat, an order) still opens as it is.
const KEY = 'sellio_explore_chosen';

export function chooseExplore(storage = globalThis.sessionStorage) {
  try { storage.setItem(KEY, '1'); } catch { /* Explore still opens */ }
}

// Unreadable storage counts as chosen, so Explore never sends anyone round in a circle.
export function choseExploreThisVisit(storage = globalThis.sessionStorage) {
  try { return storage.getItem(KEY) === '1'; } catch { return true; }
}

export function forgetStartChoice(storage = globalThis.sessionStorage) {
  try { storage.removeItem(KEY); } catch { /* nothing kept */ }
}
