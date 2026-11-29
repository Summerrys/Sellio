import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabaseClient';

// An item's rich description and food details (src/lib/richDescription.js) for the store page's
// item sheet: the menu itself loads without them (they can be large), so they come when an item
// opens. null until they're in, or when they can't be read (the plain description shows).
export function useProductRichDetails(productId) {
  const [state, setState] = useState({ id: null, value: null });
  useEffect(() => {
    if (!productId) return undefined;
    let cancelled = false;
    getSupabase()
      .then((supabase) => supabase.from('products').select('description_doc, food_info').eq('id', productId).maybeSingle())
      .then(({ data, error }) => {
        if (!cancelled && !error) setState({ id: productId, value: data || null });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [productId]);
  return state.id === productId ? state.value : null;
}
