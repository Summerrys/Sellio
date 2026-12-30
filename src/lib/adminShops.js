import { getSupabase } from '@/lib/supabaseClient';

// Admin → Shops to check (/admin/shops; Alvin, 30 Dec 2026): items the AI thinks can't be sold and items shoppers reported,
// the shops Sellio has paused, the items it took off sale, and the shops that took themselves off the map. Sellio's admins
// only: the database checks on every call.
async function call(name, args) {
  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}

/** { to_check: [shop with its flagged and reported items], paused: [shop], off_sale: [item], off_map: [shop], unchecked: how many items the AI couldn't look at } */
export async function shopsToCheck() {
  const data = await call('admin_shops_to_check');
  return { to_check: data?.to_check || [], paused: data?.paused || [], off_sale: data?.off_sale || [], off_map: data?.off_map || [], unchecked: Number(data?.unchecked) || 0 };
}
export const findShops = async (words) => (await call('admin_find_shops', { p_search: words })) || [];
/** Off the map, Explore, the game and its own page, with no online orders, until it is put back. */
export const pauseShop = (tenantId, note) => call('admin_pause_shop', { p_tenant_id: tenantId, p_note: note });
/** keepOff: the flagged items stay off sale. */
export const putShopBack = (tenantId, keepOff) => call('admin_resume_shop', { p_tenant_id: tenantId, p_keep_items_off: keepOff });
export const itemsAreFine = (flagIds) => call('admin_items_fine', { p_flag_ids: flagIds });
/** Off sale, whatever its shop does otherwise: the seller is told, and can't put it back as it is. And back, when that was a mistake. */
export const takeOffSale = (flagIds) => call('admin_hide_items', { p_flag_ids: flagIds });
export const putItemBack = (flagId) => call('admin_item_back', { p_flag_id: flagId });
export const putPlaceBack = (tenantId) => call('admin_show_place', { p_tenant_id: tenantId });
