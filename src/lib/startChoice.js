// An account without a shop picks what to do: the account page's Sell from home, Run my business
// and Explore and buy. Explore and buy is kept for that account (Alvin, 29 Nov 2026: buyers who
// don't wish to open a store carry on buying, and open one later from "My account" at the top);
// until an account picks it, each sign-in and each visit (Explore's home opened again) asks again.
// It's kept on the account (app_users.explore_chosen_at), so it follows the account onto every
// phone and computer, and on this phone or computer for that account's email (localStorage), so
// it holds even when the account can't be read. A sign-in that goes back to the page that asked
// for it (a listing, a store, one of Explore's tabs) only carries on that visit (sessionStorage).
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

// Picked on another phone or computer (read from the account): kept here too.
export function rememberExplore(email, storage) {
  const { local } = stores(storage);
  if (!email) return;
  try { local.setItem(accountKey(email), '1'); } catch { /* read from the account again */ }
}

// Picked on this phone or computer (not just carrying on a visit).
export function pickedHere(email, storage) {
  const { local } = stores(storage);
  try { return !!email && local.getItem(accountKey(email)) === '1'; } catch { return false; }
}

// Kept on the account: the person's own row (RLS own_row_update). Never throws; false when it
// couldn't be saved (this phone or computer still has it).
export async function saveExploreChoice(supabase, email) {
  if (!email) return false;
  try {
    const { error } = await supabase
      .from('app_users')
      .update({ explore_chosen_at: new Date().toISOString() })
      .eq('email', String(email).trim().toLowerCase());
    if (error) throw error;
    return true;
  } catch (error) {
    console.warn('Sellio: Explore and buy not saved on the account:', error?.message || error);
    return false;
  }
}

// Whether the account picked Explore and buy, on any phone or computer. Never throws; false when
// it can't be read (the choices are shown, as for anyone who hasn't picked).
export async function exploreChosenOnAccount(supabase, email) {
  if (!email) return false;
  try {
    const { data, error } = await supabase
      .from('app_users')
      .select('explore_chosen_at')
      .eq('email', String(email).trim().toLowerCase())
      .not('explore_chosen_at', 'is', null)
      .limit(1);
    if (error) throw error;
    return !!data?.length;
  } catch {
    return false;
  }
}

// Where signing in takes an account without a shop when the account page's choices would be
// next (page '/Account'): Explore once the account picked Explore and buy, here or on another
// phone or computer (onAccount). Any other page stays as it is.
export function landingAfterChoices(page, email, onAccount, storage) {
  if (onAccount) rememberExplore(email, storage);
  return page === '/Account' && (onAccount || choseExplore(email, storage)) ? '/explore' : page;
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
