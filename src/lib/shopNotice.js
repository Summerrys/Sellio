import { useEffect, useState } from 'react';
import { N_ } from '@/lib/appText';
import { getSupabase } from '@/lib/supabaseClient';

// What Sellio has done to a shop (Alvin, 30 Dec 2026): paused it, or taken an item off sale while it is checked. For
// the people of the shop only. null until known, and when there is nothing to say.
export function useShopNotice(tenantId) {
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    if (!tenantId) return undefined;
    let live = true;
    const load = async () => {
      try {
        const supabase = await getSupabase();
        const { data, error } = await supabase.rpc('my_shop_notice', { p_tenant_id: tenantId });
        if (live && !error) setNotice(data && (data.paused || data.items?.length) ? data : null);
      } catch { /* said another time */ }
    };
    load();
    const again = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', again);
    return () => { live = false; document.removeEventListener('visibilitychange', again); };
  }, [tenantId]);
  return notice;
}

// The database's words when an item on hold is put back on sale as it was (app.item_held); the product form shows them.
export const DATABASE_SAYS = [N_("Sellio is checking this item, so it can't go on sale yet."), N_("Sellio took this item off sale. Write to hello@sellio.sg if that's a mistake.")];
