import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Share2, MessageCircle, ShoppingCart, Heart, Store, MapPin, Truck, CalendarClock,
  ChevronLeft, ChevronRight, ChevronUp, Pencil, X, EyeOff, MoreHorizontal,
} from 'lucide-react';
import { toast } from 'sonner';
import { exploreItem, exploreSimilar, getChatUser } from '@/lib/chat';
import { rememberReturnPath } from '@/lib/authNavigation';
import { handOverBackStep, useBackToClose } from '@/lib/useBackToClose';
import { useRatingSummaries } from '@/lib/ratings';
import { likeErrorMessage, likesText, needsSignIn, noteLikes, setListingLike } from '@/lib/likes';
import {
  CART_FULL, addToShopCart, cartLineKey, ensureInShopCart, heldInCart, lineRoom, readShopCart, stockLeft, stockLimit, useCartCount,
} from '@/lib/shopCart';
import { useStockInfo } from '@/lib/stockInfo';
import { descriptionTexts, firstWords, foodTexts, fromPlainText, photoCount } from '@/lib/richDescription';
import { useContentTranslations } from '@/lib/LanguageContext';
import { shopCountry } from '@/lib/countries';
import { RatingPill, RatingSheet } from '@/components/ratings/RatingParts';
import RichDescription from '@/components/rich/RichDescription';
import FoodDetails from '@/components/rich/FoodDetails';
import ShareSheet from './ShareSheet';
import ItemOptionsSheet from './ItemOptionsSheet';
import BlockedSeller from './BlockedSeller';
import SellerSheet from './SellerSheet';
import { CartBadge, cartLabel } from './CartButton';
import {
  BRAND_COLOR, BRAND_GRADIENT, BOTTOM_INSET, PUBLIC_ORIGIN, hideScrollbar, formatPrice, timeAgo,
  ShopAvatar, ItemImage, storeUrl, listingUrl, chatUrl, newChatUrl, goBack,
} from './shared';
import ZoomableImage from '@/components/ui-custom/ZoomableImage';
import { SampleTag, PhotoCredit } from '@/components/ui-custom/PhotoCredit';
import { creditFor } from '@/lib/samplePhotos';
import { applyPageMeta, hasEdgeHead, SITE, snippet } from '@/lib/pageMeta';
import LoadingShapes from '@/components/ui-custom/LoadingShapes';
import { useAppText, N_ } from '@/lib/appText';
import { useBlockedSellers } from '@/lib/sellerBlocks';

// One Explore listing, and the items like it under it (Alvin, 29 Nov 2026): the item fills the
// screen but for the top of the next similar item, and swiping up brings that one in
// (explore_similar), on and on. Each item has its own Like, Chat, Add to cart and Buy now under
// it, as Taobao has them. The address follows the item on screen, so Back from a chat or the shop
// comes back to it. A tap on its photos or Details opens the whole listing: its photos, the
// description with its photos and labels, food details, deal options, the shop and more from it,
// with the same buttons at the bottom.
// Buyers: Like (the heart; its count shows to everyone), Chat, Add to cart and Buy now, for that
// item. The cart is that shop's own cart (shopCart.js); Buy now puts the item in it and
// opens the shop's checkout. Both open a sheet first to choose how many (and the item's options:
// sizes, add-ons), as on Shopee (Alvin, 23 Nov 2026). The ⋯ reports the item or blocks its seller
// (Alvin, 30 Dec 2026; SellerSheet.jsx).

const LIKE_RED = '#e11d48';
const SIMILAR_PAGE = 8;
// How much of the next item shows under the one on screen: the black band and the top of its
// photo (Alvin, 29 Nov 2026: smaller, so the item on screen shows more). An item's photos take
// what its words and buttons leave.
const PEEK = 72;
const CARD_MIN_HEIGHT = `calc(100dvh - ${PEEK}px)`;
// Each item is a white card with rounded corners on a black page, a black band between one and
// the next, as Shopee has it (Alvin, 29 Nov 2026: "the black background that visually helps users
// to know it's a second item"). The first one starts at the top of the screen.
const feedCard = (first) => `sellio-feed-card bg-white rounded-2xl overflow-hidden flex flex-col${first ? '' : ' mt-2.5'}`;

// t, locale: the screen's own (lib/appText.js).
function listedLabel(iso, t) {
  const ago = timeAgo(iso, t);
  return ago ? t('Listed {ago}', { ago: `${ago.charAt(0).toLowerCase()}${ago.slice(1)}` }) : '';
}

function sinceLabel(iso, t, locale) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : t('On Sellio since {date}', { date: d.toLocaleDateString(locale, { month: 'short', year: 'numeric' }) });
}

// Marked here (N_), shown through t().
function shopKind(shop) {
  if (shop?.type === 'individual') return N_('Home seller');
  const v = String(shop?.industry || '').toLowerCase();
  if (/f.?b|cafe|restaurant|food|beverage/.test(v)) return N_('Food/drinks');
  if (/retail|fashion|electronics/.test(v)) return N_('Retail');
  return N_('Merchant');
}

function dealOptions(selling, currency, t) {
  if (!selling) return [];
  const out = [];
  // `selling` is this item's own (explore_item): how its shop sells, unless the item differs.
  const collects = !!selling.collection?.enabled;
  const delivers = !!selling.delivery?.enabled;
  if (collects) {
    out.push({ icon: MapPin, title: delivers ? t('Collection') : t('Collection only'), detail: selling.collection.area || t('Arrange with the seller') });
  }
  if (delivers) {
    const fee = Number(selling.delivery.fee) || 0;
    const extra = selling.delivery.fee_mode === 'extra';
    const freeAbove = extra && Number(selling.delivery.free_above) > 0 ? formatPrice(selling.delivery.free_above, currency) : null;
    let detail;
    if (extra && fee > 0) {
      const vars = { fee: formatPrice(fee, currency), amount: freeAbove };
      detail = freeAbove ? t('{fee} delivery fee · free above {amount}', vars) : t('{fee} delivery fee', vars);
    } else {
      detail = freeAbove ? t('Delivery included · free above {amount}', { amount: freeAbove }) : t('Delivery included');
    }
    out.push({ icon: Truck, title: collects ? t('Delivery') : t('Delivery only'), detail });
  }
  if (selling.preorder?.enabled) {
    const days = Number(selling.preorder.min_days) || 1;
    out.push({ icon: CalendarClock, title: t('Pre-order'), detail: days === 1 ? t('Order at least 1 day ahead') : t('Order at least {days} days ahead', { days }) });
  }
  return out;
}

// The words of the food details panel (components/rich/FoodDetails.jsx), marked here.
const FOOD_WORDS = {
  title: N_('Food details'), contains: N_('Contains:'), portion: N_('Portion'), keeps: N_('Keeps for'), ingredients: N_('Ingredients'),
  spice0: N_('Not spicy'), spice1: N_('Mildly spicy'), spice2: N_('Spicy'), spice3: N_('Very spicy'),
  egg: N_('Egg'), milk: N_('Milk'), peanuts: N_('Peanuts'), tree_nuts: N_('Tree nuts'), gluten: N_('Gluten'),
  shellfish: N_('Shellfish'), fish: N_('Fish'), soy: N_('Soy'), sesame: N_('Sesame'),
  halal_certified: N_('Halal-certified'), no_pork_no_lard: N_('No pork, no lard'), vegetarian: N_('Vegetarian'), vegan: N_('Vegan'),
};

