import React, { Suspense, lazy, useCallback, useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import { findAddress } from '@/lib/addressSearch';
import { canLocate, hereNow, lastSeen } from '@/lib/whereabouts';
import { useBackToClose } from '@/lib/useBackToClose';
import { useAppText } from '@/lib/appText';
import { explainError } from '@/lib/plainError';
import { sectorOf } from '@/home/sectors';
import '@/home/place.css';

const PlacePage = lazy(() => import('@/components/home/PlacePage'));

// each of Sellio's countries, whole
const LAND = { Singapore: { at: [103.82, 1.345], zoom: 10 }, Malaysia: { at: [102.2, 4.1], zoom: 6 }, Indonesia: { at: [109.5, -5.5], zoom: 5 }, Philippines: { at: [122, 12], zoom: 4.9 }, Vietnam: { at: [107, 16.2], zoom: 4.8 } };

/**
 * Where the map opens, before its address or their phone is looked up (PlacePicker.jsx). The place the shop has already;
 * else over the part of Singapore its address is in, or round the person if Sellio knows where they are; else over the
 * whole country. Only the first is close enough to save.
 */
export function openingView({ place, address, country, you }) {
  if (place?.set || place?.off) return { at: [place.lng, place.lat], zoom: place.exact ? 17.6 : 14.7 }; // (by area only: near, but not to be saved as it is)
  const near = (country === 'Singapore' && sectorOf(address)) || you;
  return near ? { at: near, zoom: 13.2 } : LAND[country] || LAND.Singapore;
}

/** "Where is your shop?", from the card on Home and from Settings. shop, place, save: lib/shopPlace.js. */
export default function ShopPlacePicker({ shop, place, address = '', country, save, onSaved, onClose }) {
  const { t } = useAppText('explore');
  useBackToClose(true, onClose);
  const start = useMemo(() => openingView({ place, address, country, you: lastSeen() }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const find = useCallback((words, near) => findAddress(words, { country, near }), [country]);
  return (
    <Suspense fallback={<div className="pp-wait" role="status" aria-label={t('Loading the map')}><Loader2 size={26} className="pp-spin" aria-hidden="true" /></div>}>
      <PlacePage shop={shop} start={start} placed={!!(place?.set || place?.off)} address={address} find={find} locate={canLocate() ? hereNow : null} onClose={onClose} onSave={async (spot) => { try { await save(spot); } catch (e) { throw new Error(explainError(e, { title: t('Couldn’t save your place'), t }).description); } onSaved?.(); }} />
    </Suspense>
  );
}
