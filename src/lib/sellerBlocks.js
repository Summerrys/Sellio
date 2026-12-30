import { useEffect, useState } from 'react';
import { N_ } from '@/lib/appText';
import { blockedList, isBlocked, keepBlockedList } from '@/lib/blockedList';
import { MY_LIKES_KEPT, dropKept } from '@/lib/keptAnswers';
import { queryClientInstance } from '@/lib/query-client';
import { CART_EVENT } from '@/lib/shopCart';
import { getSupabase } from '@/lib/supabaseClient';
import { keepHome } from '@/home/keep';
import { placesChanged } from '@/home/places';
import { dropWorld, keepAnswers } from '@/world/keep';

// Sellers a person has blocked, and reporting an item (Alvin, 30 Dec 2026: "Implement a way to report an item or block
// the seller so that particular user won't see that seller only"). The database leaves a blocked seller out of Explore,
// its search, the map, likes and chats, for that account alone; lib/blockedList.js is the phone's copy of the list.
const FRESH_MS = 5 * 60 * 1000;
let askedAt = 0, asking = null;
const listeners = new Set();
function keep(next) { keepBlockedList(next); listeners.forEach((again) => again()); }
async function call(name, args) {
  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}
async function account() {
  const supabase = await getSupabase();
  return (await supabase.auth.getSession()).data?.session?.user?.id || null;
}

/** Asks for the list again (at most every five minutes, unless told to). */
export function loadBlocked({ again = false } = {}) {
  if (asking) return asking;
  if (!again && Date.now() - askedAt < FRESH_MS) return Promise.resolve(blockedList().sellers);
  asking = (async () => {
    const owner = await account(), was = blockedList();
    if (!owner) { if (was.sellers.length) keep({ owner: null, sellers: [] }); return []; } // (nobody is signed in: nobody is blocked)
    if (was.owner !== owner && was.sellers.length) keep({ owner, sellers: [] }); // (somebody else used this phone before)
    const sellers = await call('my_blocked_sellers');
    askedAt = Date.now();
    keep({ owner, sellers: Array.isArray(sellers) ? sellers : [] });
    return blockedList().sellers;
  })().finally(() => { asking = null; });
  return asking;
}

/** { sellers, isBlocked }, kept up to date. */
export function useBlockedSellers() {
  const [, turn] = useState(0);
  useEffect(() => {
    const again = () => turn((n) => n + 1);
    listeners.add(again);
    loadBlocked().catch((e) => console.warn('Blocked sellers:', e?.message || e));
    return () => { listeners.delete(again); };
  }, []);
  return { sellers: blockedList().sellers, isBlocked };
}

// What was loaded before goes: Home and the game as they were left, the map's shops, My likes, the chats; the cart is counted again.
function changed() {
  keepHome(null); placesChanged(); dropKept(MY_LIKES_KEPT); keepAnswers(null); dropWorld();
  for (const queryKey of [['chatList'], ['chatUnread']]) queryClientInstance.invalidateQueries({ queryKey });
  try { window.dispatchEvent(new Event(CART_EVENT)); } catch { /* nothing listening */ }
}
/** shop: { id, name, slug, logo_url, type } */
export async function blockSeller(shop) {
  await call('block_seller', { p_tenant_id: shop.id });
  const owner = await account(), was = blockedList(), others = was.owner === owner ? was.sellers.filter((s) => s.tenant_id !== shop.id) : [];
  keep({ owner, sellers: [{ tenant_id: shop.id, name: shop.name, slug: shop.slug, logo_url: shop.logo_url || null, type: shop.type || null, blocked_at: new Date().toISOString() }, ...others] });
  changed();
}
export async function unblockSeller(tenantId) {
  await call('unblock_seller', { p_tenant_id: tenantId });
  const was = blockedList();
  keep({ ...was, sellers: was.sellers.filter((s) => s.tenant_id !== tenantId) });
  changed();
}

// Why an item is reported, as report_item takes it: [reason, in words, an example].
export const REPORT_REASONS = [
  ['banned', N_('It’s not allowed to be sold'), N_('Vapes, drugs, weapons and the like')],
  ['fake', N_('It’s a fake'), N_('A copy sold as the real thing')],
  ['scam', N_('It looks like a scam'), N_('Too cheap to be true, or asks for payment elsewhere')],
  ['misleading', N_('It isn’t as described'), N_('Wrong photos, words or price')],
  ['offensive', N_('It’s offensive'), N_('Sexual, hateful or violent')],
  ['other', N_('Something else'), N_('Tell us below')],
];
export const reportItem = (productId, reason, details) => call('report_item', { p_product_id: productId, p_reason: reason, p_details: details?.trim() || null });
/** The sign-in has run out (or there was none). */
export const needsAccount = (error) => error?.hint === 'sign_in' || error?.code === 'PGRST301' || /permission denied for function/i.test(String(error?.message || ''));

// The database's own words (report_item, block_seller), shown by lib/plainError.js in the person's language.
export const DATABASE_SAYS = [
  N_("This shop isn't on Sellio any more."), N_('This is your own shop.'), N_("You've blocked a lot of sellers. Unblock some first."), N_("Choose what's wrong with it."),
  N_("Tell us what's wrong with it."), N_("This listing isn't available any more."), N_('This is your own listing.'), N_("You've sent a lot of reports today. Try again tomorrow."),
];
