// The sellers this person has blocked, as kept on the phone. Sellio's own list is the real one (lib/sellerBlocks.js asks for
// it); this is for what the database can't leave out: the cart, copies kept on the phone, the map as it opens and the game.
// Nothing else of the app is imported here, so any of them can read it.
const KEPT = 'sellio:blocked-sellers';
let list = null; // { owner: their account's id, sellers: [{ tenant_id, name, slug, logo_url, type, blocked_at }] }
function read() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) || 'null');
    return kept && Array.isArray(kept.sellers) ? { owner: kept.owner || null, sellers: kept.sellers.filter((s) => s?.tenant_id) } : null;
  } catch { return null; }
}
export const blockedList = () => (list ||= read() || { owner: null, sellers: [] });
export function keepBlockedList(next) {
  list = next;
  try { if (next.sellers.length) localStorage.setItem(KEPT, JSON.stringify(next)); else localStorage.removeItem(KEPT); } catch { /* no storage: known while Sellio is open */ }
}
export const isBlocked = (tenantId) => !!tenantId && blockedList().sellers.some((s) => s.tenant_id === tenantId);
export const isBlockedLink = (slug) => !!slug && blockedList().sellers.some((s) => s.slug === slug);
/** The same rows without the blocked sellers' (idOf: a row's shop). The very same list when nobody is blocked. */
export const withoutBlocked = (rows, idOf = (row) => row.shop_id) => (Array.isArray(rows) && blockedList().sellers.length ? rows.filter((row) => !isBlocked(idOf(row))) : rows);
