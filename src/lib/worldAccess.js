import { useAppUser } from '@/lib/AppUserContext';
import { useSellioAdmin, useSellioAdminPage } from '@/lib/myRoles';

// Who can go into Sellio World. Alvin, 25 Nov 2026: "in the production, users won't be seeing
// Sellio World until I give it a go", and "me as an admin, I will still need to access it to test
// out in real mobile app environment"; 24 Dec 2026, for the game as Sellio's Home: "push to live
// and only for admins to try first"; since 30 Dec 2026 that Home is the map of the streets round you, with
// the game a tap away. So until it opens, only Sellio's admins get either: as their Home (/explore:
// pages/Explore.jsx), from the Me row and the Refer page's link; /World tells everyone else it's
// coming soon. To open both to everyone, set WORLD_FOR_EVERYONE to true.
export const WORLD_FOR_EVERYONE = false;

// Both answers start from the last one kept on the phone (lib/myRoles.js), so an admin's Home opens
// without waiting for the check.

// For /World: 'checking' | 'yes' | 'no', for the signed-in person (asked again when they change).
export function useWorldAccess() {
  const { appUser } = useAppUser() || {};
  const admin = useSellioAdminPage(appUser);
  if (WORLD_FOR_EVERYONE) return 'yes';
  return admin === null ? 'checking' : admin ? 'yes' : 'no';
}

// For Home: whether it's the map (with the game on it) for the signed-in person. Until that's known
// (an admin's very first time on this phone) Home is Explore, as for everyone else; so is a visitor's.
export function useWorldHome() {
  const { appUser } = useAppUser() || {};
  const admin = useSellioAdmin(appUser);
  return !!appUser && (WORLD_FOR_EVERYONE || admin === true);
}

// Sellers saying where their shop is, for that map: a card on Home (components/home/MapHome.jsx) and a line in
// Settings (components/settings/MapPlaceSetting.jsx). Alvin, 30 Dec 2026: admins first; then every seller, before
// shoppers get the map, so that it isn't empty when they do. To open it to every seller, set this to true.
// tenant: the shop on screen. Kopi's Yard, Alvin's own business for trying things, has a login that isn't an admin's.
export const PLACES_FOR_SELLERS = false;
const PLACES_FIRST = /^kopi-s-yard(-\d+)?$/;
export function useShopPlacesOpen(tenant) {
  const { appUser } = useAppUser() || {};
  const admin = useSellioAdmin(appUser);
  return !!appUser && (WORLD_FOR_EVERYONE || PLACES_FOR_SELLERS || admin === true || PLACES_FIRST.test(tenant?.slug || ''));
}
