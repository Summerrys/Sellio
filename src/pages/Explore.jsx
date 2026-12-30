import React, { Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { Search, Plus, X, Loader2, RefreshCw, Store, ChevronRight, Heart, ScanLine, Gamepad2, Map as MapIcon } from 'lucide-react';
import { toast } from 'sonner';
import { getSupabase } from '@/lib/supabaseClient';
import { useAppUser } from '@/lib/AppUserContext';
import { isNativeApp } from '@/lib/nativeApp';
import { rememberReturnPath } from '@/lib/authNavigation';
import { likeErrorMessage, likesText, needsSignIn, setListingLike, toggleKnownLike, useKnownLike, useLikesFor } from '@/lib/likes';
import ExploreTabBar, { markExploreHome } from '@/components/explore/ExploreTabBar';
import ShopBell from '@/components/explore/ShopBell';
import CartLink from '@/components/explore/CartButton';
import { useRatingSummaries } from '@/lib/ratings';
import { RatingPill } from '@/components/ratings/RatingParts';
import { useSell } from '@/lib/sell';
import { listingUrl, ExploreDesktopTabs, HeaderActions, HeaderRow, timeAgo } from '@/components/explore/shared';
import { applyPageMeta, hasEdgeHead, SITE } from '@/lib/pageMeta';
import LoadingShapes from '@/components/ui-custom/LoadingShapes';
import { onReconnect, useOnline } from '@/lib/network';
import { keepSnapshot, loadSnapshot } from '@/lib/offlineStore';
import { kindsCopy, visibleKinds } from '@/lib/exploreKinds';
import OfflineNote, { listNoteWords } from '@/components/ui-custom/OfflineNote';
import ExploreNoResults from '@/components/explore/ExploreNoResults';
import { SuggestionList, useExploreSuggestions, useSuggestionKeys } from '@/components/explore/ExploreSuggestions';
import { formatMoney } from '@/lib/money';
import { useAppText, N_ } from '@/lib/appText';
import { useBackToClose } from '@/lib/useBackToClose';
import { SEARCH_COUNTRIES, activeFilterCount, detectExploreCountry, keptDetectedCountry, loadExploreCountry, priceRange, saveExploreCountry, searchArgs, searchFilters } from '@/lib/exploreSearch';
import { useRecentSearches } from '@/lib/recentSearches';
import { useBlockedSellers } from '@/lib/sellerBlocks';
import { withoutBlocked } from '@/lib/blockedList';
import { FilterChips, FilterSheet } from '@/components/explore/ExploreFilters';
import { LocationPin, LocationSheet } from '@/components/explore/ExploreLocation';
import ExploreRecent from '@/components/explore/ExploreRecent';
import ShopCarousel from '@/components/explore/ShopCarousel';
import { FlippingHint, useFlippingHint } from '@/components/explore/SearchHint';
import AppLoader from '@/components/ui-custom/AppLoader';
import { useWorldHome } from '@/lib/worldAccess';
import { canShow3d } from '@/world/device';

// Sellio's own QR scanner (Alvin, 3 Dec 2026: an icon inside the search bar, before the search
// button). Its code loads only when it's opened.
const ScanSheet = lazy(() => import('@/components/explore/ScanSheet'));
// The map as Home, for the people it's open to (Explore, at the end of this file).
const MapHome = lazy(() => import('@/components/home/MapHome'));

// In Sellio's app, and on the home screen (Sellio added as a web app), where a phone camera's
// links open the browser instead of Sellio. In a browser tab the phone's own camera does the job.
function canScanQr() {
  if (isNativeApp()) return true;
  try {
    return !!window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator?.standalone === true;
  } catch {
    return false;
  }
}

// Sellio Explore: a public, Carousell-style feed of items from Sellio shops.
// Anyone can browse without an account; tapping an item opens its listing page. Data comes from the explore_feed / explore_shops RPCs, which only
// return shops that are listed (tenants.is_public) and allowed to sell.

const LOGO_URL = '/branding/sellio-logo.webp';
// The visitor's colour: the default gradient, or a seller's own theme once chosen.
const BRAND_GRADIENT = 'var(--color-primary-gradient, linear-gradient(135deg, #3b82f6 0%, #9333ea 100%))';
// Explore's softer tone (Alvin, 28 Nov 2026, after Taobao's pink top): Sellio's own orange, pink
// and purple at 12% on white behind the top of the page (the header, and a fade under it), a soft
// grey page, and white cards with no outlines. A seller who chose a theme for their shop sees it
// tinted in that colour instead (--color-wash, components/theme/themeUtils.jsx), to match their
// buttons.
const WASH = 'linear-gradient(rgba(255,255,255,0.88), rgba(255,255,255,0.88)), var(--color-wash, linear-gradient(135deg, #fb923c 0%, #e0449a 50%, #8b2fc9 100%))';
const WASH_FADE = 'linear-gradient(to bottom, #000 0%, transparent 100%)';
const PAGE_BG = '#f3f4f7';
const PAGE_SIZE = 24;

export const KINDS = [
  { key: 'all', label: N_('All') },
  { key: 'food', label: N_('Food/drinks') },
  { key: 'goods', label: N_('Goods') },
  { key: 'home', label: N_('Home sellers') },
  { key: 'merchants', label: N_('Merchants') },
];

const hideScrollbar = { scrollbarWidth: 'none', msOverflowStyle: 'none' };

// A listing's price in its shop's currency (lib/money.js): S$4.50, RM4.50, Rp15.000.
function formatPrice(amount, currency) {
  const value = Number(amount);
  if (amount == null || Number.isNaN(value)) return '';
  return formatMoney(value, currency);
}

const storeUrl = (slug) => `/store/${encodeURIComponent(slug)}`;
const rowKey = (row) => row.product_id || row.shop_id;
// Whether a search's sort and filters are still as they started (the price boxes as numbers).
function sameSearchFilters(a, b) {
  if (!a || !b) return false;
  const pa = priceRange(a);
  const pb = priceRange(b);
  return a.sort === b.sort && a.kind === b.kind && a.country === b.country
    && a.deal.join() === b.deal.join() && pa.min === pb.min && pa.max === pb.max;
}

// Marked here (N_), shown through t().
function industryLabel(industry) {
  const value = String(industry || '').toLowerCase();
  if (/f.?b|cafe|restaurant|food|beverage/.test(value)) return N_('Food/drinks');
  if (/retail|fashion|electronics/.test(value)) return N_('Retail');
  if (/service|beauty|wellness|health|education/.test(value)) return N_('Services');
  return N_('Merchant');
}

function ShopAvatar({ name, logo, size = 24 }) {
  const [failed, setFailed] = useState(false);
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  if (logo && !failed) {
    return (
      <img
        src={logo}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="sellio-photo rounded-full object-cover bg-white border border-slate-100 flex-shrink-0"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="rounded-full flex items-center justify-center text-white font-bold flex-shrink-0"
      style={{ width: size, height: size, background: BRAND_GRADIENT, fontSize: Math.max(10, size * 0.42) }}
    >
      {initial}
    </span>
  );
}

const LIKE_RED = '#e11d48';

// A card's heart, on its price row: everyone sees how many likes it has; tapping it likes
// or unlikes at once (signed out: log in first, then it's liked). A seller's own listing
// shows its count with a plain heart and no button (they can't like their own). Nothing
// shows until its likes are known.
function CardHeart({ item, signedIn, onNeedSignIn }) {
  const { t } = useAppText('explore');
  const state = useKnownLike(item.product_id);
  if (!state) return null;
  const { likes, liked, own } = state;
  if (own) {
    if (!likes) return null;
    return (
      <span className="flex-shrink-0 self-start mt-[5px] mr-2.5 inline-flex items-center gap-1 text-xs font-semibold text-slate-500" data-testid="card-likes" aria-label={t('{likes} on your listing', { likes: likesText(likes, t) })}>
        <Heart className="w-[18px] h-[18px]" fill="none" color="#94a3b8" aria-hidden="true" />
        {likes}
      </span>
    );
  }
  const named = { name: item.product_name, likes: likes ? likesText(likes, t) : '' };
  const heartLabel = likes
    ? (liked ? t('Unlike {name} ({likes})', named) : t('Like {name} ({likes})', named))
    : (liked ? t('Unlike {name}', named) : t('Like {name}', named));
  const tap = () => {
    if (!signedIn) { onNeedSignIn(item.product_id); return; }
    toggleKnownLike(item.product_id).catch((e) => {
      if (needsSignIn(e)) onNeedSignIn(item.product_id);
      else toast.error(likeErrorMessage(e, { t }));
    });
  };
  return (
    <button
      type="button"
      onClick={tap}
      aria-pressed={liked}
      aria-label={heartLabel}
      data-testid="card-heart"
      className="flex-shrink-0 self-start -mt-1.5 mr-0.5 h-10 min-w-[40px] px-2 rounded-full inline-flex items-center justify-center gap-1 text-xs font-semibold active:scale-90 transition-transform"
      style={{ color: liked ? '#be123c' : '#64748b' }}
    >
      <Heart className="w-[18px] h-[18px]" fill={liked ? LIKE_RED : 'none'} color={liked ? LIKE_RED : '#94a3b8'} aria-hidden="true" />
      {likes > 0 && <span>{likes}</span>}
    </button>
  );
}

// The card opens the listing anywhere but its heart (a button can't sit inside a link,
// so the price row is a second link to the same listing, left out of the Tab order).
export function ItemCard({ item, rating = null, signedIn = false, onNeedSignIn, away = null }) {
  const { t } = useAppText('explore');
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = item.image_url && !imageFailed;
  const hasDiscount = item.compare_at_price != null && Number(item.compare_at_price) > Number(item.price);
  const href = listingUrl(item.product_id);
  return (
    <div className="group bg-white rounded-xl sm:rounded-2xl overflow-hidden hover:shadow-md transition-shadow" data-testid="item-card">
      <Link to={href} className="block">
        <div className="flex items-center gap-2 px-2.5 py-2">
          <ShopAvatar name={item.shop_name} logo={item.shop_logo_url} size={26} />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-800 truncate">{item.shop_name}</p>
            <p className="text-[11px] text-slate-400 leading-tight flex items-center gap-1 whitespace-nowrap">
              {rating && <><RatingPill summary={rating} size={11} variant="bare" /><span aria-hidden="true">·</span></>}
              <span className="truncate">{away || timeAgo(item.listed_at, t)}</span>
            </p>
          </div>
        </div>
        <div className="relative aspect-square bg-slate-100 overflow-hidden">
          {showImage ? (
            <img
              src={item.image_url}
              alt={item.product_name}
              loading="lazy"
              decoding="async"
              onError={() => setImageFailed(true)}
              className="sellio-photo w-full h-full object-cover group-hover:scale-[1.03] transition-[transform,opacity] duration-300"
            />
          ) : (
            <div
              className="w-full h-full flex items-center justify-center"
              style={{ background: 'linear-gradient(135deg, rgba(251,146,60,0.18), rgba(224,68,154,0.16), rgba(139,47,201,0.18))' }}
            >
              <span className="text-4xl font-bold text-white/90" style={{ textShadow: '0 2px 12px rgba(139,47,201,0.35)' }}>
                {(item.product_name || '?').trim().charAt(0).toUpperCase()}
              </span>
            </div>
          )}
          {item.shop_type === 'individual' && (
            <span className="absolute top-2 left-2 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/90 text-slate-700 shadow-sm">
              {t('Home seller')}
            </span>
          )}
        </div>
        <div className="px-2.5 pt-2">
          <p className="text-sm text-slate-800 leading-snug line-clamp-2 min-h-[2.5rem]">{item.product_name}</p>
        </div>
      </Link>
      <div className="flex items-center">
        <Link to={href} tabIndex={-1} className="block flex-1 min-w-0 pl-2.5 pt-1 pb-3">
          <p className="text-sm font-bold text-slate-900">
            {formatPrice(item.price, item.currency)}
            {hasDiscount && (
              <span className="ml-1.5 text-xs font-normal text-slate-400 line-through">
                {formatPrice(item.compare_at_price, item.currency)}
              </span>
            )}
          </p>
        </Link>
        <CardHeart item={item} signedIn={signedIn} onNeedSignIn={onNeedSignIn} />
      </div>
    </div>
  );
}

function Thumb({ src }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <div className="aspect-square rounded-lg bg-slate-100" />;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className="sellio-photo aspect-square w-full rounded-lg object-cover bg-slate-100"
    />
  );
}

// One card per paid merchant: its storefront, not a flood of its items.
export function MerchantCard({ shop, rating = null }) {
  const { t } = useAppText('explore');
  const images = (shop.preview_images || []).filter(Boolean).slice(0, 4);
  const count = Number(shop.item_count) || 0;
  return (
    <Link
      to={storeUrl(shop.shop_slug)}
      className="group block bg-white rounded-2xl overflow-hidden hover:shadow-md transition-shadow"
    >
      <div className="flex items-center gap-3 p-3">
        <ShopAvatar name={shop.shop_name} logo={shop.shop_logo_url} size={44} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-slate-900 truncate">{shop.shop_name}</p>
          <p className="text-xs text-slate-500 flex items-center gap-1 flex-wrap">
            {rating && <><RatingPill summary={rating} size={12} /><span aria-hidden="true">·</span></>}
            <span>{t(industryLabel(shop.industry))} · {count === 1 ? t('1 item') : t('{count} items', { count })}</span>
          </p>
        </div>
        <span className="text-xs font-semibold text-slate-700 inline-flex items-center whitespace-nowrap group-hover:text-slate-900">
          {t('Visit store')}{' '}<ChevronRight className="w-4 h-4" />
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1 px-3 pb-3">
        {[0, 1, 2, 3].map((i) => <Thumb key={i} src={images[i]} />)}
      </div>
    </Link>
  );
}

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3" aria-hidden="true">
      {Array.from({ length: 10 }).map((_, i) => (
        <div key={i} className="bg-white rounded-xl sm:rounded-2xl overflow-hidden animate-pulse">
          <div className="flex items-center gap-2 px-2.5 py-2">
            <div className="w-[26px] h-[26px] rounded-full bg-slate-200" />
            <div className="h-3 w-20 rounded bg-slate-200" />
          </div>
          <div className="aspect-square bg-slate-200" />
          <div className="px-2.5 pt-2 pb-3 space-y-2">
            <div className="h-3 w-full rounded bg-slate-200" />
            <div className="h-3 w-12 rounded bg-slate-200" />
          </div>
        </div>
      ))}
    </div>
  );
}

