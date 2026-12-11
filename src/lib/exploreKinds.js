// Explore's categories (Alvin, 11 Dec 2026, "option 1"): a category with nothing listed isn't
// offered, so a tap never lands on "Nothing matches yet". The database says which have anything
// (explore_kinds, in the country Explore shows): food and goods by what each item is (a home
// seller picks it for each listing; a business's items follow its industry), home when a home
// seller has a listing, merchants when a business is listed. Until that's known, every category
// shows, as before.
// Home sellers is left out while every listing is a home seller's: it would be All again.
export function visibleKinds(kinds, listed) {
  if (!Array.isArray(listed)) return kinds;
  const has = new Set(listed);
  return kinds.filter(({ key }) => key === 'all'
    || (key === 'home' ? has.has('home') && has.has('merchants') : has.has(key)));
}

// The last answer, kept on the device for each country Explore shows (lib/offlineStore.js).
export const kindsCopy = (country) => (country ? `explore:kinds:${country}` : 'explore:kinds');
