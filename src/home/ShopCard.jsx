import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Footprints, Navigation, PauseCircle, X } from 'lucide-react';
import { ItemImage, ShopAvatar, formatPrice, listingUrl, storeUrl } from '@/components/explore/shared';
import { useAppText } from '@/lib/appText';

// A shop tapped on the map. A merchant's place is its door, so there are directions to it; a home seller is a
// person's home, so only the area shows, and the card says so.
export default function ShopCard({ shop, items = [], onClose, onDirections, onWalk = null, onHeight, adminLink = null }) {
  const { t } = useAppText('explore');
  const box = useRef(null), home = shop.type === 'home';
  useEffect(() => { onHeight?.(box.current?.offsetHeight || 0); return () => onHeight?.(0); }, [shop.id, onHeight]);
  return (
    <section className="hm-shop" ref={box} role="dialog" aria-label={shop.name} data-testid="home-shop">
      <button type="button" className="hm-x" onClick={onClose} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button>
      <div className="hm-shop-top">
        <ShopAvatar name={shop.name} logo={shop.logo} size={50} />
        <div>
          <h2>{shop.name}</h2>
          <p><span className={home ? 'tag home' : 'tag'}>{home ? t('Home seller') : t('Shop')}</span>{!home && shop.what && <span>{shop.what}</span>}{!shop.exact && shop.area && <span>{shop.area}</span>}{shop.away && <span>{shop.away}</span>}</p>
          {(shop.open || home) && <p className="quiet">{home ? t('Shown by area only. The seller tells you where to collect.') : shop.open}</p>}
        </div>
      </div>
      {items.length > 0 && (
        <div className="hm-shop-items">
          {items.slice(0, 3).map((i) => (
            <Link key={i.id} to={listingUrl(i.id)} draggable="false"><ItemImage src={i.image_url} name={i.name} className="hf-photo" /><b>{formatPrice(i.price, shop.currency)}</b><small>{i.name}</small></Link>
          ))}
        </div>
      )}
      <div className="hm-shop-go">
        <Link className="hm-main" to={storeUrl(shop.slug)}>{t('Visit shop')}</Link>
        {shop.exact && <button type="button" onClick={onDirections}><Navigation size={17} aria-hidden="true" />{t('Directions')}</button>}
        {onWalk && <button type="button" onClick={onWalk} title={t('Walk there in Sellio World')}><Footprints size={17} aria-hidden="true" />{home ? t('Visit in the game') : t('In the game')}</button>}
      </div>
      {adminLink && <Link className="hm-shop-admin" to={adminLink} data-testid="home-shop-pause"><PauseCircle size={16} aria-hidden="true" />{t('Pause this shop')}<small>{t('Sellio admin')}</small></Link>}
    </section>
  );
}