// Explore's top (Alvin, 28 Nov 2026, after Taobao's home page: "Notice how slim the headerbar with
// searchbar before the item on pages is? And also the softer color tone"). On a soft wash of the
// visitor's colour (WASH), the header stays at the top while the page scrolls and ends at the
// bottom of the search bar ("the slim look I mentioned is referring to the bottom of the
// searchbar"):
//  - the logo row (logo, My shop, chats and notifications);
//  - the search bar: a ring in the visitor's colour with the search button inside it on the
//    right, the location pin (ExploreLocation, the country Explore shows) just left of it and the
//    cart right of it. It almost touches the header's bottom edge: 2px under it, as on Taobao
//    (Alvin, 28 Nov 2026: "Make the searchbar almost touching the header section"; it was 8px).
//    Past searches roll through the empty bar, newest first, and the search button searches the
//    one showing (components/explore/SearchHint.jsx, Alvin, 28 Nov 2026, after Taobao's).
// The categories under it (words, with a line under the picked one) are part of the page: they
// scroll away under the header, as Taobao's row under its search bar does, and come back at the
// top. Until 28 Nov 2026 they slid away behind the search bar and a button in the search bar
// brought them back; Alvin had that button taken out, as searching has its own filters.
//
// Searching (Alvin, 26 Nov 2026), from the moment the search box is tapped: the logo row folds
// away so the search box sits at the top, "Cancel" (or the phone's Back) leaves the search, and
// the categories give way to the search's sort and filter chips (ExploreFilters), which stay put
// with the search box while the results scroll. The pin steps aside: the search's own Location
// filter sets its country.
const CATEGORIES_ROW = 40; // the categories row's height (h-10)
const SAFE_TOP = 'env(safe-area-inset-top, 0px)';
const GRADIENT_TEXT = { background: BRAND_GRADIENT, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', WebkitTextFillColor: 'transparent' };

function ExploreHeader({ query, onQuery, onSearchNow, kind, kinds = KINDS, onKind, signedIn, hasShop, searching, onSearchStart, onSearchCancel, filters, onFilters, search, country, countryChoice, detected, onCountry, recent = [], home = null }) {
  const { t } = useAppText('explore');
  // Still finding where the visitor is: nothing beside the pin yet (not "All", then "SG")
  const countryPending = countryChoice === 'auto' && detected === undefined;
  // Suggestions while typing (ExploreSuggestions), under the search box while it has the focus.
  // A pick, Enter or Escape closes the list until something else is typed.
  const navigate = useNavigate();
  const searchRef = useRef(null);
  const listId = useId();
  const [focused, setFocused] = useState(false);
  const [closedFor, setClosedFor] = useState(null);
  const [scanner] = useState(canScanQr);
  const [scanOpen, setScanOpen] = useState(false);
  if (home?.api?.current) home.api.current.scan = () => setScanOpen(true); // (Home's own Scan button)
  const suggestKind = searching ? filters.kind : kind;
  const suggestions = useExploreSuggestions(query, suggestKind === 'all' ? null : suggestKind, focused);
  const showList = focused && closedFor !== query && suggestions.length > 0;
  // A search sent (Enter, the search button, a suggestion): the list closes and the keyboard goes
  // down, so the results show.
  const send = (text) => {
    setClosedFor(text);
    searchRef.current?.blur();
    onSearchNow(text);
  };
  const pickSuggestion = (s) => {
    if (s.type !== 'shop') { send(s.text); return; }
    setClosedFor(query);
    searchRef.current?.blur();
    navigate(storeUrl(s.slug));
  };
  const keys = useSuggestionKeys(showList ? suggestions : [], {
    onPick: pickSuggestion,
    onSubmit: () => send(query),
    onClose: () => setClosedFor(query),
  });
  // The past searches rolling through the empty bar (SearchHint.jsx), until the search opens.
  const hint = useFlippingHint(recent, !searching && !query);
  // The search button: sends what's typed; before searching, it searches the past search showing
  // in the bar, as Taobao's does (Alvin, 28 Nov 2026); with neither it opens the search, as a tap
  // on the box does.
  const pressSearch = () => {
    if (searching && query.trim()) send(query);
    else if (!searching && !query.trim() && hint) { onSearchStart(); send(hint); }
    else searchRef.current?.focus();
  };
  // The filter sheet: which part is open (null: none). n starts each opening afresh.
  const [sheet, setSheet] = useState({ section: null, n: 0 });
  const openSheet = (section) => {
    searchRef.current?.blur();
    setSheet((was) => ({ section, n: was.n + 1 }));
  };
  const closeSheet = useCallback(() => setSheet((was) => ({ ...was, section: null })), []);
  const [locating, setLocating] = useState(false);
  const closeLocation = useCallback(() => setLocating(false), []);
  const cancelSearch = () => {
    setFocused(false);
    setClosedFor(null);
    searchRef.current?.blur();
    onSearchCancel();
  };
  // A hairline under the header once the page scrolls under it (past the categories, which share
  // its wash).
  const [stuck, setStuck] = useState(false);
  const searchingNow = useRef(searching);
  searchingNow.current = searching;
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      setStuck(window.scrollY > (searchingNow.current ? 1 : CATEGORIES_ROW));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(check); };
    check();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  useEffect(() => { setStuck(window.scrollY > (searching ? 1 : CATEGORIES_ROW)); }, [searching]);
  const pick = (key) => {
    onKind(key);
    // Picked with the page a little scrolled: back to the top, where the new results start.
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // (in Home a search stays on while its shops are looked at on the map: the bar is the map's meanwhile)
  const inSearch = searching && !home?.cover;
  // The logo row. Searching, it folds away, and nothing in it can be reached meanwhile.
  const topBar = (
        <div
          data-testid="explore-top-bar"
          aria-hidden={inSearch || undefined}
          {...(inSearch ? { inert: '' } : {})}
          className={`overflow-hidden transition-[height,opacity] duration-[240ms] ease-[cubic-bezier(0.2,0,0,1)] ${inSearch ? 'h-0 opacity-0' : 'h-12 opacity-100'}`}
        >
          {/* The same row as the tabs' headers (HeaderRow): the bell in one spot on every tab. */}
          <HeaderRow>
            {/* Phones: the location, where the logo and "Explore" were (components/explore/ExploreLocation.jsx).
                Computers, with no bottom bar, keep the logo: in the app, Sellio's home is this page
                (the logo stays here instead of reloading it and adding a second copy to Back);
                websites keep the home link. */}
            <LocationPin place="top" name={home?.place} country={country} pending={countryPending} onOpen={() => { searchRef.current?.blur(); setLocating(true); }} />
            {isNativeApp() ? (
              <Link to="/explore" replace aria-label={t('Sellio home')} className="hidden md:flex items-center gap-2 flex-shrink-0">
                <img src={LOGO_URL} alt="Sellio" className="h-9 w-auto object-contain" />
              </Link>
            ) : (
              <a href="/" aria-label={t('Sellio home')} className="hidden md:flex items-center gap-2 flex-shrink-0">
                <img src={LOGO_URL} alt="Sellio" className="h-9 w-auto object-contain" />
              </a>
            )}
            <ExploreDesktopTabs />
            <HeaderActions data-testid="explore-top-actions">
              {signedIn ? (
                <>
                <Link
                  to={hasShop ? '/Dashboard' : '/Account'}
                  data-testid="explore-my-shop"
                  className="h-9 px-3 rounded-full bg-white/80 text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5 flex-shrink-0 whitespace-nowrap hover:bg-white"
                  style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.08)' }}
                >
                  <Store className="w-4 h-4 flex-shrink-0" /> {hasShop ? t('My shop') : t('My account')}
                </Link>
                <ShopBell />
                </>
              ) : (
                <>
                  <Link to="/Auth" className="h-9 px-3 rounded-full text-sm font-semibold text-slate-700 inline-flex items-center flex-shrink-0 whitespace-nowrap hover:bg-white/60">
                    {t('Log in')}
                  </Link>
                  <Link
                    to="/join"
                    className="h-9 px-4 rounded-full text-sm font-semibold text-white inline-flex items-center flex-shrink-0 whitespace-nowrap"
                    style={{ background: BRAND_GRADIENT }}
                  >
                    {t('Sign up')}
                  </Link>
                </>
              )}
            </HeaderActions>
          </HeaderRow>
        </div>
  );
  // In Home the row lies over the map (home.top: the place for it), so it stays put while the sheet moves.
  return (
    <>
      <header
        data-testid="explore-header"
        className={home ? `hm-head${inSearch ? ' searching' : ''}${stuck ? ' stuck' : ''}` : 'sticky top-0 z-30'}
        style={home ? undefined : { paddingTop: SAFE_TOP, background: WASH, boxShadow: stuck ? '0 1px 0 rgba(15,23,42,0.07)' : 'none', transition: 'box-shadow 200ms ease' }}
      >
        {home && <div aria-hidden="true" className="hm-head-bg" style={{ background: WASH }} />}
        {home ? home.top && createPortal(topBar, home.top) : topBar}
        <div className="relative max-w-6xl mx-auto">
          {/* The cart sits beside the search (the row above has no room for it on phones);
              its 44px tap area overhangs the row's padding, so the row keeps its height.
              While searching, Cancel takes its place. */}
          <div className={`px-3 sm:px-4 flex items-center gap-1.5 ${inSearch ? 'pt-2 pb-1' : 'pt-0.5 pb-0.5'}`}>
            {/* Computers: the pin beside the search (phones have it at the top left). */}
            {!inSearch && !home?.cover && (
              <LocationPin place="search" country={country} pending={countryPending} onOpen={() => { searchRef.current?.blur(); setLocating(true); }} />
            )}
            {/* The ring is the search's colour; the search button sits inside it, on the right. */}
            <div
              data-testid="explore-search-ring"
              className="flex-1 min-w-0 rounded-full p-[1.5px]"
              style={{ background: BRAND_GRADIENT, boxShadow: focused ? '0 0 0 3px rgb(var(--color-primary, 59 130 246) / 0.15)' : 'none', transition: 'box-shadow 160ms ease' }}
            >
              <div
                className={`${home && !inSearch ? 'hm-ring' : 'h-[38px]'} rounded-full bg-white flex items-center`}
                onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); searchRef.current?.focus(); } }}
              >
                <div className="relative flex-1 min-w-0 h-full">
                  <input
                    ref={searchRef}
                    type="search"
                    value={query}
                    onChange={(e) => onQuery(e.target.value)}
                    onFocus={() => { setFocused(true); if (!inSearch) onSearchStart(); }}
                    onBlur={() => setFocused(false)}
                    onKeyDown={keys.onKeyDown}
                    role="combobox"
                    aria-label={t('Search Sellio Explore')}
                    aria-autocomplete="list"
                    aria-expanded={showList}
                    aria-controls={showList ? listId : undefined}
                    aria-activedescendant={showList && keys.active >= 0 ? `${listId}-${keys.active}` : undefined}
                    placeholder={hint ? '' : home?.placeholder || t('Search for an item or shop')}
                    enterKeyHint="search"
                    className="w-full h-full bg-transparent pl-4 pr-1 text-[15px] text-slate-900 placeholder:text-slate-400 text-ellipsis outline-none [&::-webkit-search-cancel-button]:hidden"
                  />
                  {hint && <FlippingHint text={hint} />}
                  {/* On the map or the game: a tap opens the search first, then the keyboard, so nothing jumps */}
                  {home?.cover && <button type="button" className="absolute inset-0 rounded-full" aria-label={t('Search Sellio Explore')} data-testid="home-search" onClick={() => { home.onOpenSearch(); searchRef.current?.focus({ preventScroll: true }); }} />}
                </div>
                {query && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => (home?.cover ? onSearchCancel() : onQuery(''))}
                    aria-label={t('Clear search')}
                    className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                {scanOpen && <Suspense fallback={null}><ScanSheet onClose={() => setScanOpen(false)} /></Suspense>}
                {scanner && !query && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setScanOpen(true)}
                    aria-label={t('Scan a QR code')}
                    data-testid="explore-scan"
                    className="flex-shrink-0 w-9 h-[34px] mr-0.5 rounded-full flex items-center justify-center text-slate-600 hover:bg-slate-100"
                  >
                    <ScanLine className="w-5 h-5" strokeWidth={2.1} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={home?.cover ? () => { home.onOpenSearch(); pressSearch(); } : pressSearch}
                  aria-label={hint ? t('Search “{suggestion}”', { suggestion: hint }) : t('Search')}
                  data-testid="explore-search-button"
                  className="flex-shrink-0 h-[30px] w-[52px] mr-1 rounded-full text-white flex items-center justify-center active:scale-95 transition-transform"
                  style={{ background: BRAND_GRADIENT }}
                >
                  <Search className="w-[18px] h-[18px]" strokeWidth={2.5} />
                </button>
              </div>
            </div>
            {inSearch ? (
              <button
                type="button"
                onClick={cancelSearch}
                data-testid="explore-search-cancel"
                className="flex-shrink-0 h-11 -my-[3px] pl-1.5 pr-1 -mr-1 rounded-md text-[15px] font-semibold text-slate-700 whitespace-nowrap hover:bg-white/60"
              >
                {t('Cancel')}
              </button>
            ) : home?.beside !== undefined ? home.beside : (
              <CartLink className="flex-shrink-0 -my-[3px] -mr-1" />
            )}
          </div>
          {inSearch && (
            <div className="pt-1">
              <FilterChips filters={filters} kinds={kinds} onOpen={openSheet} />
            </div>
          )}
          {showList && (
            <SuggestionList id={listId} items={suggestions} typed={query} active={keys.active} onPick={pickSuggestion} onHover={keys.setActive} />
          )}
        </div>
      </header>
      {/* The categories: part of the page, under the header, on the same wash. */}
      {!inSearch && !home && (
        <div data-testid="explore-categories" style={{ background: WASH }}>
          <div className="max-w-6xl mx-auto">
            <div className="flex items-stretch h-10 overflow-x-auto pl-0.5 pr-2 sm:pl-1.5" style={hideScrollbar} role="tablist" aria-label={t('Filter listings')}>
              {kinds.map(({ key, label }) => {
                const active = kind === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => pick(key)}
                    className={`relative flex-shrink-0 px-2.5 text-[15px] font-semibold whitespace-nowrap transition-colors ${active ? '' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    <span style={active ? GRADIENT_TEXT : undefined}>{t(label)}</span>
                    <span
                      aria-hidden="true"
                      className="absolute left-1/2 bottom-[5px] h-[3px] w-[18px] -ml-[9px] rounded-full transition-opacity duration-200"
                      style={{ background: BRAND_GRADIENT, opacity: active ? 1 : 0 }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {inSearch && (
        <FilterSheet key={sheet.n} section={sheet.section} filters={filters} kinds={kinds} search={search} onApply={onFilters} onClose={closeSheet} />
      )}
      <LocationSheet open={locating} choice={countryChoice} detected={detected} onPick={(key) => { onCountry(key); home?.onCountry?.(key); }} onClose={closeLocation} />
    </>
  );
}

// home: Explore as part of the map Home (src/home/SellioHome.jsx), which holds the page as a sheet over
// the map or the game: { top, api, kept, cover, beside, front, away, pill, onOpenSearch, onSearchEnd, onView,
// onMap, onCountry, place, placeholder }. Without it, Explore is a page of its own, as everyone else has it.
export function ExplorePage({ home = null }) {
  const { t } = useAppText('explore');
  const { appUser } = useAppUser() || {};
  const signedIn = !!appUser;
  const hasShop = !!appUser?.tenant_id;
  const { openSell } = useSell();
  useBlockedSellers(); // (Sellio leaves them out of every list; the phone's copy is for the lists it kept itself)

  // In Home, back from another page: as it was left, its listings included.
  const [was] = useState(() => home?.kept || null);
  const [query, setQuery] = useState(was?.query ?? '');
  const [search, setSearch] = useState(query.trim());
  const [kind, setKind] = useState(was?.kind ?? 'all');
  // The country Explore shows (its location pin; null: every country). By default where the
  // visitor is (lib/exploreSearch.js: detected from their connection, the last answer kept on the
  // device so Explore opens in it at once while it asks again); or every country, or one, as
  // picked with the pin and kept on the device.
  const [countryChoice, setCountryChoice] = useState(() => loadExploreCountry());
  const [detected, setDetected] = useState(() => keptDetectedCountry()); // undefined: not known yet
  const [detectRun, setDetectRun] = useState(0);
  const country = countryChoice === 'auto' ? (detected || null) : countryChoice === 'all' ? null : countryChoice;
  // The first time, the listings wait for the answer (at most 3 seconds), so they open in the
  // visitor's country rather than changing under them.
  const countryPending = countryChoice === 'auto' && detected === undefined;
  useEffect(() => {
    if (countryChoice !== 'auto') return undefined;
    let cancelled = false;
    detectExploreCountry().then((found) => {
      if (cancelled) return;
      // No answer (offline): the last one stays; none ever: every country.
      setDetected((was) => (found !== undefined ? found : was === undefined ? null : was));
    });
    return () => { cancelled = true; };
  }, [countryChoice, detectRun]);
  const pickCountry = useCallback((next) => {
    setCountryChoice(next);
    saveExploreCountry(next);
    if (next === 'auto') setDetectRun((n) => n + 1); // "Use my location": asked afresh
    if (window.scrollY > 0) window.scrollTo({ top: 0 });
  }, []);
  // Recent searches (lib/recentSearches.js), kept on the device for this account.
  const { recent, remember: rememberSearch, clear: clearRecent } = useRecentSearches(appUser?.id || null);
  // Searching: from the moment the search box is tapped until Cancel or the phone's Back. The
  // search's sort and filters (lib/exploreSearch.js) start from the category picked on Explore;
  // total: how many listings the search finds (explore_search's total_count).
  const [searching, setSearching] = useState(!!was?.searching);
  const [filters, setFilters] = useState(() => was?.filters ?? searchFilters());
  const [total, setTotal] = useState(was?.total ?? null);
  const [items, setItems] = useState(was?.items ?? []);
  const [itemsKind, setItemsKind] = useState(was?.itemsKind ?? 'all');
  const [shops, setShops] = useState(was?.shops ?? []);
  const shopsFor = useRef(was?.shopsFor ?? null); // the country the shops on screen are from
  // Shops' ratings (3+ buyers), for the shop row and each card's seller line.
  const [ratings] = useRatingSummaries([...shops.map((s) => s.shop_id), ...items.map((i) => i.shop_id)]);
  const [status, setStatus] = useState(was?.items ? 'ready' : 'loading'); // loading | ready | error
  const [hasMore, setHasMore] = useState(!!was?.hasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // The categories on offer (lib/exploreKinds.js): those with something listed in the country
  // on screen. The last answer for that country is kept on the device, so Explore opens with the
  // right ones (and offline); none known yet, every category shows. A category no longer on
  // offer goes back to All.
  const [listedKinds, setListedKinds] = useState(() => loadSnapshot(kindsCopy(country))?.data ?? null);
  useEffect(() => {
    if (countryPending) return undefined;
    let cancelled = false;
    const copy = kindsCopy(country);
    const kept = loadSnapshot(copy)?.data;
    setListedKinds(Array.isArray(kept) ? kept : null);
    (async () => {
      try {
        const supabase = await getSupabase();
        const { data, error } = await supabase.rpc('explore_kinds', country ? { p_country: country } : {});
        if (error) throw error;
        if (cancelled || !Array.isArray(data)) return;
        setListedKinds(data);
        keepSnapshot(copy, data);
      } catch (err) {
        console.warn('Explore categories failed:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [country, countryPending, reloadKey]);
  const kinds = useMemo(() => visibleKinds(KINDS, listedKinds), [listedKinds]);
  useEffect(() => {
    if (!kinds.some((k) => k.key === kind)) setKind('all');
  }, [kinds, kind]);
  // When the feed on screen was loaded, and whether it's the copy kept on the phone (the
  // first page of everything, for opening Explore with no connection: UX states, 4).
  const online = useOnline();
  const [feedAt, setFeedAt] = useState(was?.feedAt ?? null);
  const [feedKept, setFeedKept] = useState(false);
  const requestId = useRef(0);
  const sentinelRef = useRef(null);
  const navigate = useNavigate();

  // The hearts on the cards: their likes, asked for as cards appear.
  useLikesFor(itemsKind === 'merchants' ? [] : items.map((i) => i.product_id), appUser?.id || null);
  const signInToLike = useCallback((productId) => {
    rememberReturnPath(`/explore?like=${encodeURIComponent(productId)}`);
    toast.info(t('Log in to like listings.'));
    navigate('/Auth');
  }, [navigate]);

  // Back from signing in to like a card: like it (the database checks it can be liked).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const productId = params.get('like');
    if (!productId) return;
    params.delete('like');
    const rest = params.toString();
    navigate({ search: rest ? `?${rest}` : '' }, { replace: true });
    setListingLike(productId, true)
      .then(() => toast.success(t('Liked. Find it in Me › My likes.')))
      .catch((e) => { if (!needsSignIn(e)) toast.error(likeErrorMessage(e, { t })); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    markExploreHome();
    // Opened at this address on the website: its head is written already (public/_worker.js).
    if (hasEdgeHead()) return undefined;
    return applyPageMeta({
      title: t('Sellio Explore: new and pre-loved items from local shops and home sellers'),
      description: t('Buy new and pre-loved items from shops and home sellers on Sellio, and chat with the seller before you buy.'),
      canonical: `${SITE}/explore`,
    });
  }, []);

  // Search as you type, without a request per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  // A search starts in Explore's category and country (both can be changed in its filters).
  const [startFilters, setStartFilters] = useState(was?.startFilters ?? null);
  const startSearch = useCallback(() => {
    const start = searchFilters(kind, undefined, country);
    setFilters(start);
    setStartFilters(start);
    setSearching(true);
    if (window.scrollY > 0) window.scrollTo({ top: 0 });
  }, [kind, country]);
  // A search sent (Enter, the search button, a suggestion, a recent search, Did you mean): shown
  // at once, and kept among the recent searches.
  const runSearch = useCallback((text) => {
    setQuery(text);
    setSearch(text.trim());
    rememberSearch(text);
  }, [rememberSearch]);
  // Back to Explore as it was before the search (its category chip as it was).
  const cancelSearch = useCallback(() => {
    setSearching(false);
    setQuery('');
    setSearch('');
    setTotal(null);
    if (typeof document !== 'undefined') document.activeElement?.blur?.();
    window.scrollTo({ top: 0 });
  }, []);
  // Cancel or Back: in Home, back to the map or the game the search was opened from.
  const leaveSearch = useCallback(() => { cancelSearch(); home?.onSearchEnd?.(); }, [cancelSearch, home]);
  useBackToClose(searching, leaveSearch);
  if (home?.api) {
    home.api.current = {
      ...home.api.current, leaveSearch, setKind,
      // (what a return to Home starts from; not a list that is loading or failed)
      keep: () => (status === 'ready' && !feedKept ? { query, kind, searching, filters, startFilters, total, items, itemsKind, shops, shopsFor: shopsFor.current, hasMore, feedAt } : { query, kind, searching, filters, startFilters }),
    };
  }
  // What the map shows goes with the page: its category, its country and what a search has found.
  const onView = home?.onView;
  const foundShops = searching && search && status === 'ready' ? [...new Set(items.map((i) => i.shop_id))].join() : null;
  useEffect(() => { onView?.({ kind, country: countryPending ? undefined : country, searching, search: searching ? search : '', found: foundShops === null ? null : foundShops.split(',').filter(Boolean) }); }, [onView, kind, country, countryPending, searching, search, foundShops]);
  const filtersOn = searching && activeFilterCount(filters) > 0;
  const clearFilters = () => setFilters((f) => ({ ...searchFilters('all', f.currency), sort: f.sort }));

  // Items for every chip except Merchants, which lists storefronts instead.
  // The feed is interleaved by shop on the server, so one shop can't fill it.
  // Searching: explore_search, with the search's sort and filters (always items).
  // A country picked with the location pin: explore_search lists that country's items in
  // explore_feed's order, and explore_merchants takes the country too.
  const fetchPage = useCallback(async (offset) => {
    const supabase = await getSupabase();
    if (searching) {
      const { data, error } = await supabase.rpc('explore_search', { ...searchArgs(search, filters), p_limit: PAGE_SIZE, p_offset: offset });
      if (error) throw error;
      return { kind: 'search', rows: data || [] };
    }
    const { data, error } = kind === 'merchants'
      ? await supabase.rpc('explore_merchants', { p_search: search || null, p_limit: PAGE_SIZE, p_offset: offset, ...(country ? { p_country: country } : {}) })
      : country
        ? await supabase.rpc('explore_search', {
          p_search: search || null,
          p_kind: kind === 'all' ? null : kind,
          p_sort: 'best',
          p_country: country,
          p_limit: PAGE_SIZE,
          p_offset: offset,
        })
        : await supabase.rpc('explore_feed', {
          p_search: search || null,
          p_kind: kind === 'all' ? null : kind,
          p_limit: PAGE_SIZE,
          p_offset: offset,
        });
    if (error) throw error;
    return { kind, rows: data || [] };
  }, [search, kind, searching, filters, country]);
  // The copy kept on the device for opening Explore offline: one per country.
  const feedCopy = country ? `explore:feed:${country}` : 'explore:feed';
  const shopsCopy = country ? `explore:shops:${country}` : 'explore:shops';

  const resumed = useRef(!!was?.items);
  useEffect(() => {
    if (countryPending) return; // the listings come once Explore knows where the visitor is
    if (resumed.current) { resumed.current = false; return; } // back in Home: they are here already
    const id = ++requestId.current;
    const everything = !searching && !search && kind === 'all';
    setStatus('loading');
    setHasMore(false);
    fetchPage(0)
      .then(({ kind: forKind, rows }) => {
        if (id !== requestId.current) return;
        setItems(rows);
        setItemsKind(forKind);
        setHasMore(rows.length === PAGE_SIZE);
        setTotal(forKind === 'search' ? (Number(rows[0]?.total_count) || 0) : null);
        setStatus('ready');
        setFeedAt(Date.now());
        setFeedKept(false);
        if (everything) keepSnapshot(feedCopy, rows);
      })
      .catch((err) => {
        if (id !== requestId.current) return;
        console.warn('Explore feed failed:', err);
        // No connection: the listings kept on the phone, when there are some.
        const kept = everything ? loadSnapshot(feedCopy) : null;
        if (Array.isArray(kept?.data) && kept.data.length) {
          setItems(withoutBlocked(kept.data));
          setItemsKind('all');
          setStatus('ready');
          setFeedAt(kept.savedAt);
          setFeedKept(true);
          return;
        }
        setStatus('error');
      });
  }, [fetchPage, reloadKey, search, kind, searching, feedCopy, countryPending]);

  // The connection is back: a feed that couldn't load (or is the copy) loads again.
  const feedStale = useRef(false);
  feedStale.current = status === 'error' || feedKept;
  useEffect(() => onReconnect(() => { if (feedStale.current) setReloadKey((k) => k + 1); }), []);

  useEffect(() => {
    if (countryPending) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const supabase = await getSupabase();
        const { data, error } = await supabase.rpc('explore_shops', country ? { p_limit: 20, p_country: country } : { p_limit: 20 });
        if (error) throw error;
        if (!cancelled) { shopsFor.current = country; setShops(data || []); }
        keepSnapshot(shopsCopy, data || []);
      } catch (err) {
        console.warn('Explore shops failed:', err);
        // No connection: the shops on screen stay when they're this country's; otherwise the
        // ones kept on the phone for it (none kept: none shown).
        const kept = loadSnapshot(shopsCopy);
        if (cancelled) return;
        const keptRows = Array.isArray(kept?.data) ? withoutBlocked(kept.data) : [];
        setShops((prev) => (prev.length && shopsFor.current === country ? prev : keptRows));
        shopsFor.current = country;
      }
    })();
    return () => { cancelled = true; };
  }, [reloadKey, country, shopsCopy, countryPending]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore || status !== 'ready') return;
    const id = requestId.current;
    setLoadingMore(true);
    try {
      const { rows } = await fetchPage(items.length);
      if (id !== requestId.current) return;
      setItems((prev) => {
        const seen = new Set(prev.map(rowKey));
        return [...prev, ...rows.filter((r) => !seen.has(rowKey(r)))];
      });
      setHasMore(rows.length === PAGE_SIZE);
    } catch (err) {
      console.warn('Explore load more failed:', err);
    } finally {
      setLoadingMore(false);
    }
  }, [fetchPage, hasMore, items.length, loadingMore, status]);

  // Load the next page when the end of the feed scrolls into view.
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) loadMore();
    }, { rootMargin: '600px 0px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  const filtered = searching || !!search || kind !== 'all';
  const picked = KINDS.find((k) => k.key === kind)?.label;
  const kindLabel = kind === 'merchants' ? t('Merchants on Sellio') : (picked ? t(picked) : '');
  // Searching with nothing typed: recent searches, then the recommended listings (Explore's own
  // order, in the category and country the search started in); "All listings" with their count
  // once the sort or a filter is changed.
  const recommending = searching && !search && sameSearchFilters(filters, startFilters);
  // (in Home, the shops show under a search with nothing typed too)
  const showShops = shops.length > 0 && (!filtered || (home && recommending));
  const heading = search ? t('Results for “{search}”', { search })
    : recommending ? t('Recommended')
      : searching ? t('All listings')
        : kind === 'all' ? t('Fresh finds') : kindLabel;
  const countryName = t(SEARCH_COUNTRIES.find((c) => c.key === country)?.label || '');
  const sellHref = hasShop ? '/explore/listings?new=1' : '/join';
  return (
    <div className={home ? 'hm-explore' : 'min-h-screen'} style={home ? undefined : { background: PAGE_BG }}>
      <ExploreHeader
        home={home}
        query={query}
        onQuery={setQuery}
        onSearchNow={runSearch}
        kind={kind}
        kinds={kinds}
        onKind={setKind}
        signedIn={signedIn}
        hasShop={hasShop}
        searching={searching}
        onSearchStart={startSearch}
        onSearchCancel={leaveSearch}
        filters={filters}
        onFilters={setFilters}
        search={search}
        country={country}
        countryChoice={countryChoice}
        detected={detected}
        onCountry={pickCountry}
        recent={recent}
      />

      <div className="relative">
      {/* The header's wash fades into the page under it. */}
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-40 pointer-events-none" style={{ background: WASH, WebkitMaskImage: WASH_FADE, maskImage: WASH_FADE }} />
      <main className="relative max-w-6xl mx-auto px-2 sm:px-4 pb-32">
        {!searching && home?.front?.({ kind, onKind: setKind, kinds, items: itemsKind === 'merchants' ? [] : items, ready: status === 'ready' })}
        {/* The page's heading for search engines and screen readers (the header shows the search). */}
        <h1 className="sr-only">{t('Explore shops and items on Sellio')}</h1>
        {/* Shops on Sellio, as cards (components/explore/ShopCarousel.jsx). */}
        {!searching && showShops && <ShopCarousel shops={shops} ratings={ratings} />}

        {searching && !query.trim() && (
          <ExploreRecent
            searches={recent}
            onPick={(text) => { document.activeElement?.blur?.(); runSearch(text); }}
            onClear={clearRecent}
          />
        )}
        {searching && !query.trim() && showShops && <ShopCarousel shops={shops} ratings={ratings} />}

        <section aria-labelledby="explore-feed-heading" className={showShops ? '' : 'pt-2.5'}>
          <div className="flex items-baseline justify-between gap-2 mb-2 px-1 sm:px-0">
            <h2 id="explore-feed-heading" className="min-w-0 truncate text-[15px] font-bold text-slate-900">{heading}</h2>
            {searching && !recommending && status === 'ready' && total != null && (
              <span data-testid="explore-search-count" className="flex-shrink-0 text-xs text-slate-500">{total === 1 ? t('1 listing') : t('{count} listings', { count: total })}</span>
            )}
          </div>

          {status === 'loading' && <LoadingShapes label={t('Loading listings')} t={t}><SkeletonGrid /></LoadingShapes>}

          {/* Shown without a fresh load: when the listings are from, and what still works. */}
          {status === 'ready' && items.length > 0 && feedAt && (!online || feedKept) && (
            <OfflineNote className="mb-2.5" {...listNoteWords({
              online, what: t('listings'), at: feedAt,
              offlineText: t('You can look through them. Opening a listing or ordering needs the internet.'),
              failedText: t('Check your connection, then try again.'),
            }, undefined, t)} action={online ? { label: t('Try again'), onClick: () => setReloadKey((k) => k + 1) } : undefined} />
          )}

          {status === 'error' && (
            <div className="bg-white rounded-2xl p-8 text-center">
              <p className="text-sm text-slate-600">{online ? t('We couldn’t load listings just now.') : t('You’re offline, so listings can’t load just now. They’ll load when you’re back online.')}</p>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="mt-3 h-9 px-4 rounded-full border border-slate-200 text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50"
              >
                <RefreshCw className="w-4 h-4" />{' '}{t('Try again')}
              </button>
            </div>
          )}

          {/* Searching with filters on and nothing found: one tap takes the filters off. */}
          {status === 'ready' && items.length === 0 && filtersOn && (
            <div data-testid="explore-no-match" className="bg-white rounded-2xl p-8 text-center">
              <p className="text-[15px] font-bold text-slate-900">{t('No listings match these filters')}</p>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-slate-600">{t('Try removing a filter, or widen the price.')}</p>
              <button
                type="button"
                onClick={clearFilters}
                className="mt-3.5 h-10 px-5 rounded-full text-sm font-semibold text-white"
                style={{ background: BRAND_GRADIENT }}
              >
                {t('Clear filters')}
              </button>
            </div>
          )}

          {/* A search that found nothing: the likely spelling, and popular listings to try. */}
          {status === 'ready' && items.length === 0 && !!search && !filtersOn && (
            <ExploreNoResults
              search={search}
              kind={searching ? (filters.kind === 'all' ? null : filters.kind) : (kind === 'all' ? null : kind)}
              onSearch={runSearch}
              onShowAll={() => {
                setQuery('');
                setSearch('');
                if (searching) setFilters((f) => ({ ...f, kind: 'all' }));
                else setKind('all');
              }}
            />
          )}

          {status === 'ready' && items.length === 0 && !search && !filtersOn && (
            <div className="bg-white rounded-2xl p-8 text-center">
              {filtered ? (
                <>
                  <p className="text-sm text-slate-600">{t('Nothing matches yet.')}</p>
                  <button
                    type="button"
                    onClick={() => { setQuery(''); setKind('all'); }}
                    className="mt-3 h-9 px-4 rounded-full border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {t('Show everything')}
                  </button>
                </>
              ) : country ? (
                <>
                  {/* A country with nothing listed yet (picked with the location pin). */}
                  <p className="text-sm text-slate-600">{t('No listings in {country} yet.', { country: countryName })}</p>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => pickCountry('all')}
                      className="h-9 px-4 rounded-full border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {t('Show all countries')}
                    </button>
                    <Link to={sellHref} className="h-9 px-4 rounded-full text-sm font-semibold text-white inline-flex items-center" style={{ background: BRAND_GRADIENT }}>
                      {t('Start selling')}
                    </Link>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm text-slate-600">{t('No listings yet. Be the first to sell on Sellio.')}</p>
                  <Link to={sellHref} className="mt-3 h-9 px-4 rounded-full text-sm font-semibold text-white inline-flex items-center" style={{ background: BRAND_GRADIENT }}>
                    {t('Start selling')}
                  </Link>
                </>
              )}
            </div>
          )}

          {status === 'ready' && items.length > 0 && (
            <>
              {itemsKind === 'merchants' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
                  {items.map((shop) => <MerchantCard key={shop.shop_id} shop={shop} rating={ratings[shop.shop_id]} />)}
                </div>
              ) : (
                <div
                  className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3"
                  onClickCapture={(event) => { if (searching && search && event.target.closest?.('a')) rememberSearch(search); }}
                >
                  {items.map((item) => <ItemCard key={item.product_id} item={item} rating={ratings[item.shop_id]} signedIn={signedIn} onNeedSignIn={signInToLike} away={home?.away?.(item.shop_id)} />)}
                </div>
              )}
              <div ref={sentinelRef} className="h-px" />
              {hasMore && (
                <div className="flex justify-center mt-6">
                  <button
                    type="button"
                    onClick={loadMore}
                    disabled={loadingMore}
                    className="h-10 px-5 rounded-full border border-slate-200 bg-white text-sm font-semibold text-slate-700 inline-flex items-center gap-2 hover:bg-slate-50 disabled:opacity-60"
                  >
                    {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />}{' '}{t('Show more')}
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {/* The same footer as the ordering page. Privacy and Terms are under Me. */}
        <footer className="mt-12" style={{ textAlign: 'center', padding: '16px 0 24px', color: '#c8d0dc', fontSize: 9, letterSpacing: '0.03em' }}>
          {t('Powered by')}{' '}
          <span style={{ fontWeight: 700, background: 'linear-gradient(90deg, #fb923c, #e0449a, #8b2fc9)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>
            Sellio
          </span>
        </footer>
      </main>
      </div>

      {/* Phones use the bottom bar's Sell; wider screens keep this button. */}
      <Link
        to={sellHref}
        onClick={hasShop ? (event) => { event.preventDefault(); openSell(); } : undefined}
        className="fixed right-5 z-40 h-12 pl-4 pr-5 rounded-full text-white font-semibold text-[15px] hidden md:inline-flex items-center gap-1.5 shadow-lg shadow-black/20 active:scale-95 transition-transform"
        style={{ background: BRAND_GRADIENT, bottom: 'calc(20px + env(safe-area-inset-bottom, 0px))' }}
      >
        <Plus className="w-5 h-5" />{' '}{t('Sell')}
      </Link>
      {home?.pill && (
        <button
          type="button"
          onClick={home.pill.game ? leaveSearch : home.onMap}
          data-testid="explore-to-map"
          className="hm-pill fixed left-1/2 -translate-x-1/2 z-40 bottom-[calc(76px+env(safe-area-inset-bottom,0px))] md:bottom-5 h-[46px] pl-[17px] pr-5 rounded-full bg-slate-900 text-white text-[15px] font-semibold inline-flex items-center gap-2 whitespace-nowrap shadow-lg shadow-black/25 active:scale-95 transition-transform"
        >
          {home.pill.game ? <Gamepad2 className="w-[18px] h-[18px]" aria-hidden="true" /> : <MapIcon className="w-[18px] h-[18px]" aria-hidden="true" />}{home.pill.label}
        </button>
      )}
      {!home && <ExploreTabBar active="home" />}
    </div>
  );
}

// Sellio's Home. For the people Sellio World is open to (lib/worldAccess.js: Sellio's admins, until
// Alvin opens it) it's the map of the streets round them, with this page as the sheet over it and
// the game a tap away (components/home/MapHome.jsx), where the device can draw it. For everyone
// else it's Explore, as before, and none of that is downloaded.
export default function Explore() {
  const open = useWorldHome();
  if (open && canShow3d()) return <Suspense fallback={<AppLoader />}><MapHome Page={ExplorePage} /></Suspense>;
  return <ExplorePage />;
}
