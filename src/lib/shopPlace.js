import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabaseClient';
import { placesChanged } from '@/home/places';
import { iconOf, tradeOf } from '@/home/words';
import { N_ } from '@/lib/appText';

// The place a shop has on the map of Sellio's Home, for its own people (my_shop_place, save_shop_place,
// hide_shop_place, show_shop_place): the owner, and in a business whoever may change its settings. It is the exact spot
// they choose, a home seller's too (Alvin, 30 Dec 2026). Taken off the map, a pin goes at once and its place is kept, so
// that it can be put back (the same day).
// (What the database answers when it won't, shown by lib/plainError.js in the person's language.)
export const PLACE_ERRORS = [N_('You can\'t change this shop\'s settings.'), N_('Only the shop owner can change these settings.'), N_('Choose where your shop is on the map.')];
async function call(name, args) {
  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}
const short = (text) => [...String(text || '').trim()].slice(0, 60).join('').trim() || null;

/**
 * place: { type, set, off, lat, lng, exact, area, kinds, on_sale } (set: on the map; off: taken off it); undefined
 * while asking; null when it isn't theirs to set, or can't be had. save({ at, area }), hide() and show() throw what
 * went wrong (lib/plainError.js has the words). on: whether to ask.
 */
export function useShopPlace(tenantId, on = true) {
  const [place, setPlace] = useState(undefined);
  useEffect(() => {
    if (!tenantId || !on) { setPlace(null); return undefined; }
    let gone = false; setPlace(undefined);
    call('my_shop_place', { p_tenant_id: tenantId }).then((d) => { if (!gone) setPlace(d || null); }, (e) => {
      // (staff who may not change it, and a database that doesn't have places yet, are nothing to report)
      if (!['42501', 'PGRST202', '42883'].includes(e?.code)) console.warn('The shop’s place failed:', e?.message || e);
      if (!gone) setPlace(null);
    });
    return () => { gone = true; };
  }, [tenantId, on]);
  const change = useCallback(async (name, args) => {
    const next = await call(name, { p_tenant_id: tenantId, ...args });
    setPlace(next || null); placesChanged();
    return next;
  }, [tenantId]);
  const save = useCallback(({ at, area }) => change('save_shop_place', { p_lat: at[1], p_lng: at[0], p_area: short(area) }), [change]);
  const hide = useCallback(() => change('hide_shop_place'), [change]);
  const show = useCallback(() => change('show_shop_place'), [change]);
  return { place, save, hide, show };
}

/** The place of a shop that has just been set up, saved with nobody waiting for it: whether it could be. (Without it the
 *  shop is simply not on the map yet, and Settings has the step.) */
export async function savePlaceOf(tenantId, { at, area }) {
  try { await call('save_shop_place', { p_tenant_id: tenantId, p_lat: at[1], p_lng: at[0], p_area: short(area) }); placesChanged(); return true; } catch (e) {
    console.warn('The new shop’s place wasn’t saved:', e?.message || e); return false;
  }
}

/** A shop as the map shows it: { id, name, logo, type, icon }. tenant: its row; place: useShopPlace's. */
export function shopOnMap(tenant, place) {
  const type = tenant.seller_type === 'merchant' ? 'merchant' : 'home', name = String(tenant.name || '').trim();
  return { id: tenant.id, name, logo: tenant.logo_url || null, type, icon: iconOf({ name, type, trade: type === 'merchant' ? tradeOf(tenant.industry) : null, kinds: place?.kinds || [] }) };
}

// "Later" on Home's card is for a week, on this phone.
const LATER = 'sellio-place-later', WEEK = 7 * 24 * 3600 * 1000;
export function putOffPlace(tenantId) { try { localStorage.setItem(LATER, JSON.stringify({ id: tenantId, at: Date.now() })); } catch { /* storage unavailable */ } }
export function placePutOff(tenantId) { try { const v = JSON.parse(localStorage.getItem(LATER)); return v?.id === tenantId && Date.now() - v.at < WEEK; } catch { return false; } }
