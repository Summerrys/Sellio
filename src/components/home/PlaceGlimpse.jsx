import React, { useEffect, useRef, useState } from 'react';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { setWorkerUrl } from 'maplibre-gl';
import { MapPin } from 'lucide-react';
import { createGlimpse } from '@/home/glimpse';
import { useAppText } from '@/lib/appText';
import '@/home/place.css';

setWorkerUrl(workerUrl);

/** A shop on Sellio's map as shoppers will see it, small and still. shop: lib/shopPlace.js; at: [lng, lat]; area: what the
 *  place is called, shown in the map's stead on a device that can't draw one. */
export default function PlaceGlimpse({ shop, at, area = null }) {
  const { t, language } = useAppText('explore');
  const [bare, setBare] = useState(false);
  const host = useRef(null), made = useRef(null), key = [shop.name, shop.type, shop.icon, shop.logo, ...at].join();
  useEffect(() => {
    let map = null;
    try { map = createGlimpse(host.current, { shop, at, language, label: t('Your shop on Sellio’s map') }); } catch (e) { console.warn('No small map:', e?.message || e); setBare(true); }
    made.current = map; if (navigator.webdriver) window.__glimpse = map; // (for verification/signup-place.browser.mjs)
    return () => { made.current = null; map?.destroy(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { made.current?.show(shop, at); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (bare) return area ? <p className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700" data-testid="place-glimpse"><MapPin className="w-4 h-4 text-slate-400 flex-shrink-0" aria-hidden="true" />{area}</p> : null;
  const out = { target: '_blank', rel: 'noreferrer' };
  return (
    <div className="gl relative h-44 w-full overflow-hidden rounded-xl border border-slate-200" data-testid="place-glimpse">
      <div ref={host} className="absolute inset-0" />
      <span className="gl-credit"><a href="https://www.openmaptiles.org/" {...out}>© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" {...out}>© OpenStreetMap</a></span>
    </div>
  );
}
