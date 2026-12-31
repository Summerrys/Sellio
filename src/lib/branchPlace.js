import { findAddress } from '@/lib/addressSearch';
import { metres } from '@/home/geo';

// A business's pin on the map of Sellio's Home while the business is being set up (components/onboarding/BranchPlace.jsx;
// Alvin, 31 Dec 2026): it stands where the address they type is, and they may move it by hand. It is kept with the
// setup's other answers and saved once the shop is there (lib/shopPlace.js savePlaceOf).
//   place     { at: [lng, lat], area, by, door }, or null when that address isn't on the map
//     by      'address'; 'hand' (they moved it); 'shop' (where the shop was before this setup)
//     door    where the address itself was found, if it was
//   placeFor  the address and country the place was last looked up for (addressKey)
export const addressKey = (address, country) => `${country || ''}|${String(address || '').trim()}`;
/** Whether enough is typed to look it up. */
export const addressEnough = (address) => [...String(address || '').trim()].length >= 6;

/** Where an address is: { at, area }; null when the map has no such door; undefined when nobody answers. */
export async function placeOfAddress(address, country) {
  if (!addressEnough(address)) return null;
  try {
    const [first] = await findAddress(String(address).trim(), { country });
    return first?.kind === 'door' ? { at: first.at, area: first.name } : null;
  } catch (error) {
    console.warn('The address search failed:', error?.message || error);
    return undefined;
  }
}

/**
 * The place once a changed address was looked up (found: as placeOfAddress answers). A pin they set themselves stays while
 * the address is still the same door (a unit number was added, say) and goes along with any other.
 */
export function follow(was, found) {
  const own = was && was.by !== 'address' ? was : null;
  if (!found) return own && (found === undefined || !own.door) ? own : null;
  if (own && (own.door ? metres(own.door, found.at) < 30 : metres(own.at, found.at) < 150)) return { ...own, door: found.at };
  return { ...found, by: 'address', door: found.at };
}

/** What to save once the shop is there, { at, area } or null: the pin they saw or, when they went on before their address
 *  was looked up, the address's own. */
export async function placeToSave({ place, placeFor, address, country }) {
  const now = placeFor === addressKey(address, country) ? place : follow(place, await placeOfAddress(address, country));
  return now && now.by !== 'shop' ? { at: now.at, area: now.area } : null;
}
