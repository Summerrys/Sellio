import { useSyncExternalStore } from 'react';

// Where on the screen a business's Orders tab (components/navigation/OrdersTab.jsx) may stand, when the page
// knows better than "under the header, above the bottom bar": Sellio's Home, whose right edge has buttons of its
// own over the map and the game (src/home/SellioHome.jsx).
//   { top, bottom, left } in px (left: on the left edge instead); 'none': no tab for now; null: the usual.
let space = null;
const listeners = new Set();
export function setOrdersSpace(next) {
  if (next === space || (next?.top !== undefined && next.top === space?.top && next.bottom === space.bottom && !!next.left === !!space.left)) return;
  space = next;
  for (const tell of listeners) tell();
}
const subscribe = (tell) => { listeners.add(tell); return () => listeners.delete(tell); };
export const useOrdersSpace = () => useSyncExternalStore(subscribe, () => space, () => null);
