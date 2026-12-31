import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Map as MapIcon, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import ShopPlacePicker from '@/components/home/ShopPlacePicker';
import { useAppUser } from '@/lib/AppUserContext';
import { N_, useAppText } from '@/lib/appText';
import { showError } from '@/lib/plainError';
import { shopOnMap, useShopPlace } from '@/lib/shopPlace';
import { useShopPlacesOpen, useWorldHome } from '@/lib/worldAccess';
import { useShopNotice } from '@/lib/shopNotice';
import '@/home/place.css';

// A shop's place on the map of Sellio's Home, in its settings: a business's under its address (Location & Contact),
// a home seller's at the top of Selling. Saved by itself, as soon as it is chosen. Sellers have it before shoppers have the
// map (lib/worldAccess.js), so until then it says that the map is on its way.
// asked: they came to set it (a notification's link, pages/TenantSettings.jsx), so it opens by itself, unless the shop
// has a place; onAsked() when that is done.
export default function MapPlaceSetting({ tenant, canEdit = true, asked = false, onAsked }) {
  const { t } = useAppText();
  const { appUser } = useAppUser() || {};
  const open = useShopPlacesOpen(), mapIsHome = useWorldHome();
  const { place, save, hide, show } = useShopPlace(tenant?.id, open && !!appUser);
  const paused = !!useShopNotice(tenant?.id)?.paused;
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (asked && place !== undefined) { if (place && !place.set && !place.off && canEdit && !paused) setPicking(true); onAsked?.(); } }, [asked, place]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open || !tenant || place === null) return null; // (not there yet, or not theirs to change)
  const shop = shopOnMap(tenant, place), home = shop.type === 'home', soon = !mapIsHome;
  const change = async (how, done) => { setBusy(true); try { await how(); toast.success(done); } catch (e) { showError(e, t('Couldn’t change your place on the map'), { t }); } finally { setBusy(false); } };
  const isOn = soon ? t('Your place is saved') : t('{shop} is on the map', { shop: shop.name });
  return (
    <div className="ps" data-testid="map-place">
      <div className="ps-top">
        <i aria-hidden="true"><MapPin size={17} /></i>
        <div>
          <b>{t('Your place on Sellio’s map')}</b>
          <small>{soon ? t('Shoppers will soon see the shops near them on a map. Set your place now and yours is there from the first day.') : home ? t('Shoppers near you see your shop when they open Sellio, at the exact spot you choose.') : t('Shoppers near you see your shop when they open Sellio, with the way to your door.')}</small>
        </div>
      </div>
      {paused && (place?.set || place?.off) && <p className="ps-on off" data-testid="map-place-paused"><span>{t('Off the map while Sellio has your shop paused. Your place is kept.')}</span></p>}
      {!paused && place?.set && (
        <p className={`ps-on${place.on_sale && place.exact ? '' : ' wait'}`} data-testid="map-place-on">
          <span>
            {place.exact ? t(soon ? N_('Your place is set: {area}') : N_('On the map: {area}'), { area: place.area || (home ? t('your spot') : t('your door')) }) : home ? t('On the map by area only. Move it to your exact spot.') : t('On the map by area. Set your door for directions.')}
            {!place.on_sale && ` ${t('It shows once you have an item for sale.')}`}
          </span>
        </p>
      )}
      {!paused && place?.off && <p className="ps-on off" data-testid="map-place-off-note"><span>{t('Off the map. Your place is kept, so you can put it back.')}</span></p>}
      <div className="ps-go">
        {paused ? null : place === undefined ? <button type="button" disabled aria-busy="true"><Loader2 size={18} className="pp-spin" aria-hidden="true" /><span className="sr-only">{t('Loading…')}</span></button> : (
          <>
            {place.off && <button type="button" className="ps-main" onClick={() => change(show, isOn)} disabled={!canEdit || busy} data-testid="map-place-back">{t('Put it back')}</button>}
            <button type="button" className={place.set || place.off ? '' : 'ps-main'} onClick={() => setPicking(true)} disabled={!canEdit} data-testid="map-place-set">{place.set ? t('Move it') : place.off ? t('Choose another place') : t('Set your place')}</button>
            {place.set && place.on_sale && mapIsHome && <Link to="/explore" state={{ shop: shop.id }} data-testid="map-place-see"><MapIcon size={16} aria-hidden="true" />{t('See it on the map')}</Link>}
            {place.set && <button type="button" className="ps-off" onClick={() => change(hide, t('{shop} is off the map', { shop: shop.name }))} disabled={!canEdit || busy} data-testid="map-place-off">{t('Take it off')}</button>}
          </>
        )}
      </div>
      {picking && (
        <ShopPlacePicker shop={shop} place={place} address={home ? '' : tenant.address} country={tenant.country} save={save} onClose={() => setPicking(false)}
          onSaved={() => { setPicking(false); toast.success(isOn); }} />
      )}
    </div>
  );
}
