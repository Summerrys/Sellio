import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, MapPin, Play } from 'lucide-react';
import { CartBadge } from '@/components/explore/CartButton';
import { ItemImage, formatPrice, listingUrl } from '@/components/explore/shared';
import { useCartCount } from '@/lib/shopCart';
import { useAppText } from '@/lib/appText';
import all from './pictures/icons/all.svg';
import food from './pictures/icons/food.svg';
import goods from './pictures/icons/goods.svg';
import homes from './pictures/icons/homes.svg';
import merchants from './pictures/icons/merchants.svg';
import likes from './pictures/icons/likes.svg';
import cartful from './pictures/icons/cart.svg';
import purchases from './pictures/icons/purchases.svg';
import scan from './pictures/icons/scan.svg';
import gift from './pictures/icons/gift.svg';

// What Home shows under its search bar, over the map: Explore's five categories (they also choose the pins), the
// shortcuts from Me, the way into the game, and what is for sale close by. The two rows are small filled pictures in
// colour, one grid (Alvin, 31 Dec 2026: "make it look like how Meituan uses their icons"); they are Sellio's own.
const KIND = { all, food, goods, home: homes, merchants };
const Picture = ({ src, size }) => <img src={src} alt="" width={size} height={size} draggable="false" />;

// (a long label breaks after its slash, not inside a word: “Makanan/” “minuman”)
const whole = (label) => label.split('/').map((part, i) => (i ? <React.Fragment key={i}>/<wbr />{part}</React.Fragment> : part));

export function KindRow({ kind, kinds, onKind }) {
  const { t, language } = useAppText('explore');
  return (
    <div className={`hf-row${/ms|id/.test(language) ? ' long' : ''}`} role="tablist" aria-label={t('Filter listings')}>
      {kinds.map(({ key, label }) => {
        return (
          <button key={key} type="button" role="tab" aria-selected={kind === key} className="hf-kind" onClick={() => onKind(key)}>
            <i><Picture src={KIND[key] || all} size={34} /></i><span>{whole(t(label))}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ToolRow({ onScan }) {
  const { t, language } = useAppText('explore');
  const cart = useCartCount();
  const tool = (picture, label) => <><i><Picture src={picture} size={29} />{picture === cartful && <CartBadge count={cart} look="round" />}</i><span>{label}</span></>;
  return (
    <nav className={`hf-row tools${onScan ? '' : ' four'}${/ms|id/.test(language) ? ' long' : ''}`} aria-label={t('Shortcuts')}>
      <Link className="hf-tool" to="/explore/likes">{tool(likes, t('Likes'))}</Link>
      <Link className="hf-tool" to="/explore/cart">{tool(cartful, t('Cart'))}</Link>
      <Link className="hf-tool" to="/explore/purchases">{tool(purchases, t('Purchases'))}</Link>
      {onScan && <button type="button" className="hf-tool" onClick={onScan} data-testid="home-scan">{tool(scan, t('Scan'))}</button>}
      <Link className="hf-tool" to="/refer">{tool(gift, t('Refer & earn'))}</Link>
    </nav>
  );
}

// The game, offered the way a trip is: what is waiting there, Later and Play.
export function WorldCard({ picture, line, onPlay, onLater }) {
  const { t } = useAppText('explore');
  return (
    <section className="hf-world" aria-label={t('Sellio World')}>
      <img src={picture} alt="" width="64" height="64" draggable="false" />
      <div><b>{t('Sellio World')}</b><small>{line}</small></div>
      <button type="button" className="hf-later" onClick={onLater}>{t('Later')}</button>
      <button type="button" className="hf-play" onClick={onPlay} data-testid="home-play"><Play size={15} fill="currentColor" aria-hidden="true" />{t('Play')}</button>
    </section>
  );
}

// For a seller whose shop isn't on the map yet: in the game card's place, until they add it or put it off. pin: a
// picture of theirs.
export function PlacePrompt({ pin, onAdd, onLater }) {
  const { t } = useAppText('explore');
  return (
    <section className="hf-world hf-spot" aria-label={t('Put your shop on the map')} data-testid="home-spot">
      <i aria-hidden="true"><img src={pin} alt="" draggable="false" /></i>
      <div><b>{t('Put your shop on the map')}</b><small>{t('Shoppers near you can’t see it yet')}</small></div>
      <button type="button" className="hf-later" onClick={onLater}>{t('Later')}</button>
      <button type="button" className="hf-play" onClick={onAdd} data-testid="home-spot-add"><MapPin size={15} strokeWidth={2.4} aria-hidden="true" />{t('Add')}</button>
    </section>
  );
}

// items: null while they load.
export function NearRow({ title, items, away, onAll, tall = false }) {
  const { t } = useAppText('explore');
  if (items && !items.length) return null;
  return (
    <section className={`hf-near${tall ? ' tall' : ''}`} aria-labelledby="hf-near">
      <header><h2 id="hf-near">{title}</h2>{onAll && <button type="button" onClick={onAll}>{t('See all')}<ChevronRight size={16} aria-hidden="true" /></button>}</header>
      <div className="hf-cards" aria-busy={!items || undefined}>
        {!items && [0, 1, 2, 3].map((i) => <span key={i} className="hf-card hf-ghost" aria-hidden="true"><i className="hf-photo" /><span className="hf-words"><b /><em /></span></span>)}
        {items?.map((i) => (
          <Link key={i.product_id} to={listingUrl(i.product_id)} className="hf-card" draggable="false">
            <ItemImage src={i.image_url} name={i.product_name} className="hf-photo" />
            <span className="hf-words"><b>{i.product_name}</b><small className="hf-shop">{i.shop_name}</small><em>{formatPrice(i.price, i.currency)}</em>{away(i.shop_id) && <small><MapPin size={11} strokeWidth={2.4} aria-hidden="true" />{away(i.shop_id)}</small>}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