function RoundButton({ label, onClick, solid = 1, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="relative w-10 h-10 rounded-full flex items-center justify-center text-slate-900 active:scale-95 transition-transform"
      style={{
        background: `rgba(255,255,255,${0.92 * solid})`,
        boxShadow: solid > 0.05 ? `0 1px 6px rgba(15,23,42,${0.18 * solid})` : 'none',
      }}
    >
      {children}
    </button>
  );
}

function CartPlusIcon(props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <circle cx="8" cy="21" r="1" />
      <circle cx="19" cy="21" r="1" />
      <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
      <path d="M13.6 8.8v5" />
      <path d="M11.1 11.3h5" />
    </svg>
  );
}

// Like and Chat in the bottom bar: an icon with its word under it.
function BarIconButton({ label, pressed, onClick, caption, captionColor = '#334155', disabled = false, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      className="w-[52px] h-[52px] flex-shrink-0 rounded-xl flex flex-col items-center justify-center gap-[3px] text-slate-700 active:scale-95 transition-transform disabled:opacity-40"
    >
      {children}
      <span className="text-[11px] font-semibold leading-none" style={{ color: captionColor }}>{caption}</span>
    </button>
  );
}

// Like, Chat, Add to cart and Buy now for one item: under it in the feed, and at the bottom of
// its whole listing. The seller sees Edit listing and View in shop on their own item.
function ItemBar({ item, shop, like, isOwn, priceText, onLike, onChat, onAddToCart, onBuyNow }) {
  const { t } = useAppText('explore');
  if (item && isOwn) {
    return (
      <div className="px-4 py-2 flex gap-3">
        <Link
          to={`/explore/listings?edit=${encodeURIComponent(item.id)}`}
          className="flex-1 h-[52px] rounded-xl border-2 text-[15px] font-semibold inline-flex items-center justify-center gap-2"
          style={{ borderColor: BRAND_COLOR, color: BRAND_COLOR }}
        >
          <Pencil className="w-4 h-4" />{' '}{t('Edit listing')}
        </Link>
        <Link
          to={storeUrl(shop.slug)}
          className="flex-1 h-[52px] rounded-xl text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2"
          style={{ background: BRAND_GRADIENT }}
        >
          <Store className="w-4 h-4" />{' '}{t('View in shop')}
        </Link>
      </div>
    );
  }
  return (
    <div className="px-3 py-2 flex items-center gap-1" data-testid="buyer-bar">
      <BarIconButton
        label={like.liked ? t('Unlike this listing') : t('Like this listing')}
        pressed={like.liked}
        onClick={onLike}
        caption={like.liked ? t('Liked') : t('Like')}
        captionColor={like.liked ? '#be123c' : '#334155'}
        disabled={!item}
      >
        <Heart className="w-[23px] h-[23px]" fill={like.liked ? LIKE_RED : 'none'} color={like.liked ? LIKE_RED : '#334155'} aria-hidden="true" />
      </BarIconButton>
      <BarIconButton label={t('Chat with the seller')} onClick={onChat} caption={t('Chat')} disabled={!item}>
        <MessageCircle className="w-[23px] h-[23px]" aria-hidden="true" />
      </BarIconButton>
      {item?.sold_out ? (
        <span className="ml-1 flex-1 h-12 rounded-[14px] bg-slate-100 text-slate-500 text-[15px] font-semibold inline-flex items-center justify-center">
          {t('Sold out')}
        </span>
      ) : (
        <>
          <button
            type="button"
            onClick={onAddToCart}
            disabled={!item}
            aria-label={t('Add to cart')}
            className="ml-1 w-[60px] h-12 flex-shrink-0 rounded-[14px] flex items-center justify-center active:scale-95 transition-transform disabled:opacity-40"
            style={{ background: 'rgb(var(--color-primary, 59 130 246) / 0.14)', color: BRAND_COLOR }}
          >
            <CartPlusIcon className="w-6 h-6" style={{ width: 24, height: 24 }} />
          </button>
          <button
            type="button"
            onClick={onBuyNow}
            disabled={!item}
            className="ml-1 flex-1 min-w-0 h-12 rounded-[14px] text-white flex flex-col items-center justify-center leading-tight active:scale-[0.98] transition-transform disabled:opacity-60"
            style={{ background: BRAND_GRADIENT }}
          >
            <span className="text-[15px] font-bold">{t('Buy now')}</span>
            <span className="text-[11px] font-medium">{priceText}</span>
          </button>
        </>
      )}
    </div>
  );
}

// "Added to cart · View cart" and the like, near the bottom of the screen.
function useNotice() {
  const [notice, setNotice] = useState(null);
  const timer = useRef(0);
  const show = useCallback((text, action = null) => {
    clearTimeout(timer.current);
    setNotice({ text, action, at: Date.now() });
    timer.current = setTimeout(() => setNotice(null), action ? 4000 : 2500);
  }, []);
  const hide = useCallback(() => { clearTimeout(timer.current); setNotice(null); }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [notice, show, hide];
}

function PhotoViewer({ images, start, name, onClose }) {
  const { t } = useAppText('explore');
  const scroller = useRef(null);
  const [index, setIndex] = useState(start);
  const [zoomed, setZoomed] = useState(false); // a zoomed photo is dragged around, not swiped past
  useBackToClose(true, onClose);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = start * el.clientWidth;
  }, [start]);
  return (
    <div role="dialog" aria-modal="true" aria-label={t('Photos of {name}', { name })} className="fixed inset-0 z-[60] bg-black flex flex-col" data-pull-refresh-block>
      <div className="flex items-center justify-between px-3 text-white" style={{ paddingTop: 'env(safe-area-inset-top, 0px)', height: 'calc(56px + env(safe-area-inset-top, 0px))' }}>
        <span className="text-sm font-semibold pl-2">{images.length > 1 ? `${index + 1} / ${images.length}` : ''}</span>
        <button type="button" onClick={onClose} aria-label={t('Close photos')} autoFocus className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-white/10">
          <X className="w-6 h-6" />
        </button>
      </div>
      <div
        ref={scroller}
        className={`flex-1 flex snap-x snap-mandatory ${zoomed ? 'overflow-hidden' : 'overflow-x-auto'}`}
        style={hideScrollbar}
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
      >
        {images.map((src) => (
          <div key={src} className="w-full h-full flex-shrink-0 snap-center">
            <ZoomableImage src={src} className="w-full h-full" imgClassName="max-w-full max-h-full object-contain" onZoomChange={setZoomed} />
          </div>
        ))}
      </div>
      <div style={{ height: BOTTOM_INSET }} />
    </div>
  );
}

