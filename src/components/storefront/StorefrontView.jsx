/**
 * StorefrontView — the single shared component rendered by BOTH:
 *   1. pages/Storefront.jsx (live public store)
 *   2. StorefrontDesigner preview canvas
 *
 * Props when used in preview mode:
 *   previewMode: true
 *   tenant, storefrontConfig, products, categories — passed in directly
 *
 * Props when used in live mode:
 *   All state is managed internally via useParams + Supabase fetches
 */
import { useState, useEffect, useRef, useCallback, useMemo, forwardRef } from 'react';
import { useBackToClose } from '@/lib/useBackToClose';
import {
  chooseLabel, combineChoices, isMultiChoice, isPicked, isRequiredChoice, missingChoices, normaliseVariants, pickOption,
} from '@/lib/itemOptions';
import {
  Coffee, UtensilsCrossed, IceCream, Salad, Sandwich,
  Drumstick, Tag, Gift, LayoutGrid, ShoppingCart, Clock,
  Cpu, Glasses, Shirt, Trophy, BookOpen, Home, PawPrint,
  Gem, Wrench, Scissors, Sparkles, Search, X, Heart, MessageCircle, Minus, Plus, Flag, MapPin, Truck
} from 'lucide-react';
import LanguageToggle from './LanguageToggle';
import { RatingPill } from '@/components/ratings/RatingParts';
import { sharedWords, useLanguage, useTranslatedTexts } from '@/lib/LanguageContext';
import { fillBlanks } from '@/lib/appText';
import { useKnownLike } from '@/lib/likes';
import { mapLinkProps, placeWithCountry } from '@/lib/nativeApp';
import { extractBannerEdgeAssets, isValidBannerEdgeColor } from '@/lib/bannerEdgeColors';
import { getStorefrontFontStack, getStorefrontTypographyScale } from '@/lib/storefrontTypography';
import { storefrontLayout } from '@/lib/storefrontDefaults';
import ZoomableImage from '@/components/ui-custom/ZoomableImage';
import {
  MenuPhoto, MenuPhotosProvider, PhotoProgress, PhotosOffNote, createPhotoTracker, initialPhotosOff, rememberPhotos, useMenuPhotos,
} from './MenuPhotos';
import { SampleTag, PhotoCredit } from '@/components/ui-custom/PhotoCredit';
import { creditFor } from '@/lib/samplePhotos';
import { didYouMean } from '@/lib/searchSuggest';
import { formatMoney } from '@/lib/money';
import { itemDeals, itemDealText, itemSelling } from '@/lib/shopSelling';
import { cartLineKey, heldInCart, stockLeft, stockLimit } from '@/lib/shopCart';
import { descriptionTexts, foodTexts } from '@/lib/richDescription';
import { useProductRichDetails } from '@/lib/productRichDetails';
import RichDescription from '@/components/rich/RichDescription';
import FoodDetails from '@/components/rich/FoodDetails';

const sfType = pixels => `calc(${pixels}px * var(--sf-type-scale, 1))`;
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));

// The header's back arrow: back to wherever the customer came from (Explore, a listing,
// the Dashboard's Take Order). A menu opened straight from a link or QR code has nothing
// behind it, so it goes to Explore (staff taking an order: the Dashboard).
function leaveStore() {
  if ((window.history.state?.idx ?? 0) > 0) { window.history.back(); return; }
  const staff = new URLSearchParams(window.location.search).get('staff') === 'true';
  // Replaces the menu, so Back from there doesn't bring the menu straight back.
  window.location.replace(staff ? '/Dashboard' : '/explore');
}

export const STOREFRONT_BANNER_MIN_HEIGHT = 120;
export const STOREFRONT_BANNER_MAX_HEIGHT = 360;
export const STOREFRONT_BANNER_DEFAULT_HEIGHT = 220;
export const STOREFRONT_BANNER_MIN_ZOOM = 0.5;
export const STOREFRONT_BANNER_MAX_ZOOM = 3;
export const STOREFRONT_BANNER_DEFAULT_ZOOM = 1;

export function getStorefrontBannerHeight(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return STOREFRONT_BANNER_DEFAULT_HEIGHT;
  return Math.max(STOREFRONT_BANNER_MIN_HEIGHT, Math.min(STOREFRONT_BANNER_MAX_HEIGHT, Math.round(parsed)));
}

export function getStorefrontBannerZoom(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return STOREFRONT_BANNER_DEFAULT_ZOOM;
  return Math.max(STOREFRONT_BANNER_MIN_ZOOM, Math.min(STOREFRONT_BANNER_MAX_ZOOM, parsed));
}

function getResponsiveMenuColumns(isDesktop, isLandscape, density = 'comfortable') {
  if (!isDesktop) return 2;
  if (density === 'compact') return isLandscape ? 5 : 4;
  return isLandscape ? 4 : 3;
}

// ── Currency symbol helper ───────────────────────────────────────────────────
// Prices as the shop's currency writes them (lib/money.js): S$4.50, RM4.50, Rp15.000.

// ── Category icon resolver ──────────────────────────────────────────────────
function getCategoryIcon(name = '') {
  const n = name.toLowerCase();
  // F&B
  if (/drink|beverage|coffee|tea|juice|milk|boba|bubble/.test(n)) return Coffee;
  if (/food|meal|rice|noodle|pasta|main|dinner|lunch/.test(n)) return UtensilsCrossed;
  if (/dessert|cake|sweet|pastry|ice.?cream|waffle|crepe/.test(n)) return IceCream;
  if (/snack|appetizer|starter|side/.test(n)) return Salad;
  if (/pizza|burger|sandwich|wrap|toast/.test(n)) return Sandwich;
  if (/chicken|meat|beef|pork|seafood|fish/.test(n)) return Drumstick;
  if (/set|combo|bundle|promo|deal/.test(n)) return Tag;
  // Retail
  if (/electron|gadget|tech|device|phone|computer|laptop|tablet/.test(n)) return Cpu;
  if (/eyewear|glasses|spectacle|sunglass|lens|optical/.test(n)) return Glasses;
  if (/cloth|fashion|apparel|wear|shirt|dress|pant|shoe|bag|accessory/.test(n)) return Shirt;
  if (/beauty|skincare|cosmetic|makeup|hair|health|wellness/.test(n)) return Sparkles;
  if (/toy|game|sport|outdoor|hobby/.test(n)) return Trophy;
  if (/book|stationery|office|school/.test(n)) return BookOpen;
  if (/home|furniture|decor|kitchen|garden/.test(n)) return Home;
  if (/pet|animal/.test(n)) return PawPrint;
  if (/jewel|watch|ring|necklace/.test(n)) return Gem;
  if (/merch|gift|souvenir/.test(n)) return Gift;
  // Services
  if (/repair|consult|appointment|service/.test(n)) return Wrench;
  if (/salon|spa|nail|massage/.test(n)) return Scissors;
  return LayoutGrid;
}

// ── Hex color → rgba(r, g, b, alpha) helper ─────────────────────────────────
function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// ── Sticky header bar ────────────────────────────────────────────────────────
// Finds the actual scrolling container for Design Store preview mode (the
// preview canvas div) by walking up from the storefront root. Live mode
// scrolls the window, so callers pass the result only when previewMode is
// true. Shared by the floating-search visibility check and the split-view
// active-category tracker so the two can't drift apart.
function findPreviewScrollParent(startEl) {
  let el = startEl;
  let depth = 0;
  while (el && depth < 8) {
    const cs = window.getComputedStyle(el);
    if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') return el;
    el = el.parentElement;
    depth++;
  }
  return null;
}

