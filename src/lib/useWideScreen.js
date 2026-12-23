import { useEffect, useState } from 'react';

// A computer-wide screen (the width where the workspace's side bar shows): Chat puts the list and
// the open chat side by side there.
export const WIDE_SCREEN = '(min-width: 1024px)';

export function useWideScreen() {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE_SCREEN).matches);
  useEffect(() => {
    const query = window.matchMedia?.(WIDE_SCREEN);
    if (!query) return undefined;
    const onChange = () => setWide(query.matches);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, []);
  return wide;
}
