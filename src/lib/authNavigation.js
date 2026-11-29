import { continueThisVisit } from './startChoice.js';
const RETURN_KEY = 'sellio_return_to';
const RETURN_TTL_MS = 30 * 60 * 1000;
// Where a sign-in would normally land; a page waiting for the person (a store, a listing,
// one of Explore's tabs) wins over these.
const DEFAULT_LANDINGS = ['/explore', '/Dashboard', '/Account', '/Onboarding', '/Join'];

// A store page sends a signed-out buyer to sign in (checkout in the Android app);
// so do a listing's Chat and Like buttons, Explore's tabs and hearts, My likes and
// My purchases (an order's page, and rating it).
export function rememberReturnPath(path, storage = window.localStorage, now = Date.now()) {
  try { storage.setItem(RETURN_KEY, JSON.stringify({ path, at: now })); } catch { /* storage unavailable */ }
}

// The page to go back to (used once), if it was saved in the last 30 minutes.
export function takeReturnPath(storage = window.localStorage, now = Date.now()) {
  try {
    const saved = JSON.parse(storage.getItem(RETURN_KEY) || 'null');
    storage.removeItem(RETURN_KEY);
    if (!saved || typeof saved.path !== 'string' || !(now - saved.at < RETURN_TTL_MS)) return null;
    return /^\/(store\/[^/?#]+|order\/[^/?#]+\/[^/?#]+|listing\/[^/?#]+|explore(\/(listings|me|likes|purchases(\/[^/?#]+)?|chats(\/[^/?#]+)?))?)(\?[^#]*)?$/.test(saved.path) ? saved.path : null;
  } catch { return null; }
}

// Keep completed sign-in out of Back history on every device (the app, iPhone, any
// browser): Back to the sign-in page while signed in would send the person straight
// forward again, so Back would look dead.
// A sign-in that goes back to the page that asked for it (a listing, a store, one of Explore's
// tabs) carries on that visit, so the account page's choices (lib/startChoice.js) don't come
// in between.
export function completeAuthNavigation(destination, browser = window) {
  if (DEFAULT_LANDINGS.includes(destination)) {
    const back = takeReturnPath(browser.localStorage);
    if (back) {
      continueThisVisit({ session: browser.sessionStorage });
      destination = back;
    }
  }
  browser.location.replace(destination);
}
