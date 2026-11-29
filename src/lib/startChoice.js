// An account without a shop picks what to do: the account page's Sell from home, Run my business
// and Explore and buy. Explore and buy is kept for that account (Alvin, 29 Nov 2026: buyers who
// don't wish to open a store carry on buying, and open one later from "My account" at the top);
// until an account picks it, each sign-in and each visit (Explore's home opened again) asks again.
// It's kept on this phone or computer, for that account's email (localStorage). A sign-in that goes
// back to the page that asked for it (a listing, a store, one of Explore's tabs) only carries on
// that visit (sessionStorage).
const VISIT_KEY = 'sellio_explore_chosen';
const accountKey = (email) => `sellio_explore_chosen:${String(email).trim().toLowerCase()}`;

const stores = (storage = {}) => ({
  local: storage.local ?? globalThis.localStorage,
  session: storage.session ?? globalThis.sessionStorage,
});

// Explore and buy, picked on the account page: kept for the account, and for this visit.
export function chooseExplore(email, storage) {
  const { local, session } = stores(storage);
  try { session.setItem(VISIT_KEY, '1'); } catch { /* Explore still opens */ }
  if (email) {
    try { local.setItem(accountKey(email), '1'); } catch { /* asked again next visit */ }
  }
}

// Carrying on what the visit was doing (back to the page a sign-in was asked for from).
export function continueThisVisit(storage) {
  const { session } = stores(storage);
  try { session.setItem(VISIT_KEY, '1'); } catch { /* nothing kept */ }
}

// Whether this account picked Explore and buy (or this visit carries on). Storage that can't be
// read counts as picked, so Explore never sends anyone round in a circle.
export function choseExplore(email, storage) {
  const { local, session } = stores(storage);
  try {
    if (session.getItem(VISIT_KEY) === '1') return true;
    return !!email && local.getItem(accountKey(email)) === '1';
  } catch {
    return true;
  }
}

// A new sign-in starts a new visit.
export function forgetThisVisit(storage) {
  const { session } = stores(storage);
  try { session.removeItem(VISIT_KEY); } catch { /* nothing kept */ }
}
