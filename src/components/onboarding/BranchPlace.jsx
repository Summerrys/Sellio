import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Loader2, MapPin } from 'lucide-react';
import ShopPlacePicker from '@/components/home/ShopPlacePicker';
import { addressEnough, addressKey, follow, placeOfAddress } from '@/lib/branchPlace';
import { shopOnMap } from '@/lib/shopPlace';
import { useShopPlacesOpen } from '@/lib/worldAccess';
import { useAppText } from '@/lib/appText';

const PlaceGlimpse = lazy(() => import('@/components/home/PlaceGlimpse').catch(() => ({ default: () => null }))); // (the map itself, only once there is a place to show; the step does without it)
const ASK_AFTER = 700; // ms after the last letter
const LINK = 'text-xs font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap';

// The branch's address on Sellio's own map as it is typed, with the shop's pin on it: nothing more to answer, only a pin to
// check (Alvin, 31 Dec 2026). The place is kept in the setup's form (lib/branchPlace.js) until the shop is there.
export default function BranchPlace({ address, formData, updateFormData }) {
  const { t } = useAppText();
  const open = useShopPlacesOpen() && !formData.noPlace;
  const { country, place, placeFor } = formData, key = addressKey(address, country);
  const [looking, setLooking] = useState(false), [picking, setPicking] = useState(false);
  const now = useRef(null); now.current = place;
  useEffect(() => {
    if (!open || key === placeFor) { setLooking(false); return undefined; }
    let gone = false;
    const timer = setTimeout(async () => {
      if (addressEnough(address)) setLooking(true);
      const found = await placeOfAddress(address, country); if (gone) return;
      setLooking(false); updateFormData({ place: follow(now.current, found), placeFor: key });
    }, ASK_AFTER);
    return () => { gone = true; clearTimeout(timer); };
  }, [open, key, placeFor]); // eslint-disable-line react-hooks/exhaustive-deps

  const missing = !place && !looking && key === placeFor && addressEnough(address);
  if (!open || !(place || looking || missing)) return null;
  const shop = shopOnMap({ id: 'new', name: formData.businessName, logo_url: formData.logoUrl || null, seller_type: 'merchant', industry: formData.businessType }, null);
  return (
    <div className="space-y-1.5" data-testid="branch-place" data-state={looking ? 'looking' : place ? 'found' : 'missing'}>
      {place ? (
        <Suspense fallback={<div className="h-44 w-full rounded-xl border border-slate-200 bg-slate-100" />}><PlaceGlimpse shop={shop} at={place.at} area={place.area} /></Suspense>
      ) : looking ? (
        <div className="h-44 w-full rounded-xl border border-slate-200 bg-slate-100 grid place-items-center text-slate-400" role="status" aria-label={t('Looking up your address…')}><Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /></div>
      ) : (
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3" role="status">
          <MapPin className="w-4 h-4 text-slate-400 flex-shrink-0" aria-hidden="true" />
          <p className="flex-1 min-w-0 text-xs text-slate-600 leading-snug">{t('We couldn’t find this address on the map.')}</p>
          <button type="button" onClick={() => setPicking(true)} className={LINK} data-testid="branch-place-set">{t('Set the pin')}</button>
        </div>
      )}
      {place && (
        <div className="flex items-start justify-between gap-3">
          <p className="text-[11px] text-slate-500 leading-snug">{looking ? t('Looking up your address…') : t('Shoppers near you will find you here. Is the pin on your door?')}</p>
          <button type="button" onClick={() => setPicking(true)} className={LINK} data-testid="branch-place-move">{t('Move the pin')}</button>
        </div>
      )}
      {picking && (
        <ShopPlacePicker shop={shop} place={place ? { set: true, lng: place.at[0], lat: place.at[1], exact: true, area: place.area } : null} address={address} country={country}
          save={async (spot) => updateFormData({ place: { at: spot.at, area: spot.area, by: 'hand', ...(place?.door && key === placeFor && { door: place.door }) }, placeFor: key })}
          onSaved={() => setPicking(false)} onClose={() => setPicking(false)} />
      )}
    </div>
  );
}
