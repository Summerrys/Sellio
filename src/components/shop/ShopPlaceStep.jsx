import React, { Suspense, lazy, useState } from 'react';
import { Eye, Lock, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import PlaceSketch from '@/components/home/PlaceSketch';
import ShopPlacePicker from '@/components/home/ShopPlacePicker';
import { useAppText } from '@/lib/appText';
import { shopOnMap } from '@/lib/shopPlace';

const PlaceGlimpse = lazy(() => import('@/components/home/PlaceGlimpse').catch(() => ({ default: () => null }))); // (the map itself, only once there is a place to show; the step does without it)

// A home seller's place on the map of Sellio's Home, asked for while they set up their shop (pages/ShopSetup.jsx; Alvin,
// 31 Dec 2026), so that nobody has to find it in Settings. place, save: lib/shopPlace.js.
export default function ShopPlaceStep({ tenant, place, save, buttonStyle }) {
  const { t } = useAppText();
  const [picking, setPicking] = useState(false);
  const shop = shopOnMap(tenant, place), set = !!place?.set;
  return (
    <div className="space-y-4" data-testid="setup-place">
      {set
        ? <Suspense fallback={<div className="h-44 w-full rounded-xl border border-slate-200 bg-slate-100" />}><PlaceGlimpse shop={shop} at={[place.lng, place.lat]} area={place.area} /></Suspense>
        : <PlaceSketch shop={shop} />}
      {set ? (
        <div className="flex items-center gap-2.5 rounded-xl bg-slate-50 pl-3.5 pr-1.5 py-1.5">
          <span className="w-2 h-2 rounded-full bg-green-600 flex-shrink-0" aria-hidden="true" />
          <span className="flex-1 min-w-0 text-sm leading-snug font-medium text-slate-900">{t('Your place is set: {area}', { area: place.area || t('your spot') })}</span>
          <button type="button" onClick={() => setPicking(true)} className="h-9 px-2.5 text-sm font-semibold text-blue-600 whitespace-nowrap" data-testid="setup-place-move">{t('Move it')}</button>
        </div>
      ) : (
        <>
          <Button className="w-full h-11 text-white gap-1.5" style={buttonStyle} onClick={() => setPicking(true)} data-testid="setup-place-set">
            <MapPin className="w-4 h-4" />{' '}{t('Set your place')}
          </Button>
          <ul className="space-y-2.5 pt-1 text-[13px] leading-snug text-slate-600">
            <li className="flex gap-2.5"><Eye className="w-4 h-4 mt-px flex-shrink-0 text-slate-400" aria-hidden="true" /><span><b className="font-semibold text-slate-800">{t('Everyone can see this spot.')}</b>{' '}{t('If you’d rather not show your home, put the pin nearby.')}</span></li>
            <li className="flex gap-2.5"><Lock className="w-4 h-4 mt-px flex-shrink-0 text-slate-400" aria-hidden="true" /><span><b className="font-semibold text-slate-800">{t('Your collection address stays private.')}</b>{' '}{t('Buyers see it only after you accept their order.')}</span></li>
          </ul>
        </>
      )}
      {picking && <ShopPlacePicker shop={shop} place={place} country={tenant.country} save={save} onClose={() => setPicking(false)} onSaved={() => setPicking(false)} />}
    </div>
  );
}