// The item's photos, swiped sideways; fills the space its card gives it. onShown(index): the
// photo on screen (its card credits a sample photo's photographer).
function Gallery({ images, name, onOpen, credits, onShown, shade = true }) {
  const { t } = useAppText('explore');
  const scroller = useRef(null);
  const [index, setIndex] = useState(0);
  useEffect(() => { onShown?.(index); }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (step) => {
    const el = scroller.current;
    if (!el) return;
    const next = Math.min(images.length - 1, Math.max(0, index + step));
    el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
  };
  const credit = creditFor(credits, images[index]);
  return (
    <div className="relative bg-slate-100 h-full">
      <div
        ref={scroller}
        className="flex h-full overflow-x-auto snap-x snap-mandatory"
        style={hideScrollbar}
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
      >
        {images.length ? images.map((src, i) => (
          <button
            key={src}
            type="button"
            onClick={() => onOpen(i)}
            aria-label={t('Open photo {number} of {total}', { number: i + 1, total: images.length })}
            className="w-full h-full flex-shrink-0 snap-center block"
          >
            <img src={src} alt={i === 0 ? name : ''} loading={i === 0 ? 'eager' : 'lazy'} decoding="async" className="sellio-photo w-full h-full object-cover" />
          </button>
        )) : (
          <ItemImage name={name} className="w-full h-full text-7xl" />
        )}
      </div>
      {/* Keeps the phone's status bar and the floating buttons readable on bright photos (the
          item at the top; not on the next one showing under it). */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/35 via-black/10 to-transparent transition-opacity duration-200"
        style={{ height: 'calc(96px + env(safe-area-inset-top, 0px))', opacity: shade ? 1 : 0 }}
      />
      {images.length > 1 && (
        <>
          <span className="absolute right-3 bottom-3 text-xs font-semibold text-white bg-black/55 rounded-full px-2.5 py-1">
            {index + 1}/{images.length}
          </span>
          <div className="hidden md:flex absolute inset-y-0 left-2 items-center">
            <button type="button" onClick={() => go(-1)} disabled={index === 0} aria-label={t('Previous photo')} className="w-9 h-9 rounded-full bg-white/90 shadow flex items-center justify-center disabled:opacity-0">
              <ChevronLeft className="w-5 h-5" />
            </button>
          </div>
          <div className="hidden md:flex absolute inset-y-0 right-2 items-center">
            <button type="button" onClick={() => go(1)} disabled={index === images.length - 1} aria-label={t('Next photo')} className="w-9 h-9 rounded-full bg-white/90 shadow flex items-center justify-center disabled:opacity-0">
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </>
      )}
      {/* A sample photo (Pixabay, or Unsplash before 20 Nov 2026): marked (its card credits the photographer, with links) */}
      {credit && <SampleTag style={{ left: 12, bottom: 12 }} />}
    </div>
  );
}

function Skeleton() {
  return (
    <div className="max-w-2xl mx-auto bg-white min-h-screen animate-pulse" aria-hidden="true">
      <div className="aspect-square bg-slate-200" />
      <div className="p-4 space-y-3">
        <div className="h-7 w-28 rounded bg-slate-200" />
        <div className="h-5 w-3/4 rounded bg-slate-200" />
        <div className="h-4 w-24 rounded bg-slate-200" />
      </div>
    </div>
  );
}

// An item with a rich description (words and photos), not only plain words.
const hasDoc = (item) => Array.isArray(item?.description_doc?.blocks) && item.description_doc.blocks.length > 0;
// Its plain description exactly as saved (what translateContent checks against the menu).
const plainWords = (item) => (typeof item?.description === 'string' ? item.description : '');
// A text's first line with words in it.
const firstLine = (text) => String(text || '').split('\n').map((line) => line.trim()).find(Boolean) || '';

// The deal line on the card: how the buyer gets it, with the collection area.
function dealLine(selling, t) {
  if (!selling) return '';
  const parts = [];
  if (selling.collection?.enabled) parts.push(selling.collection.area ? `${t('Collection')} · ${selling.collection.area}` : t('Collection'));
  if (selling.delivery?.enabled) parts.push(t('Delivery'));
  if (selling.preorder?.enabled) parts.push(t('Pre-order'));
  return parts.join(' · ');
}

// One item in the feed: its photos, shop, price, name, Details and how to get it, then its own
// buttons (bar). Its photos or Details open the whole listing. A similar item not loaded yet shows
// what the similar list gave (photo, name, price). swipeHint: on the next item's photo, under the
// first one, until the person swipes.
function ListingCard({ entry, preview, first, onTop, rating, like, onOpenListing, bar, swipeHint, translate }) {
  const { t } = useAppText('explore');
  const [shownPhoto, setShownPhoto] = useState(0);
  const data = entry?.status === 'ready' ? entry.data : null;
  const item = data?.product;
  const shop = data?.shop;

  if (!item) {
    const name = preview?.product_name || '';
    return (
      <article className={feedCard(first)} style={{ minHeight: CARD_MIN_HEIGHT }} data-feed-card aria-busy="true">
        <div className="relative flex-1 bg-slate-100" style={{ minHeight: 200 }}>
          {preview?.image_url
            ? <img src={preview.image_url} alt={name} loading="lazy" decoding="async" className="sellio-photo absolute inset-0 w-full h-full object-cover" />
            : <div className="absolute inset-0 animate-pulse bg-slate-200" />}
          {swipeHint}
        </div>
        <div className="px-4 pt-3 pb-4 space-y-2">
          {preview ? (
            <>
              <p className="text-xs font-semibold text-slate-600 truncate">{preview.shop_name}</p>
              <p className="text-2xl font-bold text-slate-900">{formatPrice(preview.price, preview.currency)}</p>
              <p className="text-[17px] font-semibold text-slate-900 leading-snug line-clamp-2">{name}</p>
            </>
          ) : (
            <div className="animate-pulse space-y-2"><div className="h-4 w-32 rounded bg-slate-200" /><div className="h-7 w-24 rounded bg-slate-200" /><div className="h-5 w-3/4 rounded bg-slate-200" /></div>
          )}
          {entry?.status === 'missing' && <p className="text-sm text-slate-500">{t('This listing isn\'t available')}</p>}
        </div>
      </article>
    );
  }

  const images = item.images || [];
  const currency = shop.currency;
  const hasDiscount = item.compare_at_price != null && Number(item.compare_at_price) > Number(item.price);
  const percentOff = hasDiscount ? Math.round((1 - Number(item.price) / Number(item.compare_at_price)) * 100) : 0;
  // The line under Details: the description's first words (in the buyer's language once they're in).
  const opening = hasDoc(item) ? firstWords(item.description_doc) : plainWords(item);
  const words = firstLine(translate?.(opening)) || firstLine(opening);
  const photos = photoCount(item.description_doc);
  const name = translate?.(item.name) || item.name;
  const deal = dealLine(data.selling, t);
  const ownHidden = !!data.viewer?.is_own && data.visible === false;
  const credit = creditFor(item.image_credits, images[shownPhoto]);

  return (
    <article className={feedCard(first)} style={{ minHeight: CARD_MIN_HEIGHT }} data-feed-card data-testid="listing-card" aria-label={item.name}>
      <div className="relative flex-1" style={{ minHeight: 200 }}>
        <div className="absolute inset-0">
          <Gallery images={images} name={item.name} onOpen={() => onOpenListing()} credits={item.image_credits} onShown={setShownPhoto} shade={onTop} />
        </div>
        {swipeHint}
      </div>
      <div className="px-4 pt-3 pb-2">
        {credit && <div className="-mt-1.5 mb-1.5"><PhotoCredit credit={credit} /></div>}
        {ownHidden && (
          <div className="mb-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 flex gap-2 text-[13px] text-amber-900">
            <EyeOff className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <span>{t('Only you can see this. It shows on Explore once your shop is listed and the item is active.')}</span>
          </div>
        )}
        <Link to={storeUrl(shop.slug)} className="flex items-center gap-2 group">
          <ShopAvatar name={shop.name} logo={shop.logo_url} size={26} />
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-800">{shop.name}</span>
          <span className="flex-shrink-0 text-[13px] font-semibold inline-flex items-center" style={{ color: BRAND_COLOR }}>
            {t('Shop')}<ChevronRight className="w-4 h-4" />
          </span>
        </Link>
        <div className="mt-2 flex items-baseline flex-wrap gap-x-2 gap-y-1">
          <span className="text-2xl font-bold text-slate-900">{formatPrice(item.price, currency)}</span>
          {hasDiscount && (
            <>
              <span className="text-sm text-slate-400 line-through">{formatPrice(item.compare_at_price, currency)}</span>
              {percentOff > 0 && <span className="text-xs font-bold text-rose-600 bg-rose-50 rounded px-1.5 py-0.5">-{percentOff}%</span>}
            </>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          {item.sold_out && <span className="font-semibold text-red-700 bg-red-50 rounded-full px-2.5 py-1">{t('Sold out')}</span>}
          {rating && <RatingPill summary={rating} size={12} variant="bare" />}
          {like.likes > 0 && (
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700" data-testid={first ? 'like-count' : undefined}>
              <Heart className="w-3.5 h-3.5" fill={LIKE_RED} color={LIKE_RED} aria-hidden="true" />
              {likesText(like.likes, t)}
            </span>
          )}
          <span className="text-slate-500">{listedLabel(item.listed_at, t)}</span>
        </div>
        <h1 className="mt-1.5 text-[17px] font-semibold text-slate-900 leading-snug break-words line-clamp-2">{name}</h1>
        <button
          type="button"
          onClick={onOpenListing}
          className="mt-2 w-full flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-left"
          data-testid="open-listing"
        >
          <span className="text-sm font-semibold text-slate-900 flex-shrink-0">{t('Details')}</span>
          <span className="min-w-0 flex-1 truncate text-sm text-slate-500">
            {words || (photos > 0 ? (photos === 1 ? t('1 photo') : t('{count} photos', { count: photos })) : '')}
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400 flex-shrink-0" />
        </button>
        {deal && <p className="mt-2 text-[13px] text-slate-500 truncate">{deal}</p>}
      </div>
      {bar && <div className="border-t border-slate-100">{bar}</div>}
    </article>
  );
}

// The whole listing (a tap on an item's photos or Details in the feed): its photos, price and
// name, the description with its photos and labels, food details, deal options, the shop and more
// from it, with the item's buttons at the bottom (bar), as Taobao's item page (Alvin, 29 Nov 2026).
// Back (or the phone's Back) returns to the feed, at the same item.
function ListingFull({ data, rating, like, bar, cartItems, onClose, onShare, onMore, onCart, onOpenPhotos, translate }) {
  const { t, locale } = useAppText('explore');
  const [ratingOpen, setRatingOpen] = useState(false);
  const [shownPhoto, setShownPhoto] = useState(0);
  // Past the photos the top gets a white bar with the item's name, so the buttons never sit on words.
  const [past, setPast] = useState(false);
  useBackToClose(true, onClose);
  const item = data.product;
  const shop = data.shop;
  const currency = shop.currency;
  const isOwn = !!data.viewer?.is_own;
  const images = item.images || [];
  const name = translate?.(item.name) || item.name;
  const hasDiscount = item.compare_at_price != null && Number(item.compare_at_price) > Number(item.price);
  const percentOff = hasDiscount ? Math.round((1 - Number(item.price) / Number(item.compare_at_price)) * 100) : 0;
  const credit = creditFor(item.image_credits, images[shownPhoto]);
  const deals = dealOptions(data.selling, currency, t);
  // The description: its words and photos, or its plain words (each in the buyer's language once in).
  const plain = plainWords(item);
  const doc = hasDoc(item) ? item.description_doc : plain.trim() ? fromPlainText(translate?.(plain) || plain) : null;
  const more = data.more || [];
  const itemCount = Number(shop.item_count) || 0;
  const word = (key) => t(FOOD_WORDS[key]);
  const descriptionWords = {
    openPhoto: (n) => t('Open description photo {number}', { number: n }),
    label: (text) => t('Label: {text}', { text }),
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      className="fixed inset-0 z-[45] bg-white flex flex-col"
      data-pull-refresh-block
      data-testid="listing-full"
    >
      <div className="relative flex-1 min-h-0">
        <div
          className="absolute inset-0 overflow-y-auto overscroll-contain"
          data-full-scroll
          onScroll={(e) => { const now = e.currentTarget.scrollTop > e.currentTarget.clientWidth * 0.6; if (now !== past) setPast(now); }}
        >
          <div className="max-w-2xl mx-auto pb-6">
            <div className="aspect-square max-h-[42rem]">
              <Gallery images={images} name={item.name} onOpen={(i) => onOpenPhotos(images, i, item.name)} credits={item.image_credits} onShown={setShownPhoto} />
            </div>
            <section className="px-4 pt-3 pb-4">
              {credit && <div className="-mt-1.5 mb-1.5"><PhotoCredit credit={credit} /></div>}
              <div className="flex items-baseline flex-wrap gap-x-2 gap-y-1">
                <span className="text-2xl font-bold text-slate-900">{formatPrice(item.price, currency)}</span>
                {hasDiscount && (
                  <>
                    <span className="text-sm text-slate-400 line-through">{formatPrice(item.compare_at_price, currency)}</span>
                    {percentOff > 0 && <span className="text-xs font-bold text-rose-600 bg-rose-50 rounded px-1.5 py-0.5">-{percentOff}%</span>}
                  </>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                {item.sold_out && <span className="font-semibold text-red-700 bg-red-50 rounded-full px-2.5 py-1">{t('Sold out')}</span>}
                {rating && <RatingPill summary={rating} size={12} variant="bare" />}
                {like.likes > 0 && (
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                    <Heart className="w-3.5 h-3.5" fill={LIKE_RED} color={LIKE_RED} aria-hidden="true" />
                    {likesText(like.likes, t)}
                  </span>
                )}
                <span className="text-slate-500">{listedLabel(item.listed_at, t)}</span>
              </div>
              <h1 className="mt-1.5 text-[17px] font-semibold text-slate-900 leading-snug break-words">{name}</h1>
            </section>

            {isOwn && (
              <div className="mx-4 mb-4 flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200" data-testid="seller-likes">
                <span className="w-8 h-8 rounded-full bg-rose-50 flex items-center justify-center flex-shrink-0">
                  <Heart className="w-4 h-4" fill={LIKE_RED} color={LIKE_RED} aria-hidden="true" />
                </span>
                <span className="text-[13px] text-slate-700 leading-snug">
                  {like.likes > 0
                    ? t('{who} liked this listing', { who: <b className="text-slate-900">{like.likes === 1 ? t('1 person') : t('{count} people', { count: like.likes })}</b> })
                    : t('No likes yet. Share it so more buyers see it.')}
                </span>
              </div>
            )}

            {deals.length > 0 && (
              <>
                <div className="h-2 bg-slate-50" />
                <section className="px-4 py-4">
                  <h2 className="text-[15px] font-bold text-slate-900">{t('Deal options')}</h2>
                  <ul className="mt-3 space-y-3">
                    {deals.map(({ icon: Icon, title, detail }) => (
                      <li key={title} className="flex gap-3">
                        <span className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center flex-shrink-0">
                          <Icon className="text-slate-600" style={{ width: 18, height: 18 }} />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900">{title}</p>
                          <p className="text-sm text-slate-500 break-words">{detail}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            )}

            <div className="h-2 bg-slate-50" />
            <section className="px-4 py-4" data-full-description>
              <h2 className="text-[15px] font-bold text-slate-900">{t('Description')}</h2>
              {doc ? (
                <RichDescription
                  doc={doc}
                  translate={hasDoc(item) ? translate : undefined}
                  className="mt-2"
                  words={descriptionWords}
                  onOpenPhoto={(url, urls) => onOpenPhotos(urls, Math.max(0, urls.indexOf(url)), item.name)}
                />
              ) : (
                <p className="mt-2 text-sm text-slate-500">{t('The seller hasn’t described it yet. Chat to ask.')}</p>
              )}
            </section>

            {item.food_info && (
              <>
                <div className="h-2 bg-slate-50" />
                <section className="px-4 py-4">
                  <FoodDetails info={item.food_info} word={word} translate={translate} />
                </section>
              </>
            )}

            <div className="h-2 bg-slate-50" />
            <section className="px-4 py-4">
              <Link to={storeUrl(shop.slug)} className="flex items-center gap-3 group">
                <ShopAvatar name={shop.name} logo={shop.logo_url} size={48} />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-bold text-slate-900 truncate">{shop.name}</p>
                  <p className="text-xs text-slate-500 truncate">
                    {t(shopKind(shop))} · {itemCount === 1 ? t('1 item') : t('{count} items', { count: itemCount })}
                  </p>
                  {sinceLabel(shop.since, t, locale) && <p className="text-xs text-slate-400 truncate">{sinceLabel(shop.since, t, locale)}</p>}
                </div>
                <span className="h-9 px-3 rounded-full border border-slate-200 text-sm font-semibold text-slate-700 inline-flex items-center gap-1 group-hover:bg-slate-50">
                  <Store className="w-4 h-4" />{' '}{t('View shop')}
                </span>
              </Link>
              {rating && (
                <button
                  type="button"
                  onClick={() => setRatingOpen(true)}
                  className="mt-2 ml-[60px] inline-flex items-center gap-1 rounded-full px-2 py-1 -mx-2 hover:bg-slate-50"
                >
                  <RatingPill summary={rating} size={13} variant="long" t={t} />
                  <span className="text-slate-400 text-sm" aria-hidden="true">›</span>
                </button>
              )}
              <RatingSheet open={ratingOpen} onClose={() => setRatingOpen(false)} shopName={shop.name} summary={rating} shopId={shop.id} t={t} />
            </section>

            {more.length > 0 && (
              <>
                <div className="h-2 bg-slate-50" />
                <section className="py-4">
                  <div className="px-4 flex items-center justify-between">
                    <h2 className="text-[15px] font-bold text-slate-900">{t('More from {name}', { name: shop.name })}</h2>
                    <Link to={storeUrl(shop.slug)} className="text-sm font-semibold" style={{ color: BRAND_COLOR }}>{t('See all')}</Link>
                  </div>
                  <div className="mt-3 flex gap-3 overflow-x-auto px-4 pb-1" style={hideScrollbar}>
                    {more.map((m) => (
                      <Link key={m.id} to={listingUrl(m.id)} className="w-36 flex-shrink-0">
                        <ItemImage src={m.image_url} name={m.name} className="w-36 h-36 text-3xl" rounded="rounded-xl" />
                        <p className="mt-1.5 text-sm text-slate-800 line-clamp-2 leading-snug">{m.name}</p>
                        <p className="text-sm font-bold text-slate-900">{formatPrice(m.price, currency)}</p>
                      </Link>
                    ))}
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
        <header
          className={`absolute top-0 inset-x-0 z-10 transition-colors duration-200 ${past ? 'bg-white border-b border-slate-100' : 'pointer-events-none'}`}
          style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
        >
          <div className="max-w-2xl mx-auto h-14 px-3 flex items-center gap-2 pointer-events-auto">
            <RoundButton label={t('Back')} onClick={onClose} solid={past ? 0 : 1}><ArrowLeft className="w-5 h-5" /></RoundButton>
            <span className={`flex-1 min-w-0 truncate text-[15px] font-semibold text-slate-900 transition-opacity duration-200 ${past ? 'opacity-100' : 'opacity-0'}`} aria-hidden={!past}>{name}</span>
            <RoundButton label={t('Share')} onClick={onShare} solid={past ? 0 : 1}><Share2 className="w-5 h-5" /></RoundButton>
            <RoundButton label={cartLabel(cartItems, t)} onClick={onCart} solid={past ? 0 : 1}>
              <ShoppingCart className="w-5 h-5" />
              <CartBadge count={cartItems} />
            </RoundButton>
            {onMore && <RoundButton label={t('Report or block')} onClick={onMore} solid={past ? 0 : 1}><MoreHorizontal className="w-5 h-5" /></RoundButton>}
          </div>
        </header>
      </div>
      <div className="flex-shrink-0 bg-white border-t border-slate-200" style={{ paddingBottom: BOTTOM_INSET }}>
        <div className="max-w-2xl mx-auto">{bar}</div>
      </div>
    </div>
  );
}

// Each opening starts afresh (its items, likes, sheets and notices), also when one listing opens
// another from "More from …": nothing still on its way for the last one can land here.
export default function ListingPage() {
  const { productId } = useParams();
  const { key } = useLocation();
  // One feed per history entry. Within its entry the address follows the item on screen
  // (history.replaceState), so coming back onto the entry (Back past an open window's step)
  // brings another item's address: still the same feed, not a new one starting from that item
  // (which reloaded it and lost the items before). A link to another listing is a new entry.
  const feed = useRef(null);
  if (!feed.current || feed.current.entry !== key) feed.current = { entry: key, productId };
  return <ListingFeed key={`${feed.current.entry}:${feed.current.productId}`} productId={feed.current.productId} />;
}

function ListingFeed({ productId }) {
  const { t, textKey, language } = useAppText('explore');
  const navigate = useNavigate();
  const location = useLocation();
  const [ids, setIds] = useState([productId]);
  const [entries, setEntries] = useState({ [productId]: { status: 'loading' } });
  const [previews, setPreviews] = useState({}); // a similar item's card details, before it loads
  const [active, setActive] = useState(0);
  const [fullOpen, setFullOpen] = useState(false); // the whole listing of the item on screen
  const [photos, setPhotos] = useState(null); // { images, start, name } while the viewer is open
  const [swiped, setSwiped] = useState(false);
  const loading = useRef(new Set());
  const similar = useRef({ offset: 0, done: false, busy: false });

  const load = useCallback(async (id, { again = false } = {}) => {
    if (!id || loading.current.has(id)) return;
    loading.current.add(id);
    if (again) setEntries((prev) => ({ ...prev, [id]: { status: 'loading' } }));
    try {
      const data = await exploreItem(id);
      setEntries((prev) => ({ ...prev, [id]: data ? { status: 'ready', data } : { status: 'missing' } }));
    } catch (err) {
      console.warn('Listing failed to load:', err);
      setEntries((prev) => ({ ...prev, [id]: { status: 'error' } }));
    } finally {
      loading.current.delete(id);
    }
  }, []);

  const loadSimilar = useCallback(async () => {
    const s = similar.current;
    if (s.busy || s.done) return;
    s.busy = true;
    try {
      const rows = await exploreSimilar(productId, SIMILAR_PAGE, s.offset);
      s.offset += SIMILAR_PAGE;
      if (rows.length < SIMILAR_PAGE) s.done = true;
      setPreviews((prev) => ({ ...prev, ...Object.fromEntries(rows.map((r) => [r.product_id, r])) }));
      setIds((prev) => {
        const seen = new Set(prev);
        const next = rows.map((r) => r.product_id).filter((id) => id && !seen.has(id) && seen.add(id));
        return next.length ? [...prev, ...next] : prev;
      });
    } catch (err) {
      console.warn('Similar listings failed to load:', err);
      s.done = true;
    } finally {
      s.busy = false;
    }
  }, [productId]);

  useEffect(() => {
    window.scrollTo(0, 0);
    load(productId);
  }, [productId, load]);

  const firstStatus = entries[productId]?.status;
  useEffect(() => { if (firstStatus === 'ready') loadSimilar(); }, [firstStatus, loadSimilar]);

  // Snapping a whole item at a time, while this page is up.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const before = root.style.scrollSnapType;
    root.style.scrollSnapType = 'y mandatory';
    return () => { root.style.scrollSnapType = before; };
  }, []);

  // Which item is on screen: the last one whose top has reached the top.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const y = window.scrollY + 4;
      let at = 0;
      document.querySelectorAll('[data-feed-card]').forEach((card, i) => { if (card.offsetTop <= y) at = i; });
      setActive(at);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const index = Math.min(active, ids.length - 1);
  const activeId = ids[index];

  // The next items load before they're reached; more similar ones when few are left.
  useEffect(() => {
    for (const id of ids.slice(index, index + 3)) if (!entries[id]) load(id);
    if (index >= ids.length - 3 && firstStatus === 'ready') loadSimilar();
    if (index > 0) setSwiped(true);
  }, [index, ids, entries, load, loadSimilar, firstStatus]);

  // The address follows the item on screen (Back from a chat or the shop returns to it).
  useEffect(() => {
    if (!activeId || !window.location.pathname.startsWith('/listing/')) return;
    const url = listingUrl(activeId);
    if (window.location.pathname !== url) window.history.replaceState(window.history.state, '', url);
  }, [activeId]);

  const entry = entries[activeId];
  const data = entry?.status === 'ready' ? entry.data : null;
  const item = data?.product;
  const shop = data?.shop;
  const viewer = data?.viewer;
  const first = entries[productId];

  // This person has blocked its seller: just now with the ⋯, or before (an item opened by its link). The page says so in
  // place of the item; unblocked from there, the item on screen comes back.
  const { isBlocked } = useBlockedSellers();
  const hidden = !!viewer && !viewer.is_own && (!!viewer.blocked || isBlocked(shop.id));
  const comeBack = useRef(false);
  useLayoutEffect(() => {
    if (hidden || !comeBack.current) return;
    comeBack.current = false;
    window.scrollTo(0, document.querySelectorAll('[data-feed-card]')[index]?.offsetTop || 0);
  }, [hidden, index]);

  // How many the seller has, when they count it: Buy now and Add to cart stop there.
  const stock = useStockInfo(item?.id ? [item.id] : [])[item?.id] || null;

  // The seller's words for the item on screen in the app's language (translateContent, as the
  // store page does): its name, description (each piece of a rich one) and food details.
  // A shop in Indonesia writes in Indonesian, as on its store page; others in English.
  const pieces = useMemo(() => (item ? [
    item.name,
    ...(hasDoc(item) ? descriptionTexts(item.description_doc) : [plainWords(item)]),
    ...foodTexts(item.food_info),
  ] : []), [item]);
  const translations = useContentTranslations(pieces, language, shop && shopCountry(shop).code === 'ID' ? 'id' : 'en');
  const translate = useCallback((text) => translations[text], [translations]);
  const shopIds = useMemo(() => [...new Set(Object.values(entries).map((e) => e?.data?.shop?.id).filter(Boolean))], [entries]);
  const [shopRatings] = useRatingSummaries(shopIds);

  // Its own title, description and address for search results; an item that's gone isn't kept
  // in them. The first item opened at this address on the website has its head written already
  // (public/_worker.js).
  useEffect(() => {
    if (first?.status === 'missing') return applyPageMeta({ robots: 'noindex, nofollow' });
    if (!item) return undefined;
    if (item.id === productId && hasEdgeHead()) return undefined;
    return applyPageMeta({
      title: `${item.name} · ${shop?.name || 'Sellio'}`,
      description: snippet(item.description)
        || (shop?.name ? t('{name} from {shop} on Sellio.', { name: item.name, shop: shop.name }) : t('{name} on Sellio.', { name: item.name })),
      canonical: `${SITE}/listing/${encodeURIComponent(item.id)}`,
    });
  }, [item, shop, first?.status, productId, textKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const openChat = useCallback(async () => {
    if (!item) return;
    const user = await getChatUser().catch(() => null);
    if (!user) {
      rememberReturnPath(`${listingUrl(item.id)}?chat=1`);
      toast.info(t('Sign in to chat with the seller.'));
      navigate('/Auth');
      return;
    }
    navigate(viewer?.conversation_id ? chatUrl(viewer.conversation_id) : newChatUrl(item.id));
  }, [item, viewer, navigate]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Like (each item its own) ──
  const [notice, showNotice, hideNotice] = useNotice();
  const [likes, setLikes] = useState({}); // id -> { liked, likes }
  const likesRef = useRef(likes);
  likesRef.current = likes;
  const likeBusy = useRef(new Set());
  useEffect(() => {
    const fresh = {};
    for (const [id, e] of Object.entries(entries)) {
      if (e?.status !== 'ready' || likesRef.current[id]) continue;
      fresh[id] = { liked: !!e.data.viewer?.liked, likes: Number(e.data.product?.likes) || 0 };
      // Explore's card for it shows the same (going Back there, say).
      noteLikes(id, { ...fresh[id], own: !!e.data.viewer?.is_own });
    }
    if (Object.keys(fresh).length) {
      likesRef.current = { ...likesRef.current, ...fresh }; // a like on coming back from signing in (below) starts from this
      setLikes(likesRef.current);
    }
  }, [entries]);
  const like = (item && likes[item.id]) || { liked: false, likes: 0 };

  const signInToLike = useCallback(() => {
    if (!item) return;
    rememberReturnPath(`${listingUrl(item.id)}?like=1`);
    toast.info(t('Sign in to like listings.'));
    navigate('/Auth');
  }, [item, navigate]); // eslint-disable-line react-hooks/exhaustive-deps

  const changeLike = useCallback(async (id, liked) => {
    if (!id || likeBusy.current.has(id)) return;
    likeBusy.current.add(id);
    const before = likesRef.current[id] || { liked: false, likes: 0 };
    const set = (value) => { likesRef.current = { ...likesRef.current, [id]: value }; setLikes(likesRef.current); };
    if (before.liked !== liked) set({ liked, likes: Math.max(0, before.likes + (liked ? 1 : -1)) });
    try {
      const result = await setListingLike(id, liked);
      set({ liked: !!result?.liked, likes: Number(result?.likes) || 0 });
      if (result?.liked) showNotice(t('Liked. Find it in Me › My likes.'), { label: t('See all'), onClick: () => navigate('/explore/likes') });
      else showNotice(t('Removed from My likes'));
    } catch (err) {
      set(before);
      if (needsSignIn(err)) signInToLike();
      else toast.error(likeErrorMessage(err, { t }));
    } finally {
      likeBusy.current.delete(id);
    }
  }, [navigate, showNotice, signInToLike]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleLike = () => {
    if (!item) return;
    if (!viewer) { signInToLike(); return; }
    changeLike(item.id, !like.liked);
  };

  // Back from signing in: go straight to the chat, or like the listing.
  useEffect(() => {
    if (first?.status !== 'ready') return;
    const params = new URLSearchParams(location.search);
    const chat = params.get('chat') === '1';
    const liking = params.get('like') === '1';
    if (!chat && !liking) return;
    params.delete('chat');
    params.delete('like');
    const query = params.toString();
    navigate({ search: query ? `?${query}` : '' }, { replace: true });
    const firstData = first.data;
    if (firstData.viewer?.is_own) return;
    if (chat) openChat();
    else if (firstData.viewer && !firstData.viewer.liked) changeLike(productId, true);
  }, [first?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Share, cart and Buy now ──
  const [shareOpen, setShareOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false); // report it, or block its seller
  const [optionsMode, setOptionsMode] = useState(null); // 'cart' | 'buy' while choosing options
  const cartItems = useCartCount();
  const closeShare = useCallback(() => setShareOpen(false), []);
  const closeMore = useCallback(() => setMoreOpen(false), []);
  const closeOptions = useCallback(() => setOptionsMode(null), []);
  const closeFull = useCallback(() => setFullOpen(false), []);
  const closePhotos = useCallback(() => setPhotos(null), []);
  const openPhotos = useCallback((images, start, name) => { if (images?.length) setPhotos({ images, start, name }); }, []);

  const back = () => goBack(navigate);
  const toCard = (i) => window.scrollTo({ top: document.querySelectorAll('[data-feed-card]')[i]?.offsetTop || 0, behavior: 'smooth' });

  if (!first || first.status === 'loading') {
    return (
      <div className="min-h-screen bg-slate-50">
        <div className="fixed top-0 inset-x-0 z-40" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
          <div className="max-w-2xl mx-auto h-14 px-3 flex items-center">
            <RoundButton label={t('Back')} onClick={back} solid={1}><ArrowLeft className="w-5 h-5" /></RoundButton>
          </div>
        </div>
        <LoadingShapes label={t('Loading this listing')} t={t}><Skeleton /></LoadingShapes>
      </div>
    );
  }

  if (first.status !== 'ready') {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <div className="bg-white border-b border-slate-100" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
          <div className="max-w-2xl mx-auto h-14 px-3 flex items-center">
            <RoundButton label={t('Back')} onClick={back} solid={0}><ArrowLeft className="w-5 h-5" /></RoundButton>
          </div>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center text-center px-6">
          <p className="text-base font-semibold text-slate-900">
            {first.status === 'missing' ? t('This listing isn\'t available') : t('We couldn\'t load this listing')}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {first.status === 'missing' ? t('It may have been sold or removed.') : t('Check your connection and try again.')}
          </p>
          <div className="mt-4 flex gap-2">
            {first.status === 'error' && (
              <button type="button" onClick={() => load(productId, { again: true })} className="h-10 px-4 rounded-full border border-slate-200 bg-white text-sm font-semibold text-slate-700">{t('Try again')}</button>
            )}
            <Link to="/explore" replace className="h-10 px-4 rounded-full text-sm font-semibold text-white inline-flex items-center" style={{ background: BRAND_GRADIENT }}>
              {t('Browse Explore')}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (hidden) return <BlockedSeller shop={shop} onBack={back} onUnblocked={() => { comeBack.current = true; load(activeId, { again: true }); }} t={t} />;

  const images = item?.images || [];
  const currency = shop?.currency;
  const isOwn = !!viewer?.is_own;
  const buyHref = item ? `${storeUrl(shop.slug)}?item=${encodeURIComponent(item.id)}` : '';
  const shareUrl = item ? `${PUBLIC_ORIGIN}${listingUrl(item.id)}` : '';
  const priceText = item ? formatPrice(item.price, currency) : '';

  // The line the shop page itself would add for this item (with its stock, for the limit),
  // and the shop for the Cart page.
  const cartProduct = item ? {
    id: item.id, name: item.name, price: item.price, image_url: images[0] || null,
    track_inventory: stock?.track_inventory, stock_quantity: stock?.stock_quantity,
  } : null;
  const cartShop = shop ? { name: shop.name, logo_url: shop.logo_url, currency } : null;
  // The most the choice in the options sheet can take: Add to cart adds on top of all the
  // item's lines; Buy now fills its own line, next to the item's other lines.
  const cartLines = optionsMode && shop ? readShopCart(shop.slug) : [];
  // left / inCart: "2 items left · 1 in your cart" under its quantity.
  const limitFor = (variant, notes) => {
    const left = stockLeft(cartProduct);
    const inCart = heldInCart(cartLines, item.id);
    if (optionsMode === 'buy') {
      const key = cartLineKey(item.id, variant, notes);
      return { max: lineRoom(cartLines, cartProduct, key), held: heldInCart(cartLines, item.id, key), left, inCart };
    }
    return { max: Math.max(0, stockLimit(cartProduct) - inCart), held: inCart, left, inCart };
  };

  const putInCart = (variant, notes, quantity) => {
    const added = addToShopCart(shop.slug, cartProduct, variant, notes, quantity, cartShop);
    if (added === CART_FULL) {
      showNotice(t('Everything the seller has left is in your cart.'), { label: t('View cart'), onClick: () => navigate('/explore/cart') });
    } else if (added) {
      showNotice(t('Added to cart'), { label: t('View cart'), onClick: () => navigate('/explore/cart') });
    } else {
      // This phone won't keep it (storage blocked or full): order on the shop's page instead.
      toast.error(t('Couldn’t add it to the cart on this phone.'), { action: { label: t('Open shop'), onClick: () => navigate(buyHref) } });
    }
  };
  // Straight to the shop's checkout (its page opens it, or its cart while it's closed).
  const checkOut = (variant, notes, quantity, fromSheet) => {
    const kept = ensureInShopCart(shop.slug, cartProduct, variant, notes, quantity, cartShop);
    const replace = fromSheet ? handOverBackStep() : false;
    navigate(kept ? `${storeUrl(shop.slug)}?buy=1` : buyHref, { replace });
  };
  const addToCart = () => {
    hideNotice();
    setOptionsMode('cart');
  };
  const buyNow = () => {
    hideNotice();
    setOptionsMode('buy');
  };
  const confirmOptions = ({ variant, notes, quantity }) => {
    if (optionsMode === 'buy') { checkOut(variant, notes, quantity, true); return; }
    setOptionsMode(null);
    putInCart(variant, notes, quantity);
  };

  return (
    <div className="min-h-screen bg-black">
      <header className="fixed top-0 inset-x-0 z-40 pointer-events-none" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
        <div className="max-w-2xl mx-auto h-14 px-3 flex items-center gap-2 pointer-events-auto">
          <RoundButton label={t('Back')} onClick={back}><ArrowLeft className="w-5 h-5" /></RoundButton>
          <span className="flex-1" />
          {item && <RoundButton label={t('Share')} onClick={() => setShareOpen(true)}><Share2 className="w-5 h-5" /></RoundButton>}
          <RoundButton label={cartLabel(cartItems, t)} onClick={() => navigate('/explore/cart')}>
            <ShoppingCart className="w-5 h-5" />
            <CartBadge count={cartItems} />
          </RoundButton>
          {item && !isOwn && <RoundButton label={t('Report or block')} onClick={() => setMoreOpen(true)}><MoreHorizontal className="w-5 h-5" /></RoundButton>}
        </div>
      </header>

      <div className="max-w-2xl mx-auto bg-black" data-testid="listing-feed">
        {ids.map((id, i) => {
          const cardData = entries[id]?.status === 'ready' ? entries[id].data : null;
          const cardItem = cardData?.product;
          const cardLike = likes[id] || { liked: false, likes: Number(cardItem?.likes) || 0 };
          // Its buttons act on the item on screen; on another one (part-way through a swipe) they
          // bring that one in first.
          const onThis = (action) => () => (i === index ? action() : toCard(i));
          return (
            <ListingCard
              key={id}
              entry={entries[id]}
              preview={previews[id]}
              first={i === 0}
              onTop={i === index}
              rating={cardData?.shop?.id ? shopRatings[cardData.shop.id] || null : null}
              like={cardLike}
              onOpenListing={onThis(() => setFullOpen(true))}
              bar={cardItem ? (
                <ItemBar
                  item={cardItem}
                  shop={cardData.shop}
                  like={cardLike}
                  isOwn={!!cardData.viewer?.is_own}
                  priceText={formatPrice(cardItem.price, cardData.shop.currency)}
                  onLike={onThis(toggleLike)}
                  onChat={onThis(openChat)}
                  onAddToCart={onThis(addToCart)}
                  onBuyNow={onThis(buyNow)}
                />
              ) : null}
              swipeHint={i === 1 && !swiped ? (
                <p className="pointer-events-none absolute inset-x-0 top-3 flex justify-center" aria-hidden="true">
                  <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-3 py-1.5 text-xs font-semibold text-white">
                    <ChevronUp className="w-4 h-4" />{t('Swipe up for similar items')}
                  </span>
                </p>
              ) : null}
              translate={i === index ? translate : undefined}
            />
          );
        })}
        {/* Room under the last item, so it can come all the way up. */}
        {ids.length > 1 && <div aria-hidden="true" style={{ height: 'calc(100dvh - 300px)' }} />}
      </div>

      {/* Over the top of the next item; on the whole listing, just above its buttons. */}
      <div className="fixed inset-x-0 z-50 pointer-events-none" style={{ bottom: fullOpen ? `calc(80px + ${BOTTOM_INSET})` : `calc(14px + ${BOTTOM_INSET})` }} role="status" aria-live="polite">
        {notice && (
          <div className="max-w-2xl mx-auto px-4">
            <div className="pointer-events-auto rounded-xl bg-slate-900 text-white pl-3.5 pr-1.5 py-1.5 min-h-[44px] flex items-center gap-2 text-[13px] font-semibold leading-snug" style={{ boxShadow: '0 8px 24px rgba(15,23,42,0.28)' }}>
              <span className="flex-1 py-1">{notice.text}</span>
              {notice.action && (
                <button
                  type="button"
                  onClick={() => { const { onClick } = notice.action; hideNotice(); onClick(); }}
                  className="h-9 px-2.5 rounded-lg text-[13px] font-bold whitespace-nowrap hover:bg-white/10"
                  style={{ color: '#93c5fd' }}
                >
                  {notice.action.label}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {fullOpen && data && (
        <ListingFull
          data={data}
          rating={shop?.id ? shopRatings[shop.id] || null : null}
          like={like}
          cartItems={cartItems}
          onClose={closeFull}
          onShare={() => setShareOpen(true)}
          onMore={isOwn ? null : () => setMoreOpen(true)}
          onCart={() => navigate('/explore/cart')}
          onOpenPhotos={openPhotos}
          translate={translate}
          bar={(
            <ItemBar
              item={item}
              shop={shop}
              like={like}
              isOwn={isOwn}
              priceText={priceText}
              onLike={toggleLike}
              onChat={openChat}
              onAddToCart={addToCart}
              onBuyNow={buyNow}
            />
          )}
        />
      )}

      {item && (
        <>
          <ShareSheet
            open={shareOpen}
            onClose={closeShare}
            url={shareUrl}
            title={item.name}
            priceText={priceText}
            shopName={shop.name}
            image={images[0]}
            onCopied={(copied) => (copied ? showNotice(t('Link copied')) : toast.info(shareUrl))}
            t={t}
          />
          <SellerSheet
            open={moreOpen}
            onClose={closeMore}
            item={{ id: item.id, name: item.name, image: images[0] }}
            shop={shop}
            signedIn={!!viewer}
            t={t}
          />
          <ItemOptionsSheet
            open={!!optionsMode}
            mode={optionsMode}
            item={item}
            currency={currency}
            image={images[0]}
            onClose={closeOptions}
            onConfirm={confirmOptions}
            limitFor={limitFor}
          />
        </>
      )}

      {photos && (
        <PhotoViewer images={photos.images} start={photos.start} name={photos.name} onClose={closePhotos} />
      )}
    </div>
  );
}