const StorefrontHeader = forwardRef(function StorefrontHeader({ tenant, primaryColor, cartCount, onCartClick, onHistoryClick, showBackButton = false, isDesktop = false, searchOpen, setSearchOpen, searchQuery, setSearchQuery, stickyTop = 0, safeTop = null, rating = null, onRatingClick }, ref) {
  const branchName = (tenant?.settings?.branch_name || '').trim();
  const address = (tenant?.address || '').trim();
  const truncatedAddress = address.length > 25 ? address.slice(0, 25) + '…' : address;
  // The line opens Maps: the street address when there is one, else the area the shop
  // shows (a home seller's, which never includes their collection address), with the
  // shop's country when it isn't named: the place Settings › Business shows on its map.
  // In the Android app that's the phone's Maps app (see nativeApp.js).
  const mapPlace = placeWithCountry(address || branchName, tenant?.country);
  const mapLink = mapPlace ? mapLinkProps(mapPlace) : {};

  let subLine = '';
  if (branchName && truncatedAddress) {
    subLine = `📍 ${branchName} · ${truncatedAddress}`;
  } else if (branchName) {
    subLine = `📍 ${branchName}`;
  } else if (truncatedAddress) {
    subLine = `📍 ${truncatedAddress}`;
  }

  const { t } = useLanguage();
  const iconBtnBase = { width: 36, height: 36, borderRadius: '50%', border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 };
  // The pill's parts (Your orders, the cart) and the lines between them: 34px high, its parts
  // 36px wide (Alvin, 2 Dec 2026: "Make them smaller and slightly towards the right? Shops with
  // ratings would be hitting the pill already").
  const pillButton = { width: 36, height: 32, border: 'none', background: 'none', borderRadius: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 };
  const pillDivider = { width: 1, height: 16, background: '#e2e8f0', flexShrink: 0 };
  const pillFocus = 'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-300';

  const headerHeight = (subLine ? 64 : 56) + 20 + (rating ? 10 : 0);

  return (
    <>
    <div ref={ref} style={{
      position: 'sticky', top: stickyTop, zIndex: 50,
      height: safeTop ? `calc(${headerHeight}px + ${safeTop})` : headerHeight,
      background: '#ffffff',
      display: 'flex', alignItems: 'center',
      // The right side 8px: the pill sits a little nearer the edge than the back button does.
      padding: '0 8px 0 14px',
      ...(safeTop ? { paddingTop: safeTop } : {}),
      boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
    }}>
      {/* Left: logo + name */}
      {/* Stays tappable while the store is closed (the rest of the menu is switched off). */}
      {showBackButton && (
        <button
          type="button"
          aria-label={t('back')}
          onClick={leaveStore}
          style={{ width: 32, height: 32, borderRadius: '50%', background: '#f1f5f9', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginRight: 6, pointerEvents: 'auto' }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#374151" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5M12 5l-7 7 7 7"/>
          </svg>
        </button>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
        {tenant?.logo_url ? (
          <div style={{ ...iconBtnBase, background: '#f1f5f9', overflow: 'hidden', padding: 0, flexShrink: 0 }}>
            <img src={tenant.logo_url} alt="" decoding="async" className="sellio-photo" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          </div>
        ) : (
          <div style={{ ...iconBtnBase, background: '#f1f5f9', fontWeight: 700, fontSize: sfType(16), color: '#374151', flexShrink: 0 }}>
            {tenant?.name?.[0] || 'S'}
          </div>
        )}
        {/* The name's column takes the room up to the pill (a container for the rating line). */}
        <div style={{ minWidth: 0, flex: 1, containerType: 'inline-size' }}>
          {/* The page's heading (search engines and screen readers): the shop's name. */}
          <h1 style={{ margin: 0, color: '#111827', fontWeight: 700, fontSize: sfType(17), overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {tenant?.name || ''}
          </h1>
          {rating && (
            <button
              type="button"
              onClick={onRatingClick}
              aria-label={fillBlanks(t('seeRatings'), { rated: fillBlanks(t(Number(rating.rating_count) === 1 ? 'ratedByOne' : 'ratedByMany'), { rating: Number(rating.rating).toFixed(1), count: rating.rating_count }) })}
              style={{ display: 'block', maxWidth: '100%', overflow: 'hidden', background: 'none', border: 'none', padding: 0, marginTop: 2, cursor: 'pointer', pointerEvents: 'auto' }}
            >
              {/* "★ 4.8 · 12 ratings" where there's room beside the name, "★ 4.8 (12)" where
                  there isn't (index.css, .sf-rating-long), so it never runs under the pill. */}
              <span className="sf-rating-long"><RatingPill summary={rating} size={12} variant="long" t={sharedWords(t)} /></span>
              <span className="sf-rating-short"><RatingPill summary={rating} size={12} variant="short" t={sharedWords(t)} /></span>
            </button>
          )}
          {subLine && (
            <a
              {...mapLink}
              aria-label={mapPlace ? fillBlanks(t('placeInMaps'), { place: subLine.replace('📍 ', '') }) : undefined}
              onClick={e => e.stopPropagation()}
              style={{ display: 'block', color: '#6b7280', fontSize: sfType(11), overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 2, textDecoration: 'none', pointerEvents: 'auto' }}
            >
              {subLine}
            </a>
          )}
        </div>
      </div>

      {/* Right: the language, Your orders and the cart in one pill (Alvin, 2 Dec 2026: the
          history and cart of B, the language as the pill's first part, "Number 2!"), outlined like
          the cart's stepper. Search is a floating button once the page scrolls
          (ScrollSearchButton below). The language's list hangs from the pill. */}
      <div data-testid="store-header-pill" style={{ position: 'relative', display: 'flex', alignItems: 'center', height: 34, borderRadius: 999, border: '1px solid #e2e8f0', background: '#ffffff', flexShrink: 0, marginLeft: 6 }}>
        <LanguageToggle primaryColor={primaryColor} />
        <span aria-hidden="true" style={pillDivider} />
        <button type="button" aria-label={t('yourOrders')} onClick={onHistoryClick} className={pillFocus} style={{ ...pillButton, pointerEvents: 'auto' }}>
          <Clock size={16} color="#334155" />
        </button>
        <span aria-hidden="true" style={pillDivider} />
        {/* Read out as "Cart (2)": the count is in the name, the badge only shows it. */}
        <button type="button" aria-label={cartCount > 0 ? `${t('cart')} (${cartCount})` : t('cart')} onClick={onCartClick} className={pillFocus} style={{ ...pillButton, position: 'relative', borderRadius: '0 999px 999px 0' }}>
          <ShoppingCart size={16} color="#334155" />
          {cartCount > 0 && (
            <span aria-hidden="true" data-testid="store-cart-badge" style={{ position: 'absolute', top: 0, right: 1, minWidth: 15, height: 15, borderRadius: 8, boxSizing: 'border-box', background: '#ef4444', color: 'white', fontSize: sfType(9), fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 3px', boxShadow: '0 0 0 2px #ffffff' }}>
              {cartCount}
            </span>
          )}
        </button>
      </div>
    </div>
    </>
  );
});

// ── Banner area (below header, behind it effectively) ─────────────────────
// The merchant-approved image remains completely sharp and proportional. When
// a wider viewport leaves horizontal space, only a narrow strip from each edge
// is mirrored and stretched into that decorative space. The actual banner is
// never stretched, cropped or replaced by a blurred duplicate.
function StorefrontBanner({
  primaryColor,
  bannerBgImage,
  positionX,
  positionY,
  height,
  zoom,
  persistedLeftEdgeColor,
  persistedRightEdgeColor,
}) {
  const bannerRef = useRef(null);
  const [edgeAssets, setEdgeAssets] = useState(null);
  const [bannerSize, setBannerSize] = useState({ width: 0, height: 0 });
  const imageZoom = getStorefrontBannerZoom(zoom);
  const rawHorizontalPosition = Number(positionX ?? 50);
  const rawVerticalPosition = Number(positionY ?? 50);
  const horizontalPosition = Number.isFinite(rawHorizontalPosition)
    ? Math.max(0, Math.min(100, rawHorizontalPosition))
    : 50;
  const verticalPosition = Number.isFinite(rawVerticalPosition)
    ? Math.max(0, Math.min(100, rawVerticalPosition))
    : 50;
  const imagePosition = `${horizontalPosition}% ${verticalPosition}%`;

  const storedLeft = isValidBannerEdgeColor(persistedLeftEdgeColor) ? persistedLeftEdgeColor : null;
  const storedRight = isValidBannerEdgeColor(persistedRightEdgeColor) ? persistedRightEdgeColor : null;

  useEffect(() => {
    const banner = bannerRef.current;
    if (!banner) return;
    const update = () => {
      setBannerSize({ width: banner.clientWidth, height: banner.clientHeight });
    };
    const observer = new ResizeObserver(update);
    observer.observe(banner);
    update();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!bannerBgImage) {
      setEdgeAssets(null);
      return;
    }

    let cancelled = false;
    extractBannerEdgeAssets(bannerBgImage)
      .then(assets => {
        if (!cancelled) setEdgeAssets(assets);
      })
      .catch(() => {
        if (!cancelled) setEdgeAssets(null);
      });

    return () => { cancelled = true; };
  }, [bannerBgImage]);

  const leftEdgeColor = storedLeft || edgeAssets?.left || '#f8fafc';
  const rightEdgeColor = storedRight || edgeAssets?.right || '#f8fafc';
  const fallbackBackdrop = bannerBgImage
    ? `linear-gradient(90deg, ${leftEdgeColor} 0%, ${leftEdgeColor} 38%, ${rightEdgeColor} 62%, ${rightEdgeColor} 100%)`
    : primaryColor;

  const aspectRatio = edgeAssets?.aspectRatio || 3;
  const containedWidth = Math.min(
    bannerSize.width,
    bannerSize.height * aspectRatio
  );
  const horizontalSpace = Math.max(0, bannerSize.width - containedWidth * imageZoom);
  const leftGap = horizontalSpace * horizontalPosition / 100;
  const rightGap = horizontalSpace - leftGap;

  const renderEdgeExtension = (side, width, strip, colour) => {
    if (!strip || width < 0.5) return null;
    return (
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          zIndex: 0,
          top: 0,
          bottom: 0,
          [side]: 0,
          width: width + 1,
          overflow: 'hidden',
          background: colour,
          pointerEvents: 'none',
        }}
      >
        <div style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: `url("${strip}")`,
          backgroundSize: '100% 100%',
          backgroundRepeat: 'no-repeat',
          transform: `scaleX(-1) scaleY(${imageZoom})`,
          transformOrigin: `center ${verticalPosition}%`,
          willChange: 'transform',
        }} />
      </div>
    );
  };

  return (
    <div ref={bannerRef} data-storefront-banner="true" style={{
      width: '100%',
      height,
      flexShrink: 0,
      position: 'relative',
      overflow: 'hidden',
      isolation: 'isolate',
      background: fallbackBackdrop,
      transition: 'background 180ms ease',
    }}>
      {bannerBgImage && (
        <>
          {renderEdgeExtension('left', leftGap, edgeAssets?.leftStrip, leftEdgeColor)}
          {renderEdgeExtension('right', rightGap, edgeAssets?.rightStrip, rightEdgeColor)}
          <img
            src={bannerBgImage}
            alt=""
            draggable={false}
            data-banner-photo=""
            style={{
              position: 'relative',
              zIndex: 1,
              width: '100%',
              height: '100%',
              display: 'block',
              objectFit: 'contain',
              objectPosition: imagePosition,
              transform: `scale(${imageZoom})`,
              transformOrigin: imagePosition,
              willChange: 'transform, object-position',
              pointerEvents: 'none',
              userSelect: 'none',
            }}
          />
        </>
      )}
    </div>
  );
}

// Scrolling promo ticker — sits right at the bottom edge of the banner, where
// the old static headline/tagline text used to be. Messages are joined into
// one continuous string with a separator and duplicated once so the loop
// wraps seamlessly with no visible gap or jump.
const PromoMarquee = forwardRef(function PromoMarquee({ messages, primaryColor, safeTop = null }, ref) {
  if (!messages || messages.length === 0) return null;
  const joined = messages.join('   •   ');
  return (
    <div ref={ref} style={{
      position: 'sticky', top: 0, zIndex: 51,
      background: primaryColor, overflow: 'hidden', padding: '7px 0', whiteSpace: 'nowrap',
      ...(safeTop ? { paddingTop: `calc(7px + ${safeTop})` } : {}),
    }}>
      <style>{`
        @keyframes sfPromoScroll { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        .sf-promo-track { display: inline-block; animation: sfPromoScroll ${Math.max(12, messages.join(' ').length * 0.25)}s linear infinite; }
      `}</style>
      <div className="sf-promo-track">
        <span style={{ color: 'white', fontSize: sfType(13), fontWeight: 600, paddingRight: 40 }}>{joined}</span>
        <span style={{ color: 'white', fontSize: sfType(13), fontWeight: 600, paddingRight: 40 }}>{joined}</span>
      </div>
    </div>
  );
});

// ── Category sidebar item ────────────────────────────────────────────────────
function CategorySidebarItem({ cat, isActive, primaryColor, onClick, contentMap = {} }) {
  const Icon = getCategoryIcon(cat.name);
  const catName = contentMap[cat.name] || cat.name;
  const tintBg = hexToRgba(primaryColor, 0.08);
  return (
    <button
      onClick={onClick}
      style={{
        width: '100%', textAlign: 'center', padding: '12px 6px',
        border: 'none', cursor: 'pointer',
        background: isActive ? tintBg : 'transparent',
        borderLeft: isActive ? `3px solid ${primaryColor}` : '3px solid transparent',
        transition: 'all 0.15s', display: 'block',
      }}
    >
      <Icon size={20} style={{ color: isActive ? '#374151' : '#9ca3af', display: 'block', margin: '0 auto 4px' }} />
      <div style={{
        fontSize: sfType(10), fontWeight: isActive ? 600 : 400,
        color: isActive ? '#374151' : '#6b7280',
        lineHeight: 1.25, overflow: 'hidden',
        display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
        wordBreak: 'break-word',
      }}>{catName}</div>
    </button>
  );
}

// ── Main exported component ──────────────────────────────────────────────────
export default function StorefrontView({
  // preview mode: pass data directly
  previewMode = false,
  showBackButton = false,
  onProductModalChange,
  openProductRequest,
  tenant: tenantProp,
  storefrontConfig: storefrontConfigProp,
  theme: themeProp,
  products: productsProp,
  categories: categoriesProp,
  // live mode: pass state setters (optional — live mode manages internally)
  cart = [],
  setCart,
  showCart,
  setShowCart,
  showOrderHistory,
  setShowOrderHistory,
  onAddToCart,
  cartCount = 0,
  cartTotal = 0,
  isDesktop: isDesktopProp,
  isLandscape: isLandscapeProp,
  // The shop's rating (3+ buyers) under its name, and what tapping it does.
  rating = null,
  onRatingClick,
  // A home shop (no saved layout yet) shows a Grid; a business, Split.
  homeShop = false,
  // How a home shop sells (Settings → Selling): its items say how buyers get them. Null for a business.
  selling = null,
  // A store's public page (a home seller's or a business's): the item screen gets Like, Chat,
  // Add to cart and Buy now ({ onBuyNow, onLike, onChat } from Storefront.jsx). Null for a
  // table's order, staff taking an order or the owner's preview: one Add to order button.
  buyerBar = null,
  // A line at the top of the menu (Storefront.jsx: "This is your shop…" for its owner).
  notice = null,
  // Under "Powered by Sellio" (Storefront.jsx: "Block this seller" for a buyer).
  foot = null,
}) {
  const { t } = useLanguage();
  const tenant = tenantProp;
  const storefrontConfig = storefrontConfigProp;
  const theme = themeProp;
  const products = productsProp || [];
  const categories = categoriesProp || [];

  const primaryColor = storefrontConfig?.banner_bg_color || theme?.primary_color || '#6366f1';
  const currency = tenant?.currency || 'SGD';
  const productLayout = storefrontLayout(storefrontConfig, homeShop);
  const menuDensity = storefrontConfig?.menu_density === 'compact' ? 'compact' : 'comfortable';
  const typographyScale = getStorefrontTypographyScale(storefrontConfig?.typography_scale);
  const bannerBgImage = storefrontConfig?.banner_bg_image_url || null;
  const bannerHeight = getStorefrontBannerHeight(storefrontConfig?.banner_height_px);
  const bannerZoom = getStorefrontBannerZoom(storefrontConfig?.banner_zoom);
  const showPromoTicker = storefrontConfig?.show_promo_ticker !== false;
  const showStockBadge = storefrontConfig?.show_stock_badge !== false;
  const showCategoryNavigation = storefrontConfig?.show_category_tabs !== false;

  // Split layout state
  const [activeCategory, setActiveCategory] = useState(null);
  const categoryRefs = useRef({});
  const splitRightRef = useRef(null);
  const rootRef = useRef(null);

  // On a slow connection the customer can switch to the menu without photos (MenuPhotos.jsx).
  // Design Store's preview always shows them.
  const [photosOff, setPhotosOff] = useState(() => (previewMode ? false : initialPhotosOff()));
  const [photoTracker, setPhotoTracker] = useState(null);
  useEffect(() => {
    if (previewMode || photosOff) {
      setPhotoTracker(null);
      return undefined;
    }
    const tracker = createPhotoTracker();
    setPhotoTracker(tracker);
    return () => tracker?.stop();
  }, [previewMode, photosOff]);
  const menuPhotos = useMemo(
    () => ({ off: !previewMode && photosOff, track: photoTracker?.track ?? null }),
    [previewMode, photosOff, photoTracker],
  );
  const menuHasPhotos = !!bannerBgImage || products.some(p => p.image_url);
  const turnPhotosOff = useCallback(() => {
    // Stop the photos still on their way, so they stop using the customer's data.
    rootRef.current?.querySelectorAll('img[data-menu-photo], img[data-banner-photo]').forEach((img) => {
      if (!img.complete) img.removeAttribute('src');
    });
    rememberPhotos(true);
    setPhotosOff(true);
  }, []);
  const turnPhotosOn = useCallback(() => {
    rememberPhotos(false);
    setPhotosOff(false);
  }, []);

  const headerRef = useRef(null);
  const [headerHeight, setHeaderHeight] = useState(84);
  // ResizeObserver instead of a naive every-render measurement - reacts
  // properly to font-load reflow, orientation change, or the subline
  // appearing/disappearing, without re-measuring on every single render.
  useEffect(() => {
    if (!headerRef.current) return;
    const el = headerRef.current;
    const update = () => setHeaderHeight(el.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The promo marquee sits ABOVE the header and needs to be part of the same
  // locked stack — "top promotion banner AND header bar locked" means both,
  // not just the header. Measured the same way as headerHeight (rather than
  // guessing a fixed pixel value) since its content/height can vary, and it
  // may not render at all if there are no promo messages, in which case this
  // correctly settles to 0 and the header just sticks at top:0 by itself.
  const marqueeRef = useRef(null);
  const marqueeRoRef = useRef(null);
  const [marqueeHeight, setMarqueeHeight] = useState(0);
  // Callback ref rather than a run-once useEffect measurement: in the Design
  // Store preview the marquee mounts LATE (products arrive async, and the
  // marquee renders nothing until there are promo messages), so an effect
  // with [] deps captured a null ref and marqueeHeight stayed 0 forever —
  // which pinned the header at top:0 underneath the marquee at the wrong
  // offset. A callback ref fires exactly when the node appears/disappears,
  // whenever in the component's life that happens. (On live this rarely
  // mattered because Storefront.jsx mounts this component with data already
  // loaded — preview is where it bit.)
  const marqueeCallbackRef = useCallback((el) => {
    marqueeRef.current = el;
    if (marqueeRoRef.current) { marqueeRoRef.current.disconnect(); marqueeRoRef.current = null; }
    if (!el) { setMarqueeHeight(0); return; }
    const update = () => setMarqueeHeight(el.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    marqueeRoRef.current = ro;
  }, []);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Set on sidebar-category clicks: suppresses the scroll-position tracker
  // while the smooth scroll it triggered is still in flight, so the sidebar
  // doesn't re-highlight every section the animation passes through.
  const clickScrollUntilRef = useRef(0);

  const [selectedProduct, setSelectedProduct] = useState(null);
  const [selectedVariants, setSelectedVariants] = useState({});
  const [itemNotes, setItemNotes] = useState('');
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  // An item that opened from a link (Buy on a listing or in a chat) is where that link
  // landed, so it adds no Back step of its own: Back returns to the listing or chat.
  // (It opens without a tap, and Android's app can skip a Back step added without one,
  // which left Back doing nothing.) Its ✕ still closes it onto the menu.
  const [linkProductId, setLinkProductId] = useState(null);
  const closeProductModal = () => { setSelectedProduct(null); setSelectedVariants({}); setItemNotes(''); setActiveImageIndex(0); setLinkProductId(null); onProductModalChange?.(false); };
  // Phone/browser Back closes the product details instead of leaving the menu.
  useBackToClose(!!selectedProduct && selectedProduct.id !== linkProductId, closeProductModal);
  // The menu assistant can ask to show an item's product screen: Storefront.jsx
  // sets openProductRequest to a new { product } object (and marks the screen
  // open) in the same tap. Applied while rendering, so the chat closing and the
  // product screen opening land in one update (one Back-button history entry).
  const [handledProductRequest, setHandledProductRequest] = useState(null);
  if (openProductRequest && openProductRequest !== handledProductRequest) {
    setHandledProductRequest(openProductRequest);
    if (!previewMode && openProductRequest.product) {
      setSelectedProduct(openProductRequest.product);
      setActiveImageIndex(0);
      setLinkProductId(openProductRequest.fromLink ? openProductRequest.product.id : null);
    }
  }

  // Screen-size-based (not staff-mode-based, per merchant's explicit direction) -
  // a customer browsing on their own tablet benefits from this too, not just
  // staff taking orders. Prefers the isDesktop prop (passed down from
  // Storefront.jsx, which owns the persistent cart sidebar this needs to stay
  // in sync with); falls back to computing it locally for preview mode, where
  // no such prop is passed.
  const [isDesktopFallback, setIsDesktopFallback] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 768);
  useEffect(() => {
    if (isDesktopProp !== undefined) return;
    const check = () => setIsDesktopFallback(window.innerWidth >= 768);
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [isDesktopProp]);
  const isDesktop = isDesktopProp !== undefined ? isDesktopProp : isDesktopFallback;

  // Portrait vs landscape, independent of the isDesktop breakpoint - a merchant
  // asked specifically for 3 Grid columns on tablet portrait and 4 on
  // landscape, so this needs its own check rather than reusing width alone.
  const [isLandscapeFallback, setIsLandscapeFallback] = useState(() => typeof window !== 'undefined' && window.innerWidth > window.innerHeight);
  useEffect(() => {
    if (isLandscapeProp !== undefined) return;
    const check = () => setIsLandscapeFallback(window.innerWidth > window.innerHeight);
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, [isLandscapeProp]);
  const isLandscape = isLandscapeProp !== undefined ? isLandscapeProp : isLandscapeFallback;

  // Floating search button visibility — simple scroll-position threshold.
  // (Split used to derive this from a JS "is the card pinned" state tied to
  // a whole custom scroll architecture; that architecture caused real
  // problems — unresponsive/unnatural scrolling and broken pull-to-refresh
  // — so Split now scrolls as plain normal page content with the sidebar
  // simply using native CSS position:sticky, same as any ordinary sticky
  // sidebar. This only needs to know the scroll position to decide whether
  // to show the button.)
  const [showFloatingSearch, setShowFloatingSearch] = useState(false);
  useEffect(() => {
    if (productLayout !== 'split') return;
    let target = window;
    if (previewMode) {
      const found = findPreviewScrollParent(rootRef.current?.parentElement);
      if (!found) return;
      target = found;
    }
    const handleScroll = () => {
      const y = target === window ? window.scrollY : target.scrollTop;
      setShowFloatingSearch(y > 180);
    };
    handleScroll();
    target.addEventListener('scroll', handleScroll, { passive: true });
    return () => target.removeEventListener('scroll', handleScroll);
  }, [productLayout, previewMode]);

  const featuredProducts = products.filter(p => p.is_featured === true);
  const hasFeatured = storefrontConfig?.show_featured !== false && featuredProducts.length > 0;
  const categoriesWithProducts = categories.filter(cat => products.some(p => p.category_id === cat.id));
  // Featured products used to be pulled OUT of their category section
  // entirely once marked featured (via a !p.is_featured filter here), so they
  // effectively vanished from their own category once bumped into Today's
  // Picks. A featured product should show in both places — the highlighted
  // Today's Picks section up top, AND its normal category section further
  // down — rather than replacing one with the other.
  const uncategorised = products.filter(p => !categories.some(c => c.id === p.category_id));

  // ── One batched translation request covers EVERY piece of merchant content
  // on this page (all product names/descriptions, all category names, the
  // featured section title) — regardless of which layout is active. This
  // replaces what used to be a separate network call per product card.
  const allContentTexts = useMemo(() => {
    const s = new Set();
    products.forEach(p => { if (p.name) s.add(p.name); if (p.description) s.add(p.description); });
    categories.forEach(c => { if (c.name) s.add(c.name); });
    if (storefrontConfig?.featured_section_title) s.add(storefrontConfig.featured_section_title);
    return [...s];
  }, [products, categories, storefrontConfig?.featured_section_title]);
  const contentMap = useTranslatedTexts(allContentTexts);
  const tr = (text) => contentMap[text] || text;
  const featuredSectionTitle = storefrontConfig?.featured_section_title
    ? tr(storefrontConfig.featured_section_title)
    : t('todaysPicks');

  // Promotional marquee - replaces the old static headline/tagline overlay on
  // the banner, which just repeated the business name already shown right
  // below it. Reuses those same two fields as an optional custom override
  // (so a merchant who already set them keeps seeing their own text, no
  // re-configuration needed) - when both are empty, falls back to
  // auto-generating from Featured items and Special Deals, so every merchant
  // gets a working promo banner with zero setup.
  const promoMessages = useMemo(() => {
    const custom = [storefrontConfig?.banner_headline, storefrontConfig?.banner_tagline].filter(Boolean);
    if (custom.length > 0) return custom;
    const specialDeals = products.filter(p => p.compare_at_price > p.price && !p.is_featured);
    const auto = [
      ...featuredProducts.map(p => `⭐ ${tr(p.name)}`),
      ...specialDeals.map(p => `🏷️ ${tr(p.name)} — now ${formatMoney(p.price, currency)}`),
    ];
    return auto;
  }, [storefrontConfig?.banner_headline, storefrontConfig?.banner_tagline, featuredProducts, products, contentMap, currency]);

  // Filters by name and description (merchants often put distinguishing detail
  // in the description), independent of which layout is active. When a search
  // is active it takes over the product list entirely - category/split
  // sectioning is temporarily bypassed rather than trying to search within
  // each section separately.
  const searchActive = searchQuery.trim().length > 0;
  // A menu search finds a dish by its name or description, as shown (translated) or as the
  // shop wrote it. Finding nothing, it offers the likely spelling (UX state 6).
  const menuFinds = (product, text) => {
    const q = text.trim().toLowerCase();
    return [contentMap[product.name], product.name, contentMap[product.description], product.description]
      .some(value => (value || '').toLowerCase().includes(q));
  };
  const searchedProducts = searchActive ? products.filter(p => menuFinds(p, searchQuery)) : null;
  const searchSuggestion = searchActive && searchedProducts.length === 0
    ? didYouMean(searchQuery, products.flatMap(p => [contentMap[p.name], p.name]).filter(Boolean), text => products.some(p => menuFinds(p, text)))
    : null;

  // Set first active section on load (deals first if present)
  useEffect(() => {
    if (!activeCategory) {
      if (hasFeatured) setActiveCategory('__deals__');
      else if (categoriesWithProducts.length > 0) setActiveCategory(categoriesWithProducts[0].id);
    }
  }, [hasFeatured, categoriesWithProducts.length]);

  // Scroll-position ("scrollspy") active-category tracking.
  // Replaces the IntersectionObserver approach, which watched whole category
  // SECTIONS against a detection band that excluded the bottom 60% of the
  // viewport: a short final section (e.g. "Mains") could never enter that
  // band before the page hit max scroll — so the sidebar stayed stuck on the
  // previous category — and a long section could keep itself active well
  // past its end. This instead highlights the LAST section whose top has
  // crossed just below the sticky marquee+header stack (i.e. the section
  // whose content is actually under the reader), with an explicit
  // bottom-of-scroll fallback that activates the final section — the only
  // correct answer at max scroll. Works against the window in live mode and
  // the preview canvas in the Design Store, and leaves scrolling itself
  // completely native (listener is passive; no scroll hijacking).
  useEffect(() => {
    if (productLayout !== 'split') return;
    const container = previewMode ? findPreviewScrollParent(rootRef.current?.parentElement) : null;
    if (previewMode && !container) return;

    // Section order exactly as rendered in the split product panel.
    const sectionIds = [
      ...(hasFeatured ? ['__deals__'] : []),
      ...categoriesWithProducts.map(c => c.id),
      ...(uncategorised.length > 0 ? ['other'] : []),
    ];
    if (sectionIds.length === 0) return;

    const stack = marqueeHeight + headerHeight;
    let raf = null;

    const compute = () => {
      raf = null;
      // Let a sidebar click's smooth scroll land before tracking resumes.
      if (Date.now() < clickScrollUntilRef.current) return;

      const atBottom = container
        ? container.scrollTop + container.clientHeight >= container.scrollHeight - 2
        : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atBottom) {
        setActiveCategory(sectionIds[sectionIds.length - 1]);
        return;
      }

      const containerTop = container ? container.getBoundingClientRect().top : 0;
      // "Crossed" = the section's top sits at/above the bottom edge of the
      // sticky stack, with a small buffer so a heading that click-scrolled
      // to exactly scroll-margin-top still counts as its own section.
      const boundary = containerTop + stack + 12;
      let current = sectionIds[0];
      for (const id of sectionIds) {
        const el = categoryRefs.current[id];
        if (!el) continue;
        if (el.getBoundingClientRect().top <= boundary) current = id;
        else break;
      }
      setActiveCategory(current);
    };

    const onScroll = () => { if (raf == null) raf = requestAnimationFrame(compute); };
    const target = container || window;
    compute();
    target.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (raf != null) cancelAnimationFrame(raf);
      target.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [productLayout, previewMode, marqueeHeight, headerHeight, categories.length, products.length, hasFeatured, uncategorised.length]);

  const scrollToCategory = (categoryId) => {
    // Suppress the tracker while the smooth scroll is in flight, so it
    // doesn't re-highlight every section the animation passes through and
    // a clicked short section near the bottom keeps its highlight.
    clickScrollUntilRef.current = Date.now() + 700;
    categoryRefs.current[categoryId]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActiveCategory(categoryId);
  };

  const handleAddToCart = (product, variant = null, notes = null, quantity = 1) => {
    if (onAddToCart) onAddToCart(product, variant, notes, quantity);
  };

  const handleProductClick = (product) => {
    if (!previewMode) {
      setSelectedProduct(product);
      setActiveImageIndex(0);
      onProductModalChange?.(true);
    }
  };

  // Determine heights for split layout
  // Header is sticky at top (56px), banner is below header (220px min)
  // Split no longer uses a bounded-height panel or inner scroll at all —
  // see the render below: the sidebar just uses plain CSS position:sticky
  // and the product list is normal in-flow page content, in both live and
  // preview. No JS-computed height needed for either.

  return (
    <MenuPhotosProvider value={menuPhotos}>
    <div ref={rootRef} style={{
      fontFamily: getStorefrontFontStack(storefrontConfig?.font_family),
      '--sf-type-scale': typographyScale,
      maxWidth: (previewMode || isDesktop) ? '100%' : 480,
      margin: '0 auto',
      minHeight: previewMode ? '100%' : '100vh',
      background: '#f8fafc',
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
      // NOTE: overflow-x:hidden must NOT go here. Any non-visible overflow
      // value on an ancestor of a position:sticky element breaks that
      // element's stickiness entirely (it changes what "nearest scrolling
      // ancestor" resolves to) — this exact line briefly broke the sticky
      // header/banner/sidebar site-wide. The horizontal-overflow safety net
      // lives on html/body in index.css instead, which is the real outer
      // scroll boundary and doesn't sit between these sticky elements and
      // the page scroll the way this wrapper div does.
    }}>
      <style>{`
        .sf-no-scrollbar::-webkit-scrollbar { display: none; }
        .sf-no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>

      {/* ── STICKY HEADER ── */}
      {showPromoTicker && <PromoMarquee ref={marqueeCallbackRef} messages={promoMessages} primaryColor={primaryColor} safeTop={previewMode ? null : 'env(safe-area-inset-top, 0px)'} />}

      <StorefrontHeader
        ref={headerRef}
        stickyTop={marqueeHeight}
        safeTop={previewMode || (showPromoTicker && promoMessages?.length > 0) ? null : 'env(safe-area-inset-top, 0px)'}
        tenant={tenant}
        primaryColor={primaryColor}
        cartCount={cartCount}
        onCartClick={() => setShowCart?.(true)}
        onHistoryClick={() => setShowOrderHistory?.(true)}
        rating={previewMode ? null : rating}
        onRatingClick={onRatingClick}
        showBackButton={showBackButton}
        isDesktop={isDesktop}
        searchOpen={searchOpen}
        setSearchOpen={setSearchOpen}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
      />

      {/* ── BANNER (below header) ── */}
      <div style={{ position: 'relative' }}>
        <StorefrontBanner
          primaryColor={primaryColor}
          bannerBgImage={menuPhotos.off ? null : bannerBgImage}
          positionX={storefrontConfig?.banner_position_x}
          positionY={storefrontConfig?.banner_position_y}
          height={bannerHeight}
          zoom={bannerZoom}
          persistedLeftEdgeColor={storefrontConfig?.banner_edge_left_color}
          persistedRightEdgeColor={storefrontConfig?.banner_edge_right_color}
        />
      </div>

      {/* ── WHITE CONTENT SHEET ── */}
      <div style={{
        background: 'white',
        borderRadius: '20px 20px 0 0',
        flex: 1,
        overflow: 'visible',
        marginTop: -24,
        position: 'relative',
        zIndex: 2,
      }}>

        {notice && <div style={{ padding: '14px 16px 2px' }}>{notice}</div>}

        {!previewMode && (menuPhotos.off
          ? (menuHasPhotos ? <PhotosOffNote primaryColor={primaryColor} onPhotosOn={turnPhotosOn} /> : null)
          : <PhotoProgress tracker={photoTracker} primaryColor={primaryColor} topInset={marqueeHeight + headerHeight} onPhotosOff={turnPhotosOff} />)}

        {productLayout === 'split' ? (
          <>
          {/* Floating search button + popup input — now hoisted OUTSIDE the
              searchActive check entirely (it used to live only in the "not
              searching yet" branch below, which meant the instant a query
              existed and searchActive became true, this whole block —
              including the input the user was actively typing into —
              unmounted and got replaced by the results view below, which had
              no input at all. That's exactly why search stopped working
              after one character: the DOM input the user was typing into
              was destroyed after the first keystroke. Now it persists across
              that transition. */}
          {(showFloatingSearch || searchOpen) && (
            /* Zero-height sticky rail. In-flow inside the content sheet, so
               the button is anchored to the storefront's own right edge —
               which is the split product panel's right edge — rather than
               the browser viewport (position:fixed put it at the far right
               of a wide desktop window, outside the centered 1280px store
               column) or the old preview-only position:absolute (which
               scrolled away with the content inside the phone preview).
               Sticky pins it just below the marquee+header stack in BOTH
               live mode (window scroll) and the Design Store preview
               (canvas scroll), and height:0 with a shrink-wrapped inner
               column means it takes no layout space and never blocks taps
               on product rows beneath the same y-band. Still hoisted above
               the searchActive branch: the input must survive the
               transition into search-results view without unmounting. */
            <div style={{ position: 'sticky', top: marqueeHeight + headerHeight + 10, zIndex: 45, height: 0, display: 'flex', justifyContent: 'flex-end', pointerEvents: 'none' }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', paddingRight: 14, flexShrink: 0, pointerEvents: 'auto' }}>
                <button
                  onClick={() => setSearchOpen(v => !v)}
                  style={{
                    width: 34, height: 34, minWidth: 34, minHeight: 34, flex: '0 0 34px',
                    borderRadius: '50%', border: 'none',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: searchOpen ? primaryColor : 'white',
                    boxShadow: '0 2px 10px rgba(0,0,0,0.15)',
                    cursor: 'pointer',
                  }}
                >
                  <Search size={16} color={searchOpen ? 'white' : primaryColor} />
                </button>
                {searchOpen && (
                  <div style={{ marginTop: 8, width: 240, maxWidth: 'calc(100vw - 28px)', flexShrink: 0, padding: 8, borderRadius: 12, background: 'white', boxShadow: '0 4px 20px rgba(0,0,0,0.15)' }}>
                  <div style={{ position: 'relative' }}>
                    <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      autoFocus
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      placeholder={t('searchMenu')}
                      style={{ width: '100%', padding: '9px 12px 9px 32px', borderRadius: 10, border: '1px solid #e5e7eb', background: '#f8fafc', fontSize: sfType(13), outline: 'none', boxSizing: 'border-box' }}
                    />
                    {searchQuery && (
                      <button onClick={() => setSearchQuery('')} style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', display: 'flex' }}>
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>
                )}
              </div>
            </div>
          )}

          {searchActive ? (
            <div style={{ padding: '16px 16px 40px' }}>
              <MenuResultsLabel count={searchedProducts.length} query={searchQuery} />
              {searchedProducts.length === 0 ? (
                <MenuNoMatch query={searchQuery} suggestion={searchSuggestion} onSearch={setSearchQuery} primaryColor={primaryColor} />
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${getResponsiveMenuColumns(isDesktop, isLandscape, menuDensity)}, 1fr)`, gap: menuDensity === 'compact' ? 8 : 10 }}>
                  {searchedProducts.map(product => (
                    <GridCard key={product.id} product={product} currency={currency} primaryColor={primaryColor} storefrontConfig={storefrontConfig} showStockBadge={showStockBadge} onAddToCart={handleAddToCart} onProductClick={handleProductClick} contentMap={contentMap} />
                  ))}
                </div>
              )}
            </div>
          ) : (
          <>
          {/* Plain normal-flow row — no sticky/bounded-height/overflow on the
              row itself. The WHOLE PAGE scrolls normally throughout (or the
              preview canvas, in Design Store); only the sidebar below sticks,
              via native CSS position:sticky, exactly like any ordinary sticky
              sidebar would. This replaces a much more complex "pin the whole
              row + scroll an inner panel" design that fought the browser's
              own scroll physics — it made scrolling feel unresponsive on real
              touch devices and broke native pull-to-refresh. */}
          <div style={{ display: 'flex' }}>
            {/* Left category sidebar — sticks below the header once scrolled
                up to it (native CSS sticky handles the timing automatically:
                it only engages once the banner above has fully scrolled past,
                exactly matching "locks below the header once the storefront
                banner is gone"). No bounded height or internal scroll — it
                just sizes to its own content. */}
            {showCategoryNavigation && <div className="sf-no-scrollbar" style={{
              width: isDesktop ? 180 : 'clamp(72px, 20vw, 100px)',
              flexShrink: 0,
              position: 'sticky',
              top: marqueeHeight + headerHeight,
              alignSelf: 'flex-start',
              borderRight: '1px solid #f1f5f9',
              background: '#fafafa',
            }}>
              {hasFeatured && (
                <CategorySidebarItem
                  cat={{ id: '__deals__', name: `${featuredSectionTitle} ⭐` }}
                  isActive={activeCategory === '__deals__'}
                  primaryColor={primaryColor}
                  onClick={() => scrollToCategory('__deals__')}
                />
              )}
              {categoriesWithProducts.map(cat => (
                <CategorySidebarItem
                  key={cat.id}
                  cat={cat}
                  isActive={activeCategory === cat.id}
                  primaryColor={primaryColor}
                  onClick={() => scrollToCategory(cat.id)}
                  contentMap={contentMap}
                />
              ))}
              {uncategorised.length > 0 && (
                <CategorySidebarItem
                  cat={{ id: 'other', name: t('other') }}
                  isActive={activeCategory === 'other'}
                  primaryColor={primaryColor}
                  onClick={() => scrollToCategory('other')}
                />
              )}
            </div>}

            {/* Right product panel — plain normal-flow content, scrolls with
                the rest of the page all the way to the footer. minWidth: 0
                is required here: flex items default to min-width:auto, which
                refuses to shrink below the content's natural width — if any
                product name/description doesn't wrap the way expected, that
                silently forces this whole row (and the whole page) wider
                than the viewport, causing exactly the horizontal overflow
                that was cutting off the sidebar and header text on mobile. */}
            <div
              id="split-right-panel"
              ref={splitRightRef}
              className="sf-no-scrollbar"
              style={{ flex: 1, minWidth: 0, paddingBottom: 80 }}
            >
              {/* Special Deals section */}
              {hasFeatured && (
                <div ref={el => categoryRefs.current['__deals__'] = el} data-category-id="__deals__" style={{ scrollMarginTop: marqueeHeight + headerHeight + 8 }}>
                  <p style={{ fontSize: sfType(13), fontWeight: 700, padding: '12px 14px 6px', color: '#1e293b', margin: 0, background: 'white', borderBottom: '1px solid #f1f5f9' }}>{featuredSectionTitle} ⭐</p>
                  <div style={{ padding: '4px 10px' }}>
                    {featuredProducts.map(product => <ProductRowItem key={product.id} product={product} currency={currency} primaryColor={primaryColor} storefrontConfig={storefrontConfig} onAddToCart={handleAddToCart} onProductClick={handleProductClick} featured={true} contentMap={contentMap} isDesktop={isDesktop} />)}
                  </div>
                </div>
              )}
              {categoriesWithProducts.map(cat => {
                const catProducts = products.filter(p => p.category_id === cat.id);
                if (!catProducts.length) return null;
                return (
                  <div
                    key={cat.id}
                    ref={el => categoryRefs.current[cat.id] = el}
                    data-category-id={cat.id}
                    style={{ scrollMarginTop: marqueeHeight + headerHeight + 8 }}
                  >
                    <p style={{
                      fontSize: sfType(13), fontWeight: 700, padding: '12px 14px 6px',
                      color: '#1e293b', margin: 0,
                      background: 'white', borderBottom: '1px solid #f1f5f9',
                    }}>{tr(cat.name)}</p>
                    <div style={{ padding: '4px 10px' }}>
                      {catProducts.map(product => <ProductRowItem key={product.id} product={product} currency={currency} primaryColor={primaryColor} storefrontConfig={storefrontConfig} onAddToCart={handleAddToCart} onProductClick={handleProductClick} contentMap={contentMap} isDesktop={isDesktop} />)}
                    </div>
                  </div>
                );
              })}
              {uncategorised.length > 0 && (
                <div ref={el => categoryRefs.current['other'] = el} data-category-id="other" style={{ scrollMarginTop: marqueeHeight + headerHeight + 8 }}>
                  <p style={{ fontSize: sfType(13), fontWeight: 700, padding: '12px 14px 6px', color: '#1e293b', margin: 0, background: 'white', borderBottom: '1px solid #f1f5f9' }}>{t('other')}</p>
                  <div style={{ padding: '4px 10px' }}>
                    {uncategorised.map(product => <ProductRowItem key={product.id} product={product} currency={currency} primaryColor={primaryColor} storefrontConfig={storefrontConfig} onAddToCart={handleAddToCart} onProductClick={handleProductClick} contentMap={contentMap} isDesktop={isDesktop} />)}
                  </div>
                </div>
              )}
            </div>
          </div>
          </>
          )}
          </>
        ) : (
          /* ── OTHER LAYOUTS ── */
          <NonSplitContent
            products={products}
            categories={categories}
            primaryColor={primaryColor}
            currency={currency}
            storefrontConfig={storefrontConfig}
            showStockBadge={showStockBadge}
            onAddToCart={handleAddToCart}
            onProductClick={handleProductClick}
            contentMap={contentMap}
            isDesktop={isDesktop}
            isLandscape={isLandscape}
            searchOpen={searchOpen}
            setSearchOpen={setSearchOpen}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            searchActive={searchActive}
            searchedProducts={searchedProducts}
            searchSuggestion={searchSuggestion}
            stickyTop={marqueeHeight + headerHeight}
          />
        )}

        {/* Powered by footer */}
        <div style={{ textAlign: 'center', padding: '16px 0 24px', color: '#c8d0dc', fontSize: sfType(9), letterSpacing: '0.03em' }}>
          {fillBlanks(t('poweredBy'), {
            name: <span style={{ fontWeight: 700, background: 'linear-gradient(90deg, #fb923c, #e0449a, #8b2fc9)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>Sellio</span>,
          })}
          {foot && <div style={{ letterSpacing: 0 }}>{foot}</div>}
        </div>
      </div>

      {/* Product detail modal - live mode only */}
      {!previewMode && selectedProduct && (
        <ProductDetailModal
          product={selectedProduct}
          selling={selling}
          currency={currency}
          primaryColor={primaryColor}
          storefrontConfig={storefrontConfig}
          selectedVariants={selectedVariants}
          setSelectedVariants={setSelectedVariants}
          itemNotes={itemNotes}
          setItemNotes={setItemNotes}
          activeImageIndex={activeImageIndex}
          setActiveImageIndex={setActiveImageIndex}
          onAddToCart={handleAddToCart}
          onClose={closeProductModal}
          contentMap={contentMap}
          buyerBar={buyerBar}
          cartLines={cart}
        />
      )}
    </div>
    </MenuPhotosProvider>
  );
}

// ── Menu search: how many it found, and what to try when it found nothing ────
function MenuResultsLabel({ count, query }) {
  const { t } = useLanguage();
  return (
    <p style={{ fontSize: sfType(12), fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '4px 0 12px', overflowWrap: 'anywhere' }}>
      {fill(t(count === 1 ? 'searchResultOne' : 'searchResults'), { count, query: query.trim() })}
    </p>
  );
}

// "Did you mean Kaya toast?" with one tap to search for it; else back to the whole menu.
function MenuNoMatch({ query, suggestion, onSearch, primaryColor }) {
  const { t } = useLanguage();
  const [before, after = ''] = t('didYouMean').split('{suggestion}');
  return (
    <div data-testid="menu-no-match" style={{ textAlign: 'center', padding: '40px 16px' }}>
      <p style={{ fontSize: sfType(32), margin: '0 0 12px' }}>🔍</p>
      <p style={{ color: '#0f172a', fontWeight: 700, fontSize: sfType(15), margin: 0, overflowWrap: 'anywhere' }}>{fill(t('noMenuMatch'), { query: query.trim() })}</p>
      {suggestion && (
        <p data-testid="did-you-mean" style={{ color: '#475569', fontSize: sfType(14), margin: '8px 0 0' }}>
          {before}
          <button type="button" onClick={() => onSearch(suggestion)} style={{ border: 'none', background: 'none', padding: 0, font: 'inherit', fontWeight: 700, color: primaryColor, textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}>
            {suggestion}
          </button>
          {after}
        </p>
      )}
      <button
        type="button"
        data-testid="menu-no-match-action"
        onClick={() => onSearch(suggestion || '')}
        style={{
          marginTop: 18, minHeight: 40, maxWidth: '100%', padding: '8px 18px', borderRadius: 999, cursor: 'pointer',
          fontSize: sfType(13), fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          ...(suggestion
            ? { border: 'none', background: primaryColor, color: '#ffffff' }
            : { border: '1px solid #e2e8f0', background: '#ffffff', color: '#334155' }),
        }}
      >
        {suggestion ? fill(t('searchFor'), { query: suggestion }) : t('showWholeMenu')}
      </button>
    </div>
  );
}

// ── Product row item (split layout) ─────────────────────────────────────────
function ProductRowItem({ product, currency, primaryColor, storefrontConfig, onAddToCart, onProductClick, featured = false, contentMap = {}, isDesktop = false }) {
  const { t } = useLanguage();
  const { off: photosOff } = useMenuPhotos();
  const isOutOfStock = product.track_inventory && product.stock_quantity === 0;
  const name = contentMap[product.name] || product.name;
  const description = contentMap[product.description] || product.description;
  const isCompact = storefrontConfig?.menu_density === 'compact';
  const showStockBadge = storefrontConfig?.show_stock_badge !== false;
  const thumbSize = isDesktop ? (isCompact ? 78 : 92) : (isCompact ? 64 : 72);
  return (
    <div
      onClick={() => onProductClick(product)}
      style={{
        display: 'flex',
        gap: isDesktop ? (isCompact ? 10 : 14) : (isCompact ? 8 : 10),
        alignItems: 'center',
        padding: isDesktop ? (isCompact ? '10px 0' : '14px 0') : (isCompact ? '7px 0' : '10px 0'),
        borderBottom: '1px solid #f8f9fa',
        cursor: 'pointer',
      }}
    >
      {/* The menu without photos is a list of words: no photo, and no empty square for one. */}
      {!photosOff && (
        <div className="sellio-photo-slot" style={{ position: 'relative', flexShrink: 0, borderRadius: 10 }}>
          {product.image_url
            ? <MenuPhoto src={product.image_url} style={{ width: thumbSize, height: thumbSize, borderRadius: 10, objectFit: 'cover', display: 'block' }} />
            : <div style={{ width: thumbSize, height: thumbSize, borderRadius: 10, background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: sfType(24) }}>🛍️</div>
          }
          {featured && (
            <span style={{ position: 'absolute', bottom: 4, left: 4, background: '#f59e0b', color: 'white', fontSize: sfType(9), fontWeight: 700, borderRadius: 4, padding: '1px 5px', lineHeight: 1.6 }}>★ {t('featured')}</span>
          )}
        </div>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontWeight: 600, fontSize: sfType(isDesktop ? 15 : 13), margin: '0 0 2px', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {photosOff && featured && (
            <span style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: 6, background: '#f59e0b', color: 'white', fontSize: sfType(9), fontWeight: 700, borderRadius: 4, padding: '1px 5px', lineHeight: 1.6 }}>★ {t('featured')}</span>
          )}
          {name}
        </p>
        {storefrontConfig?.show_product_description !== false && product.description && (
          isDesktop
            ? <p style={{ fontSize: sfType(12), color: '#64748b', margin: '0 0 6px', lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{description}</p>
            : <p style={{ fontSize: sfType(11), color: '#64748b', margin: '0 0 4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{description}</p>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {product.compare_at_price > product.price && (
            <span style={{ fontSize: sfType(11), color: '#94a3b8', textDecoration: 'line-through' }}>{formatMoney(product.compare_at_price, currency)}</span>
          )}
          <p style={{ fontSize: sfType(13), fontWeight: 700, color: primaryColor, margin: 0 }}>{formatMoney(product.price, currency)}</p>
        </div>
      </div>
      {isOutOfStock
        ? (showStockBadge ? <span style={{ fontSize: sfType(10), color: '#dc2626', fontWeight: 600, flexShrink: 0 }}>{t('soldOut')}</span> : null)
        : <button onClick={(e) => { e.stopPropagation(); if (product.variants?.length > 0) { onProductClick(product); } else { onAddToCart(product); } }}
            style={{ width: 30, height: 30, borderRadius: '50%', background: primaryColor, border: 'none', color: 'white', fontSize: sfType(20), cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, lineHeight: 1 }}>+</button>
      }
    </div>
  );
}

// ── Non-split content (grid / list / carousel) ───────────────────────────────
function NonSplitContent({ products, categories, primaryColor, currency, storefrontConfig, showStockBadge, onAddToCart, onProductClick, contentMap, isDesktop = false, isLandscape = false, searchOpen, setSearchOpen, searchQuery, setSearchQuery, searchActive = false, searchedProducts = [], searchSuggestion = null, stickyTop = 84 }) {
  const { t } = useLanguage();
  const tr = (text) => contentMap[text] || text;
  const [selectedCategory, setSelectedCategory] = useState(null);
  const featuredProducts = products.filter(p => p.is_featured === true);
  const specialDealProducts = products.filter(p => p.compare_at_price > p.price && !p.is_featured);
  const filteredProducts = products.filter(p =>
    selectedCategory === null || p.category_id === selectedCategory
  );
  const productLayout = storefrontConfig?.product_layout || 'grid';
  const isGrid = productLayout === 'grid';
  const menuDensity = storefrontConfig?.menu_density === 'compact' ? 'compact' : 'comfortable';
  const gridGap = menuDensity === 'compact' ? 8 : 10;
  const gridColumns = getResponsiveMenuColumns(isDesktop, isLandscape, menuDensity);

  return (
    <>
      {/* Category tabs + search bar. In-flow and full-width within the
          storefront content, sticking directly beneath the marquee+header
          stack (stickyTop = measured marquee + header heights, so it works
          with or without a promo marquee). minWidth:0 on the tabs strip
          guarantees it shrinks and scrolls horizontally instead of ever
          widening the bar past the panel; marginLeft:auto keeps the round
          search button pinned to the right edge even when category tabs are
          hidden (show_category_tabs off / no categories). */}
      <div style={{ position: 'sticky', top: stickyTop, zIndex: 45, background: 'white' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px 10px 16px' }}>
          {storefrontConfig?.show_category_tabs !== false && categories.length > 0 && (
            <div className="sf-no-scrollbar" style={{ display: 'flex', gap: 8, overflowX: 'auto', flex: 1, minWidth: 0 }}>
              {[{ id: null, name: t('all') }, ...categories].map(cat => (
                <button key={cat.id} onClick={() => setSelectedCategory(cat.id)} style={{
                  flexShrink: 0, padding: '7px 16px', borderRadius: 20, fontSize: sfType(13), cursor: 'pointer', border: 'none',
                  fontWeight: selectedCategory === cat.id ? 600 : 400,
                  background: selectedCategory === cat.id ? primaryColor : '#f1f5f9',
                  color: selectedCategory === cat.id ? 'white' : '#64748b',
                }}>{tr(cat.name)}</button>
              ))}
            </div>
          )}
          <button
            onClick={() => setSearchOpen?.(v => !v)}
            style={{ flexShrink: 0, marginLeft: 'auto', width: 34, height: 34, borderRadius: '50%', border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', background: searchOpen ? primaryColor : `${primaryColor}1A` }}
          >
            <Search size={16} color={searchOpen ? 'white' : primaryColor} />
          </button>
        </div>
        {searchOpen && (
          <div style={{ padding: '0 14px 12px', borderBottom: '1px solid #f1f5f9' }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
              <input
                autoFocus
                value={searchQuery}
                onChange={e => setSearchQuery?.(e.target.value)}
                placeholder={t('searchMenu')}
                style={{ width: '100%', padding: '9px 12px 9px 32px', borderRadius: 10, border: '1px solid #e5e7eb', background: '#f8fafc', fontSize: sfType(13), outline: 'none', boxSizing: 'border-box' }}
              />
              {searchQuery && (
                <button onClick={() => setSearchQuery?.('')} style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', display: 'flex' }}>
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div style={{ padding: '16px 16px 0' }}>
        {searchActive ? (
          <>
            <MenuResultsLabel count={searchedProducts.length} query={searchQuery} />
            {searchedProducts.length === 0 ? (
              <MenuNoMatch query={searchQuery} suggestion={searchSuggestion} onSearch={setSearchQuery} primaryColor={primaryColor} />
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${gridColumns}, 1fr)`, gap: gridGap }}>
                {searchedProducts.map(product => <GridCard key={product.id} product={product} currency={currency} primaryColor={primaryColor} storefrontConfig={storefrontConfig} showStockBadge={showStockBadge} onAddToCart={onAddToCart} onProductClick={onProductClick} contentMap={contentMap} />)}
              </div>
            )}
          </>
        ) : (
        <>
        {storefrontConfig?.show_featured !== false && featuredProducts.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <p style={{ fontSize: sfType(12), fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '0 0 10px' }}>
              {storefrontConfig?.featured_section_title ? tr(storefrontConfig.featured_section_title) : t('todaysPicks')} ⭐
            </p>
            {isGrid ? (
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${gridColumns}, 1fr)`, gap: gridGap }}>
                {featuredProducts.map(product => <GridCard key={product.id} product={product} currency={currency} primaryColor={primaryColor} storefrontConfig={storefrontConfig} showStockBadge={showStockBadge} onAddToCart={onAddToCart} onProductClick={onProductClick} contentMap={contentMap} />)}
              </div>
            ) : (
              featuredProducts.map(product => <FeaturedCard key={product.id} product={product} currency={currency} primaryColor={primaryColor} storefrontConfig={storefrontConfig} showStockBadge={showStockBadge} onAddToCart={onAddToCart} onProductClick={onProductClick} contentMap={contentMap} />)
            )}
          </div>
        )}
        {specialDealProducts.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <p style={{ fontSize: sfType(12), fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '0 0 10px' }}>
              🏷️ {t('specialDeals')}
            </p>
            {isGrid ? (
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${gridColumns}, 1fr)`, gap: gridGap }}>
                {specialDealProducts.map(product => <GridCard key={product.id} product={product} currency={currency} primaryColor={primaryColor} storefrontConfig={storefrontConfig} showStockBadge={showStockBadge} onAddToCart={onAddToCart} onProductClick={onProductClick} contentMap={contentMap} />)}
              </div>
            ) : (
              specialDealProducts.map(product => <FeaturedCard key={product.id} product={product} currency={currency} primaryColor={primaryColor} storefrontConfig={storefrontConfig} showStockBadge={showStockBadge} onAddToCart={onAddToCart} onProductClick={onProductClick} contentMap={contentMap} />)
            )}
          </div>
        )}
        {productLayout === 'grid' && (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${gridColumns}, 1fr)`, gap: gridGap }}>
            {filteredProducts.map(product => <GridCard key={product.id} product={product} currency={currency} primaryColor={primaryColor} storefrontConfig={storefrontConfig} showStockBadge={showStockBadge} onAddToCart={onAddToCart} onProductClick={onProductClick} contentMap={contentMap} />)}
          </div>
        )}
        {productLayout === 'list' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: isDesktop ? 640 : 'none' }}>
            {filteredProducts.map(product => <ProductRowItem key={product.id} product={product} currency={currency} primaryColor={primaryColor} storefrontConfig={storefrontConfig} onAddToCart={onAddToCart} onProductClick={onProductClick} contentMap={contentMap} isDesktop={isDesktop} />)}
          </div>
        )}
        {filteredProducts.length === 0 && featuredProducts.length === 0 && (
          <div style={{ textAlign: 'center', padding: '48px 16px' }}>
            <p style={{ fontSize: sfType(32), margin: '0 0 12px' }}>🛍️</p>
            <p style={{ color: '#94a3b8', fontSize: sfType(14) }}>{t('noProductsFound')}</p>
          </div>
        )}
        </>
        )}
      </div>
    </>
  );
}

function FeaturedCard({ product, currency, primaryColor, storefrontConfig, showStockBadge, onAddToCart, onProductClick, contentMap = {} }) {
  const { t } = useLanguage();
  const { off: photosOff } = useMenuPhotos();
  const isOutOfStock = product.track_inventory && product.stock_quantity === 0;
  const name = contentMap[product.name] || product.name;
  const description = contentMap[product.description] || product.description;
  const isCompact = storefrontConfig?.menu_density === 'compact';
  const imageSize = isCompact ? 94 : 110;
  return (
    <div onClick={() => onProductClick(product)} style={{ display: 'flex', background: '#f8fafc', borderRadius: isCompact ? 11 : 14, overflow: 'hidden', marginBottom: isCompact ? 7 : 10, border: '0.5px solid #e5e7eb', cursor: 'pointer' }}>
      {product.image_url && !photosOff && (
        <div className="sellio-photo-slot" style={{ width: imageSize, height: imageSize, flexShrink: 0 }}>
          <MenuPhoto src={product.image_url} style={{ width: imageSize, height: imageSize, objectFit: 'cover', display: 'block' }} />
        </div>
      )}
      <div style={{ flex: 1, padding: isCompact ? 9 : 12, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <div>
          <p style={{ fontWeight: 600, fontSize: sfType(14), margin: '0 0 3px', color: '#0f172a' }}>{name}</p>
          {storefrontConfig?.show_product_description !== false && product.description && (
            <p style={{ fontSize: sfType(12), color: '#64748b', margin: 0, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{description}</p>
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {product.compare_at_price > product.price && (
              <span style={{ fontSize: sfType(12), color: '#94a3b8', textDecoration: 'line-through' }}>{formatMoney(product.compare_at_price, currency)}</span>
            )}
            <span style={{ fontSize: sfType(15), fontWeight: 700, color: primaryColor }}>{formatMoney(product.price, currency)}</span>
          </div>
          {isOutOfStock && showStockBadge
            ? <span style={{ fontSize: sfType(11), color: '#dc2626', fontWeight: 600, background: '#fee2e2', padding: '4px 10px', borderRadius: 999 }}>{t('soldOut')}</span>
            : !isOutOfStock && <button onClick={(e) => { e.stopPropagation(); if (product.variants?.length > 0) { onProductClick(product); } else { onAddToCart(product); } }} style={{ background: primaryColor, color: 'white', border: 'none', borderRadius: 8, padding: '6px 14px', fontSize: sfType(12), fontWeight: 600, cursor: 'pointer' }}>{t('addToOrder')}</button>
          }
        </div>
      </div>
    </div>
  );
}

function GridCard({ product, currency, primaryColor, storefrontConfig, showStockBadge, onAddToCart, onProductClick, contentMap = {} }) {
  const { t } = useLanguage();
  const { off: photosOff } = useMenuPhotos();
  const isOutOfStock = product.track_inventory && product.stock_quantity === 0;
  const name = contentMap[product.name] || product.name;
  const description = contentMap[product.description] || product.description;
  const isCompact = storefrontConfig?.menu_density === 'compact';
  return (
    <div onClick={() => onProductClick(product)} style={{ background: '#fff', borderRadius: isCompact ? 9 : 12, border: '0.5px solid #e5e7eb', overflow: 'hidden', cursor: 'pointer' }}>
      {!photosOff && (
        <div className="sellio-photo-slot" style={{ position: 'relative' }}>
          {product.image_url
            ? <><MenuPhoto src={product.image_url} style={{ width: '100%', aspectRatio: '1', objectFit: 'cover' }} />{creditFor(product.image_credits, product.image_url) && <SampleTag t={sharedWords(t)} />}</>
            : <div style={{ width: '100%', aspectRatio: '1', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: sfType(32) }}>🛍️</div>
          }
          {isOutOfStock && showStockBadge && (
            <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ color: 'white', fontWeight: 700, fontSize: sfType(12) }}>{t('soldOut')}</span>
            </div>
          )}
        </div>
      )}
      <div style={{ padding: isCompact ? 7 : 10 }}>
        <p style={{ fontWeight: 600, fontSize: sfType(isCompact ? 12 : 13), margin: '0 0 2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#0f172a' }}>{name}</p>
        {storefrontConfig?.show_product_description !== false && product.description && (
          <p style={{ fontSize: sfType(11), color: '#64748b', margin: '0 0 6px', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{description}</p>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {product.compare_at_price > product.price && (
              <span style={{ fontSize: sfType(11), color: '#94a3b8', textDecoration: 'line-through' }}>{formatMoney(product.compare_at_price, currency)}</span>
            )}
            <span style={{ fontSize: sfType(13), fontWeight: 700, color: primaryColor }}>{formatMoney(product.price, currency)}</span>
          </div>
          {!isOutOfStock && (
            <button onClick={(e) => { e.stopPropagation(); if (product.variants?.length > 0) { onProductClick(product); } else { onAddToCart(product); } }}
              style={{ width: 28, height: 28, borderRadius: '50%', background: primaryColor, color: 'white', border: 'none', fontSize: sfType(18), cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 }}>+</button>
          )}
          {/* Without photos, Sold out has no photo to sit on: it goes where the + would be. */}
          {isOutOfStock && showStockBadge && photosOff && (
            <span style={{ fontSize: sfType(10), color: '#dc2626', fontWeight: 600, flexShrink: 0 }}>{t('soldOut')}</span>
          )}
        </div>
      </div>
    </div>
  );
}

// ── A home seller's item: the bar at the foot of its screen ──────────────────
const LIKE_RED = '#e11d48';

function CartPlusIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="21" r="1" />
      <circle cx="19" cy="21" r="1" />
      <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
      <path d="M13.6 8.8v5" />
      <path d="M11.1 11.3h5" />
    </svg>
  );
}

// Like and Chat: an icon with its word under it (as on Explore listings).
function BarIconButton({ label, pressed, onClick, caption, captionColor = '#334155', testId, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      data-testid={testId}
      style={{ width: 52, height: 52, flexShrink: 0, borderRadius: 12, border: 'none', background: 'none', padding: 0, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3 }}
    >
      {children}
      <span style={{ fontSize: sfType(11), fontWeight: 600, lineHeight: 1, color: captionColor }}>{caption}</span>
    </button>
  );
}

// "2 items left" (or "Only 2 items left"), and " · 1 in your cart" when the cart holds some of
// the item (Alvin, 24 Nov 2026), in the store page's language. left: stockLeft(product).
export function storeStockText(t, left, inCart = 0, only = false) {
  const n = Math.max(0, Math.floor(Number(left) || 0));
  const key = only ? (n === 1 ? 'onlyItemLeft' : 'onlyItemsLeft') : (n === 1 ? 'itemLeft' : 'itemsLeft');
  const head = t(key).replace('{count}', String(n));
  const held = Math.max(0, Math.floor(Number(inCart) || 0));
  return held > 0 ? `${head} · ${t('inYourCart').replace('{count}', String(held))}` : head;
}

// How buyers get a home seller's item (Alvin, 2 Jan 2027): collection, delivery and its charge, under
// the price, so they know before Buy now. Its Explore page says the same (lib/shopSelling.js, itemDeals).
const DEAL_ICONS = { collection: MapPin, delivery: Truck };
function ItemDeals({ product, selling, currency, primaryColor }) {
  const { lang } = useLanguage();
  const deals = itemDeals(product, itemSelling(product, selling));
  if (!deals.length) return null;
  return (
    <ul data-testid="item-deals" style={{ listStyle: 'none', margin: '0 0 16px', padding: '12px 14px', display: 'grid', gap: 10, borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
      {deals.map((deal) => {
        const Icon = DEAL_ICONS[deal.way];
        const { title, detail } = itemDealText(deal, lang, currency);
        return (
          <li key={deal.way} style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <Icon size={18} color={primaryColor} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
            <div style={{ minWidth: 0, fontSize: sfType(13), lineHeight: 1.4, overflowWrap: 'anywhere' }}>
              <p style={{ margin: 0, fontWeight: 600, color: '#0f172a' }}>{title}</p>
              <p style={{ margin: 0, color: '#64748b' }}>{detail}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ── Product detail modal ─────────────────────────────────────────────────────
function ProductDetailModal({ product, selling = null, currency, primaryColor, storefrontConfig, selectedVariants, setSelectedVariants, itemNotes, setItemNotes, activeImageIndex, setActiveImageIndex, onAddToCart, onClose, contentMap = {}, buyerBar = null, cartLines = [] }) {
  const { t, lang } = useLanguage();
  const name = contentMap[product.name] || product.name;
  const description = contentMap[product.description] || product.description;
  const allImages = [product.image_url, ...(product.images || [])].filter(Boolean);
  const activeImage = allImages[activeImageIndex];
  const [lightboxOpen, setLightboxOpen] = useState(false);
  useBackToClose(lightboxOpen, () => setLightboxOpen(false));
  // The description with its words and photos, and food details (Alvin, 29 Nov 2026): loaded as
  // the item opens; their pieces translate like the menu's words (LanguageContext).
  const rich = useProductRichDetails(product.id);
  const richDoc = rich?.description_doc || null;
  const foodInfo = rich?.food_info || null;
  const richPieces = useMemo(() => [...descriptionTexts(richDoc), ...foodTexts(foodInfo)], [richDoc, foodInfo]);
  const pieceMap = useTranslatedTexts(richPieces);
  const translatePiece = (text) => pieceMap[text];
  const [descriptionPhoto, setDescriptionPhoto] = useState(null);
  useBackToClose(!!descriptionPhoto, () => setDescriptionPhoto(null));
  const touchStartX = useRef(null);
  const optionGroups = normaliseVariants(product.variants, product.price);
  const missingOptions = missingChoices(optionGroups, selectedVariants);
  // How many (Alvin, 23 Nov 2026): 1 each time an item opens; Add to cart, Buy now and Add to
  // order take that many, and their price is for that many.
  const [quantity, setQuantity] = useState(1);
  useEffect(() => { setQuantity(1); }, [product.id]);
  const unitPrice = (parseFloat(product.price) || 0) + (combineChoices(selectedVariants)?.price_modifier || 0);
  const linePrice = formatMoney(unitPrice * quantity, currency);
  // The item's likes on a store's public page (known once Explore has it; none on the shop's
  // own page, and none for an item that isn't on Explore, which can't be liked or chatted about).
  const like = useKnownLike(buyerBar ? product.id : null);
  const social = !!buyerBar && !!like && !like.own;
  // The seller's stock, when they count it (Alvin, 23 Nov 2026): the number stops there,
  // counting what the cart already holds. Buy now fills this choice's own line (the item's
  // other lines count); Add to cart and Add to order add on top of all its lines.
  const limit = stockLimit(product);
  const soldOut = limit === 0;
  const lineKey = cartLineKey(product.id, combineChoices(selectedVariants), itemNotes.trim() || null);
  const held = buyerBar ? heldInCart(cartLines, product.id, lineKey) : heldInCart(cartLines, product.id);
  const most = Math.max(0, limit - held);
  const full = !soldOut && most < 1;
  // Under the quantity: how many the seller has left, and how many of the item the cart holds.
  const left = stockLeft(product);
  const inCart = heldInCart(cartLines, product.id);
  // The choice (or the cart) changed under the chosen number: down to what's left.
  useEffect(() => {
    if (most >= 1 && quantity > most) setQuantity(most);
  }, [most, quantity]);
  const chooseText = () => {
    const groupName = String(missingOptions[0]?.name || '').trim();
    if (!groupName) return t('selectOption');
    return lang === 'en' ? chooseLabel(missingOptions[0]) : t('chooseNamed').replace('{name}', groupName);
  };
  // "Choose a size" with the sizes out of view (below the bar): a tap scrolls this screen
  // (only this screen, not the shop behind it) to them.
  const scrollBoxRef = useRef(null);
  const groupRefs = useRef([]);
  const showMissingChoice = () => {
    const box = scrollBoxRef.current;
    const group = groupRefs.current[optionGroups.indexOf(missingOptions[0])];
    if (!box || !group) return;
    const top = group.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    box.scrollTo({ top: Math.max(0, top - 16), behavior: 'smooth' });
  };
  const addItem = () => {
    if (missingOptions.length > 0) { showMissingChoice(); return; }
    onAddToCart(product, combineChoices(selectedVariants), itemNotes.trim() || null, quantity);
    onClose();
  };
  // Straight to checkout: the screen closes as the checkout opens (onClose passed along).
  const buyItem = () => {
    if (missingOptions.length > 0) { showMissingChoice(); return; }
    buyerBar.onBuyNow(product, combineChoices(selectedVariants), itemNotes.trim() || null, onClose, quantity);
  };

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e) => {
    if (touchStartX.current === null) return;
    const diff = touchStartX.current - e.changedTouches[0].clientX;
    if (Math.abs(diff) > 40) {
      if (diff > 0 && activeImageIndex < allImages.length - 1) {
        setActiveImageIndex(activeImageIndex + 1);
      } else if (diff < 0 && activeImageIndex > 0) {
        setActiveImageIndex(activeImageIndex - 1);
      }
    }
    touchStartX.current = null;
  };

  return (
    <>
      {/* Lightbox */}
      {descriptionPhoto && (
        <div
          onClick={() => setDescriptionPhoto(null)}
          data-pull-refresh-block
          style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'rgba(0,0,0,0.95)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <ZoomableImage
            key={descriptionPhoto}
            src={descriptionPhoto}
            onTap={() => setDescriptionPhoto(null)}
            style={{ position: 'absolute', inset: 0 }}
            imgStyle={{ maxWidth: '95vw', maxHeight: '90vh', objectFit: 'contain', borderRadius: 8 }}
          />
          <button aria-label={t('closePhoto')} onClick={(e) => { e.stopPropagation(); setDescriptionPhoto(null); }} style={{ position: 'absolute', zIndex: 1, top: 16, right: 16, width: 36, height: 36, borderRadius: '50%', background: 'rgba(255,255,255,0.15)', border: 'none', color: 'white', fontSize: 20, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>×</button>
        </div>
      )}
      {lightboxOpen && (
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onClick={() => setLightboxOpen(false)}
          data-pull-refresh-block
          style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'rgba(0,0,0,0.95)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          {/* Pinch or double-tap to zoom; a tap closes, a swipe at normal size changes photo. */}
          <ZoomableImage
            key={activeImage}
            src={activeImage}
            onTap={() => setLightboxOpen(false)}
            style={{ position: 'absolute', inset: 0 }}
            imgStyle={{ maxWidth: '95vw', maxHeight: '90vh', objectFit: 'contain', borderRadius: 8 }}
          />
          <button aria-label={t('closePhoto')} onClick={(e) => { e.stopPropagation(); setLightboxOpen(false); }} style={{ position: 'absolute', zIndex: 1, top: 16, right: 16, width: 36, height: 36, borderRadius: '50%', background: 'rgba(255,255,255,0.15)', border: 'none', cursor: 'pointer', color: 'white', fontSize: sfType(20), display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>
          {allImages.length > 1 && (
            <div style={{ position: 'absolute', zIndex: 1, pointerEvents: 'none', bottom: 24, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 6 }}>
              {allImages.map((_, idx) => (
                <div key={idx} style={{ width: idx === activeImageIndex ? 20 : 7, height: 7, borderRadius: 4, background: idx === activeImageIndex ? 'white' : 'rgba(255,255,255,0.4)', transition: 'all 0.2s' }} />
              ))}
            </div>
          )}
        </div>
      )}

      <div style={{ position: 'fixed', inset: 0, zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)', overflow: 'auto' }}>
        <div onClick={onClose} style={{ position: 'absolute', inset: 0, pointerEvents: 'auto' }} />
        <div ref={scrollBoxRef} style={{ position: 'relative', width: '90%', maxWidth: 420, maxHeight: '85vh', overflowY: 'auto', borderRadius: 20, background: '#fff' }}>
          <button type="button" aria-label={t('close')} onClick={onClose} style={{ position: 'absolute', top: 12, right: 12, zIndex: 10, width: 36, height: 36, borderRadius: '50%', background: 'white', border: 'none', cursor: 'pointer', fontSize: sfType(18), boxShadow: '0 2px 8px rgba(0,0,0,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'auto' }}>✕</button>

          {/* Main image with swipe and tap-to-lightbox */}
          <div
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onClick={() => activeImage && setLightboxOpen(true)}
            style={{ cursor: activeImage ? 'zoom-in' : 'default', position: 'relative' }}
          >
            {activeImage
              ? <img key={activeImage} src={activeImage} alt="" decoding="async" className="sellio-photo" style={{ width: '100%', aspectRatio: '1/1', objectFit: 'contain', background: '#f8f9fa', borderRadius: '20px 20px 0 0', display: 'block' }} />
              : <div style={{ width: '100%', aspectRatio: '1/1', background: '#f8f9fa', borderRadius: '20px 20px 0 0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: sfType(48) }}>🛍️</div>
            }
            {creditFor(product.image_credits, activeImage) && <SampleTag t={sharedWords(t)} style={{ left: 10, bottom: allImages.length > 1 ? 26 : 10 }} />}
            {/* Swipe dots */}
            {allImages.length > 1 && (
              <div style={{ position: 'absolute', bottom: 10, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 5 }}>
                {allImages.map((_, idx) => (
                  <div key={idx} style={{ width: idx === activeImageIndex ? 16 : 6, height: 6, borderRadius: 3, background: idx === activeImageIndex ? primaryColor : 'rgba(255,255,255,0.7)', transition: 'all 0.2s' }} />
                ))}
              </div>
            )}
          </div>

          {/* A sample photo: the photographer's credit, with links to them and to the site it's from */}
          {creditFor(product.image_credits, activeImage) && <PhotoCredit t={sharedWords(t)} credit={creditFor(product.image_credits, activeImage)} style={{ padding: '6px 16px 0' }} />}
          {/* Thumbnails */}
          {allImages.length > 1 && (
            <div style={{ padding: '8px 16px', display: 'flex', gap: 8, overflowX: 'auto', borderBottom: '0.5px solid #e5e7eb' }}>
              {allImages.map((img, idx) => (
                <button key={idx} onClick={() => setActiveImageIndex(idx)} style={{ width: 60, height: 60, flexShrink: 0, borderRadius: 8, border: activeImageIndex === idx ? `2px solid ${primaryColor}` : '0.5px solid #e5e7eb', background: '#f8f9fa', padding: 0, cursor: 'pointer', overflow: 'hidden' }}>
                  <img src={img} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                </button>
              ))}
            </div>
          )}

          <div style={{ padding: '20px' }}>
            <p style={{ fontWeight: 700, fontSize: sfType(18), margin: '0 0 6px', color: '#0f172a' }}>{name}</p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              {product.compare_at_price > product.price && (
                <span style={{ fontSize: sfType(13), color: '#94a3b8', textDecoration: 'line-through' }}>{formatMoney(product.compare_at_price, currency)}</span>
              )}
              <span style={{ fontSize: sfType(20), fontWeight: 700, color: primaryColor }}>{formatMoney(product.price, currency)}</span>
            </div>
            {buyerBar && like?.likes > 0 && (
              <div data-testid="item-like-count" style={{ display: 'flex', alignItems: 'center', gap: 5, margin: '-4px 0 12px', fontSize: sfType(12), fontWeight: 600, color: '#334155' }}>
                <Heart size={14} fill={LIKE_RED} color={LIKE_RED} aria-hidden="true" />
                {like.likes === 1 ? t('likesOne') : t('likesMany').replace('{n}', like.likes)}
              </div>
            )}
            <ItemDeals product={product} selling={selling} currency={currency} primaryColor={primaryColor} />
            {richDoc ? (
              <RichDescription
                doc={richDoc}
                translate={translatePiece}
                onOpenPhoto={(url) => setDescriptionPhoto(url)}
                words={{ openPhoto: (n) => t('descPhoto').replace('{n}', String(n)), label: (text) => t('photoLabel').replace('{text}', text) }}
                style={{ fontSize: sfType(14), marginBottom: 16 }}
              />
            ) : product.description && <p style={{ fontSize: sfType(14), color: '#64748b', lineHeight: 1.6, margin: '0 0 16px', whiteSpace: 'pre-line' }}>{description}</p>}
            {foodInfo && (
              <FoodDetails
                info={foodInfo}
                word={(key) => t(`food_${key}`)}
                translate={translatePiece}
                className="mb-4"
                headingClassName="text-sm font-bold text-slate-900"
              />
            )}
            {(() => {
              // The option rules (shared with Explore listings, see itemOptions.js):
              // 'addon' groups pick any, every other group picks exactly one, and a
              // pick-one group must be answered before the item can be added.
              const normalisedVariants = optionGroups;
              if (!normalisedVariants.length) return null;

              return (
                <div style={{ marginBottom: 16 }}>
                  {normalisedVariants.map((group, gi) => {
                    const isMultiSelect = isMultiChoice(group);
                    const required = isRequiredChoice(group);
                    return (
                    <div key={gi} ref={(el) => { groupRefs.current[gi] = el; }} style={{ marginBottom: 14 }}>
                      <p style={{ fontWeight: 600, fontSize: sfType(13), margin: '0 0 8px', color: '#0f172a' }}>
                        {group.name || t(isMultiSelect ? 'addOns' : 'options')}
                        {required && <span style={{ fontWeight: 500, fontSize: sfType(12), color: '#64748b' }}> · {t('required')}</span>}
                      </p>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        {(group.options || []).map((opt, oi) => {
                          const isSelected = isPicked(selectedVariants, normalisedVariants, gi, opt);
                          const handleClick = () => {
                            setSelectedVariants(prev => pickOption(prev, normalisedVariants, gi, opt));
                          };
                          return (
                            <button key={oi} onClick={handleClick}
                              style={{ padding: '8px 10px', borderRadius: 14, border: isSelected ? `2px solid ${primaryColor}` : '1.5px solid #e2e8f0', background: isSelected ? `${primaryColor}15` : 'white', cursor: 'pointer', fontWeight: isSelected ? 700 : 500, color: isSelected ? primaryColor : '#374151', transition: 'all 0.15s', fontSize: sfType(13), textAlign: 'center', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.3, minHeight: 40, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              {opt.label}{opt.price_modifier > 0 ? ` +${formatMoney(opt.price_modifier, currency)}` : ''}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    );
                  })}
                </div>
              );
            })()}
            <div style={{ marginBottom: 16 }}>
              <label htmlFor="item-special-request" style={{ display: 'block', fontWeight: 600, fontSize: sfType(13), margin: '0 0 8px', color: '#0f172a' }}>{t('specialRequestOptional')}</label>
              {/* A buyer on a store's public page: words for any item (Alvin, 23 Nov 2026). A
                  table's order or staff taking one: the kitchen's example. */}
              <textarea
                id="item-special-request"
                data-testid="item-special-request"
                value={itemNotes}
                onChange={e => setItemNotes(e.target.value)}
                placeholder={buyerBar ? t('itemNoteHint') : t('itemNoteFoodHint')}
                rows={2}
                style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1.5px solid #e2e8f0', fontSize: sfType(13), resize: 'none', fontFamily: 'inherit' }}
              />
            </div>
            {!soldOut && (
              <div data-testid="item-quantity" style={{ marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <span id="item-quantity-label" style={{ fontWeight: 600, fontSize: sfType(13), color: '#0f172a' }}>{t('quantity')}</span>
                <div role="group" aria-labelledby="item-quantity-label" style={{ display: 'flex', alignItems: 'center', height: 40, borderRadius: 999, border: '1px solid #e2e8f0' }}>
                  <button
                    type="button"
                    aria-label={t('oneLess')}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    disabled={quantity <= 1}
                    data-testid="item-quantity-less"
                    style={{ width: 44, height: 40, border: 'none', background: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: quantity <= 1 ? 'default' : 'pointer', color: quantity <= 1 ? '#cbd5e1' : '#334155' }}
                  >
                    <Minus size={16} aria-hidden="true" />
                  </button>
                  <span aria-live="polite" data-testid="item-quantity-value" style={{ minWidth: 22, textAlign: 'center', fontSize: sfType(15), fontWeight: 600, color: '#0f172a' }}>{quantity}</span>
                  <button
                    type="button"
                    aria-label={t('oneMore')}
                    onClick={() => setQuantity((q) => Math.min(most, q + 1))}
                    disabled={quantity >= most}
                    data-testid="item-quantity-more"
                    style={{ width: 44, height: 40, border: 'none', background: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: quantity >= most ? 'default' : 'pointer', color: quantity >= most ? '#cbd5e1' : '#334155' }}
                  >
                    <Plus size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
            {left > 0 && (
              <p data-testid="item-quantity-stock" style={{ margin: '-8px 0 16px', textAlign: 'right', fontSize: sfType(12), color: '#64748b' }}>
                {storeStockText(t, left, inCart)}
              </p>
            )}
            {buyerBar?.onReport && (
              <button type="button" onClick={() => buyerBar.onReport(product)} data-testid="item-report" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44, margin: '-6px 0 -10px', padding: 0, border: 'none', background: 'none', color: '#64748b', fontSize: sfType(13), fontFamily: 'inherit', cursor: 'pointer' }}>
                <Flag size={14} aria-hidden="true" />{t('reportItem')}
              </button>
            )}
            {/* A table's order, staff taking one or the preview: one Add button (a store's public
                page: the bar below). */}
            {!buyerBar && (
            <button
              disabled={missingOptions.length > 0 || soldOut || full}
              data-testid="item-add-to-order"
              onClick={() => {
                if (missingOptions.length > 0 || soldOut || full) return;
                // Flattens both single-select picks (plain objects) and multi-select
                // picks (arrays) into one combined label/price, so everything
                // downstream (cart, order storage, Kitchen Display, receipts) still
                // just sees one string — none of that needs to change.
                const combinedVariant = combineChoices(selectedVariants);
                // FIX: notes used to only exist as one order-wide field collected at
                // checkout — there was no way to attach a note to a specific item, so
                // adding a second item later (e.g. via Edit Order) had nowhere for its
                // own note to go. Each cart item now carries its own optional note.
                onAddToCart(product, combinedVariant, itemNotes.trim() || null, quantity);
                onClose();
              }}
              style={missingOptions.length > 0 || soldOut || full
                ? { width: '100%', padding: 14, background: '#e2e8f0', color: '#475569', border: 'none', borderRadius: 12, fontSize: sfType(15), fontWeight: 700, cursor: 'default' }
                : { width: '100%', padding: 14, background: primaryColor, color: 'white', border: 'none', borderRadius: 12, fontSize: sfType(15), fontWeight: 700, cursor: 'pointer' }}>
              {soldOut ? t('soldOut')
                : full ? t('allInCart')
                  : missingOptions.length > 0
                    ? t('selectOption')
                    : <>{t('addToOrder')} · {linePrice}</>}
            </button>
            )}
          </div>
          {/* A store's public page: Like and Chat (once the item is on Explore, not your own),
              Add to cart and Buy now, kept in view at the foot of the screen. */}
          {buyerBar && (
            <div data-testid="item-buyer-bar" style={{ position: 'sticky', bottom: 0, zIndex: 5, background: '#ffffff', borderTop: '1px solid #e2e8f0', padding: '8px 10px', display: 'flex', alignItems: 'center', gap: 4 }}>
              {social && (
                <BarIconButton
                  label={like.liked ? t('unlikeItem') : t('likeItem')}
                  pressed={!!like.liked}
                  onClick={() => buyerBar.onLike(product)}
                  caption={like.liked ? t('liked') : t('like')}
                  captionColor={like.liked ? '#be123c' : '#334155'}
                  testId="item-like"
                >
                  <Heart size={23} fill={like.liked ? LIKE_RED : 'none'} color={like.liked ? LIKE_RED : '#334155'} aria-hidden="true" />
                </BarIconButton>
              )}
              {social && (
                <BarIconButton label={t('chatSeller')} onClick={() => buyerBar.onChat(product)} caption={t('chat')} testId="item-chat">
                  <MessageCircle size={23} color="#334155" aria-hidden="true" />
                </BarIconButton>
              )}
              {soldOut ? (
                <span data-testid="item-sold-out" style={{ marginLeft: 4, flex: 1, height: 48, borderRadius: 14, background: '#f1f5f9', color: '#64748b', fontSize: sfType(15), fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {t('soldOut')}
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={addItem}
                    aria-disabled={missingOptions.length > 0 || undefined}
                    aria-label={t('addToCart')}
                    data-testid="item-add-to-cart"
                    style={{ marginLeft: 4, width: 60, height: 48, flexShrink: 0, borderRadius: 14, border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: missingOptions.length > 0 ? 'default' : 'pointer', background: missingOptions.length > 0 ? '#f1f5f9' : hexToRgba(primaryColor, 0.14), color: missingOptions.length > 0 ? '#94a3b8' : primaryColor }}
                  >
                    <CartPlusIcon />
                  </button>
                  <button
                    type="button"
                    onClick={buyItem}
                    aria-disabled={missingOptions.length > 0 || undefined}
                    data-testid="item-buy-now"
                    style={{ marginLeft: 4, flex: 1, minWidth: 0, height: 48, borderRadius: 14, border: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', lineHeight: 1.25, cursor: missingOptions.length > 0 ? 'default' : 'pointer', background: missingOptions.length > 0 ? '#e2e8f0' : primaryColor, color: missingOptions.length > 0 ? '#475569' : '#ffffff' }}
                  >
                    {missingOptions.length > 0 ? (
                      <span style={{ fontSize: sfType(15), fontWeight: 700 }}>{chooseText()}</span>
                    ) : (
                      <>
                        <span style={{ fontSize: sfType(15), fontWeight: 700 }}>{t('buyNow')}</span>
                        <span data-testid="item-buy-now-price" style={{ fontSize: sfType(11), fontWeight: 500 }}>{linePrice}</span>
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}