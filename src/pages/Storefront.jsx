import { Fragment, Suspense, lazy, useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Ban, Clock, Eye, Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { getSupabase } from '@/lib/supabaseClient';
import { forgetCheckout, submitCheckout } from '@/lib/mobileCheckout';
import { isOffline, useOnline } from '@/lib/network';
import { CheckoutProblem, CheckoutProblemActions, OrderForStaff, checkoutProblemFor, outOfStockReason } from '@/components/storefront/CheckoutProblem';
import { offerPushAlerts } from '@/lib/pushOffer';
import StorefrontView, { storeStockText } from '@/components/storefront/StorefrontView';
import MenuAssistantWidget from '@/components/storefront/MenuAssistantWidget';
import { LanguageProvider, useLanguage, prewarmTranslations } from '@/lib/LanguageContext';
import { shopCountry } from '@/lib/countries';

// The languages a shop's menu is translated into ahead of time: Chinese and Malay, and for an
// Indonesian shop (menu written in Indonesian) English too. Others are fetched when chosen.
const warmLanguages = (shop) => (shopCountry(shop).code === 'ID' ? ['en', 'zh', 'ms'] : ['zh', 'ms']);
import { isFnBIndustry } from '@/lib/industry';
import { fetchStorefrontCatalog } from '@/lib/storefrontCatalog';
import { handOverBackStep, useBackToClose } from '@/lib/useBackToClose';
import { likeErrorMessage, needsSignIn, setListingLike, toggleKnownLike, useLikesFor } from '@/lib/likes';
import { toast } from 'sonner';
import { ShopCheckout, ShopHandoverCard, ShopOrderDetails, ShopOrderHistory } from '@/components/shop/ShopStorefront';
import { itemWayReason, shopMethod, shopT } from '@/lib/shopSelling';
import OrderTracker from '@/components/storefront/OrderTracker';
import OrderPlacedCheck from '@/components/storefront/OrderPlacedCheck';
import { isNativeApp } from '@/lib/nativeApp';
import { rememberReturnPath } from '@/lib/authNavigation';
import { fetchRatingSummaries, forgetRatingSummary, isSignedIn, myOrderRatings } from '@/lib/ratings';
import { useChatUser } from '@/lib/chat';
import { rememberThisPhone } from '@/lib/deviceKey';
import { OrderRateRow, RateOrderSheet, RatePrompt, RatingSheet } from '@/components/ratings/RatingParts';
import LoadingShapes, { StoreShapes } from '@/components/ui-custom/LoadingShapes';
// Open/closed from the posted hours, including hours that close at or past midnight.
import { computeStoreOpenState } from '@/lib/storeHours';
import { formatMoney } from '@/lib/money';
import { MAX_LINE_QUANTITY, cartLineKey, heldInCart, lineRoom, stockLeft } from '@/lib/shopCart';
import { hasEdgeHead } from '@/lib/pageMeta';
import { useWordsIn } from '@/lib/appText';
import { goBack } from '@/lib/goBack';
import { useBlockedSellers } from '@/lib/sellerBlocks';

// Reporting an item and blocking the seller (components/explore): few people ever open them.
const SellerSheet = lazy(() => import('@/components/explore/SellerSheet'));
const BlockedSeller = lazy(() => import('@/components/explore/BlockedSeller'));

// Orders whose "How was your order?" card was dismissed (shown once per order).
const RATE_PROMPT_KEY = 'sellio_rate_prompt_dismissed';
const promptDismissed = (orderId) => {
  try { return (JSON.parse(localStorage.getItem(RATE_PROMPT_KEY) || '[]') || []).includes(orderId); } catch { return false; }
};
const dismissPrompt = (orderId) => {
  try {
    const list = (JSON.parse(localStorage.getItem(RATE_PROMPT_KEY) || '[]') || []).filter((id) => id !== orderId);
    localStorage.setItem(RATE_PROMPT_KEY, JSON.stringify([orderId, ...list].slice(0, 50)));
  } catch { /* storage unavailable */ }
};


const STATUS_COLORS = {
  pending: { bg: '#fef3c7', color: '#92400e' },
  confirmed: { bg: '#dbeafe', color: '#1e40af' },
  preparing: { bg: '#ede9fe', color: '#5b21b6' },
  ready: { bg: '#d1fae5', color: '#065f46' },
  served: { bg: '#d1fae5', color: '#065f46' },
  completed: { bg: '#f1f5f9', color: '#475569' },
  cancelled: { bg: '#fee2e2', color: '#991b1b' },
};
// The words for a status in Your orders (it used to show the database's own: "pending").
const STATUS_WORD = { pending: 'pillWaiting', confirmed: 'stepAccepted', preparing: 'stepPreparing', ready: 'stepReady', served: 'pillServed', completed: 'pillDone', cancelled: 'pillCancelled' };

function StorefrontInner() {
  const { tenantSlug, tableId } = useParams();
  const navigate = useNavigate();
  const { t, lang, preferLanguage, setContentLang } = useLanguage();
  const isDineIn = !!tableId;
  const isPreview = new URLSearchParams(window.location.search).get('preview') === 'true';
  // Set by the staff-facing "Take Orders" flow on the Dashboard, so a staff member
  // taking a dine-in order still gets a way back to the admin app — a real customer
  // arriving via a table's QR code never would (there's nothing to "go back" to), so
  // this only shows the back button for dine-in in this specific staff-initiated case.
  const isStaffMode = new URLSearchParams(window.location.search).get('staff') === 'true';

  // Screen-size-based (not staff-mode-based) - a customer browsing on their own
  // tablet benefits from the persistent cart sidebar too, not just staff taking
  // orders. Same breakpoint used inside StorefrontView for the product-listing
  // adaptations, so the two always agree on what counts as "desktop".
  const [isDesktop, setIsDesktop] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 768);
  useEffect(() => {
    const check = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const [tenant, setTenant] = useState(null);
  const [theme, setTheme] = useState(null);
  const [storefrontConfig, setStorefrontConfig] = useState(null);
  const [table, setTable] = useState(null);
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  // Set when the store can't take orders (subscription ended or suspended):
  // the page shows a "Store unavailable" screen instead of the menu.
  const [unavailableStore, setUnavailableStore] = useState(null);
  // Free shops (step 15): how the shop sells (null for business stores), and the
  // order just placed (for its collection/delivery details).
  const [shopSelling, setShopSelling] = useState(null);
  const [lastOrder, setLastOrder] = useState(null);

  // This phone's cart for the shop: "sf_cart_<shop>", the buyer's own, which Explore's Cart
  // also shows (and checks out here). A table's order, staff taking an order and the owner's
  // preview each keep a cart of their own, so none of them mixes with it.
  const cartScope = isPreview ? 'preview' : isStaffMode ? 'staff' : tableId ? 'table' : null;
  const CART_KEY = cartScope ? `sf_${cartScope}_cart_${tenantSlug}${tableId ? `_${tableId}` : ''}` : `sf_cart_${tenantSlug}`;
  const [cart, setCart] = useState(() => {
    try { const s = localStorage.getItem(CART_KEY); return s ? JSON.parse(s) : []; } catch { return []; }
  });
  const [showCart, setShowCart] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [showOrderHistory, setShowOrderHistory] = useState(false);
  const [orderHistory, setOrderHistory] = useState([]);
  const [orderSuccess, setOrderSuccess] = useState(false);
  const [showLimitReachedModal, setShowLimitReachedModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // An order that didn't go through stays on the checkout (components/storefront/CheckoutProblem.jsx),
  // with the order shown large for staff when asked.
  const [checkoutProblem, setCheckoutProblem] = useState(null);
  // The items' latest stock again (after checkout is refused over it); set by the catalog's effect.
  const catalogRefresh = useRef(null);
  const [showOrderToStaff, setShowOrderToStaff] = useState(false);
  const online = useOnline();
  const [lastCart, setLastCart] = useState([]);
  const [lastCartTotal, setLastCartTotal] = useState(0);
  const [placedOrderNumber, setPlacedOrderNumber] = useState('');
  const [copied, setCopied] = useState(false);
  const [showProductModal, setShowProductModal] = useState(false);
  // Set when the menu assistant asks to show an item's product screen.
  const [assistantProductRequest, setAssistantProductRequest] = useState(null);
  // Ratings: the shop's average (under its name), this buyer's own ratings of their
  // orders here, the rate window, and the once-per-order prompt on the next visit.
  const [ratingSummary, setRatingSummary] = useState(null);
  const [showRatingSheet, setShowRatingSheet] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [myRatings, setMyRatings] = useState({});
  const [rateTarget, setRateTarget] = useState(null); // { order, stars }
  const [promptOrder, setPromptOrder] = useState(null);
  // Your own shop (you're its owner or staff): you look around as buyers do, but can't buy.
  // A buy would be a real order in your own Orders (and you can't rate your own shop).
  // Taking an order for a customer is unchanged: Take Orders, a table's QR, the staff link.
  const [ownShop, setOwnShop] = useState(false);
  const { user: viewer } = useChatUser(); // the signed-in person, following sign-in and out
  const blockOwnShop = () => toast.info(t('ownShopNoBuy'), { id: 'own-shop' });
  // Phone/browser Back closes these screens instead of leaving the menu
  // (customers arrive straight from their camera's QR scanner).
  // A checkout (or cart) that opened from Explore's Buy now / Checkout is where that tap
  // landed, so it adds no Back step of its own: Back returns to the listing or the cart,
  // like an item that opened from a link (it opens without a tap here, and Android's app
  // can skip a Back step added without one). Its ✕ still closes it onto the menu.
  const [checkoutFromLink, setCheckoutFromLink] = useState(false);
  useEffect(() => { if (!showCart && !showCheckout) setCheckoutFromLink(false); }, [showCart, showCheckout]);
  useBackToClose(showCart && !checkoutFromLink, () => setShowCart(false));
  // Like its ✕: not while the order is being placed. One from Explore takes a Back step for
  // that time too (from the Place order tap), so Back can't leave the page mid-order.
  useBackToClose(showCheckout && (!checkoutFromLink || isSubmitting), () => { if (isSubmitting) return false; setShowCheckout(false); });
  useBackToClose(showOrderHistory, () => setShowOrderHistory(false));
  useBackToClose(orderSuccess, () => { setOrderSuccess(false); setLastCart([]); setLastCartTotal(0); });
  useBackToClose(showLimitReachedModal, () => setShowLimitReachedModal(false));
  useBackToClose(showOrderToStaff, () => setShowOrderToStaff(false));
  // A closed checkout starts afresh next time (an unconfirmed order keeps its key in
  // lib/mobileCheckout.js, so sending the same order again still can't order twice).
  useEffect(() => {
    if (!showCheckout) { setCheckoutProblem(null); setShowOrderToStaff(false); }
  }, [showCheckout]);

  // In the Android app, buying from a store page needs a Sellio sign-in; so does buying from a
  // home seller anywhere (Alvin, 23 Nov 2026): the order's handover QR is shown only to the
  // buyer's account, from the server (lib/handover.js). Table QR orders, staff taking orders and
  // previews stay as they are; the cart is kept and signing in comes back here. onOpen (Buy now
  // on an item) closes the item's screen in the same moment the checkout opens, so its Back step
  // becomes the checkout's.
  const beginCheckout = async (fromLink, onOpen) => {
    if (ownShop) { blockOwnShop(); return; }
    if (!isDineIn && !isStaffMode && !isPreview && (isNativeApp() || shopSelling)) {
      try {
        const supabase = await getSupabase();
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) {
          onOpen?.();
          setShowCart(false);
          rememberReturnPath(`${window.location.pathname}?checkout=1`);
          toast.info('Please sign in to place your order.');
          window.location.assign('/Auth');
          return;
        }
      } catch { /* session unknown: let them check out */ }
    }
    onOpen?.();
    setCheckoutFromLink(fromLink);
    setShowCart(false);
    setShowCheckout(true);
  };
  const startCheckout = () => beginCheckout(false);

  // Back from signing in: reopen the cart.
  useEffect(() => {
    if (!tenant) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('checkout') !== '1') return;
    params.delete('checkout');
    const query = params.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    if (cart.length) setShowCart(true);
  }, [tenant]); // eslint-disable-line react-hooks/exhaustive-deps

  // From an Explore listing (Buy): open that item's screen once the menu has loaded.
  useEffect(() => {
    if (!products.length) return;
    const params = new URLSearchParams(window.location.search);
    const itemId = params.get('item');
    if (!itemId) return;
    params.delete('item');
    const query = params.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    const product = products.find((p) => String(p.id) === itemId);
    if (product) { setAssistantProductRequest({ product, fromLink: true }); setShowProductModal(true); }
  }, [products]);
  const [businessHours, setBusinessHours] = useState([]);
  const [isStoreOpen, setIsStoreOpen] = useState(true);
  const [todayHours, setTodayHours] = useState(null);
  const SESSION_ORDERS_KEY = `sf_session_orders_${tenantSlug}_${tableId || 'notab'}`;
  const [customerId, setCustomerId] = useState(null);
  const DEVICE_ID_KEY = 'sellio_device_id';
  const getOrCreateDeviceId = () => {
    try {
      let id = localStorage.getItem(DEVICE_ID_KEY);
      if (!id) {
        id = 'dev_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem(DEVICE_ID_KEY, id);
      }
      return id;
    } catch { return null; }
  };
  const [sessionOrderIds, setSessionOrderIds] = useState(() => {
    try { const s = localStorage.getItem(`sf_session_orders_${tenantSlug}_${tableId || 'notab'}`); return s ? JSON.parse(s) : []; } catch { return []; }
  });
  const [checkoutForm, setCheckoutForm] = useState({
    name: '', phone: '', notes: '', orderType: isDineIn ? 'dine_in' : 'takeaway', tableNumber: '', address: ''
  });

  useEffect(() => {
    async function loadData() {
      const supabase = await getSupabase();
      const { data: tenantData } = await supabase
        .rpc('get_storefront_tenant', { p_slug: tenantSlug })
        .maybeSingle();
      if (!tenantData) { setNotFound(true); setLoading(false); return; }
      // An old link of a shop that was renamed since (its link follows its name): on to its link
      // now, with the rest of the address kept.
      if (tenantData.slug && tenantData.slug !== tenantSlug) {
        const next = tableId
          ? `/order/${encodeURIComponent(tenantData.slug)}/${encodeURIComponent(tableId)}`
          : `/store/${encodeURIComponent(tenantData.slug)}`;
        navigate(next + window.location.search + window.location.hash, { replace: true });
        return;
      }
      // Only an explicit false closes the page; a response without the
      // field (older database) keeps the menu open.
      if (tenantData.is_available === false) { setUnavailableStore(tenantData); setLoading(false); return; }
      setTenant(tenantData);
      // An Indonesian shop (12 Nov 2026): its page opens in Bahasa Indonesia for a visitor who
      // hasn't chosen a language, and its menu is taken as written in Indonesian.
      if (shopCountry(tenantData).code === 'ID') { preferLanguage('id'); setContentLang('id'); }
      const tenantId = tenantData.id;
      const [themeRes, storefrontRes, catalog, shopRes] = await Promise.all([
        supabase.from('theme_configs').select('*').eq('tenant_id', tenantId).maybeSingle(),
        supabase.from('storefront_configs').select('*').eq('tenant_id', tenantId).maybeSingle(),
        fetchStorefrontCatalog(supabase, tenantId),
        supabase.rpc('get_shop_selling', { p_tenant_id: tenantId }),
      ]);
      setShopSelling(shopRes?.error ? null : (shopRes?.data || null));
      setTheme(themeRes.data);
      setStorefrontConfig(storefrontRes.data);
      setCategories(catalog.categories);
      setProducts(catalog.products);

      // Background pre-warm: translate all product/category content into
      // zh and ms now, regardless of current language, so the toggle feels
      // instant later instead of waiting on a translation round trip.
      const contentToPrewarm = [];
      catalog.products.forEach(p => { if (p.name) contentToPrewarm.push(p.name); if (p.description) contentToPrewarm.push(p.description); });
      catalog.categories.forEach(c => { if (c.name) contentToPrewarm.push(c.name); });
      if (storefrontRes.data?.featured_section_title) contentToPrewarm.push(storefrontRes.data.featured_section_title);
      prewarmTranslations(contentToPrewarm, warmLanguages(tenantData));
      if (tableId) {
        // Validates the table, marks it occupied and opens a session if none is
        // active — all server-side (the browser no longer writes these tables).
        const { data: tableData } = await supabase
          .rpc('open_table_session', { p_tenant_id: tenantId, p_table_id: tableId })
          .maybeSingle();
        setTable(tableData);
      }
      // Fetch business hours for all visitors — skip enforcement only for merchant preview
      // Staff-assisted orders (Take Order from the Dashboard, identified by
      // ?staff=true) bypass hours enforcement the same way merchant preview
      // does — a staff member physically taking a walk-in/phone order is
      // choosing to serve it regardless of the posted hours, so isStoreOpen
      // simply never gets set to false here, which correctly cascades to
      // every downstream check (banner, disabled cart, checkout) without
      // needing to touch each of them individually.
      if (!isPreview && !isStaffMode && tenantData?.id) {
        const { data: hoursData } = await supabase
          .from('business_hours')
          .select('day_of_week, open_time, close_time, is_closed')
          .eq('tenant_id', tenantData.id);
        if (hoursData?.length) {
          setBusinessHours(hoursData);
          const { todayHours: computedToday, isOpen } = computeStoreOpenState(hoursData);
          setTodayHours(computedToday);
          setIsStoreOpen(isOpen);
        }
      }
      setLoading(false);
    }
    loadData();
  }, [tenantSlug, tableId]);

  // Is it your shop? A shop's active members can be read only by its own owner and staff
  // (row-level security), so any row back means it's yours: the database's own rule
  // (app.is_member) for ratings and for a home seller's checkout.
  useEffect(() => {
    setOwnShop(false);
    if (!tenant?.id || !viewer?.id || isStaffMode || isDineIn) return undefined;
    let cancelled = false;
    getSupabase()
      .then((supabase) => supabase.from('tenant_users').select('id').eq('tenant_id', tenant.id).eq('status', 'active').limit(1))
      .then(({ data, error }) => { if (!cancelled) setOwnShop(!error && Array.isArray(data) && data.length > 0); })
      .catch(() => { /* not known: buying stays as it is (the database still checks) */ });
    return () => { cancelled = true; };
  }, [tenant?.id, viewer?.id, isStaffMode, isDineIn]);

  // A checkout that opened before that was known (from Explore's Cart, say) closes again.
  useEffect(() => {
    if (ownShop && showCheckout && !isSubmitting) { setShowCheckout(false); blockOwnShop(); }
  }, [ownShop]); // eslint-disable-line react-hooks/exhaustive-deps

  // This phone, for rating checks (lib/deviceKey): noted for whoever is signed in, so a
  // shop can't be rated from the phones its owner and staff use.
  useEffect(() => {
    if (viewer?.email) rememberThisPhone(viewer.email);
  }, [viewer?.email]);

  // From Explore (Buy now on a listing, or Checkout in the cart): the item is already in
  // this shop's cart, so go straight to checkout once the shop has loaded (with the app's
  // sign-in step, as from the cart). While the shop is closed, its cart shows that instead.
  useEffect(() => {
    if (loading || !tenant) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('buy') !== '1') return;
    params.delete('buy');
    const query = params.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    if (!cart.length) return;
    if (isStoreOpen) { beginCheckout(true); return; }
    setCheckoutFromLink(true);
    setShowCart(true);
  }, [loading, tenant]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep every open public storefront aligned with Products and with the
  // Design Store preview. The shared loader guarantees identical fields,
  // filters and ordering; Realtime plus focus/visibility refresh covers both
  // live edits and browsers returning from a suspended tab.
  useEffect(() => {
    if (!tenant?.id) return;

    let cancelled = false;
    let channel = null;
    let refreshInFlight = false;

    const refreshCatalog = async () => {
      if (cancelled || refreshInFlight) return;
      refreshInFlight = true;
      try {
        const supabase = await getSupabase();
        const catalog = await fetchStorefrontCatalog(supabase, tenant.id);
        if (!cancelled) {
          setProducts(catalog.products);
          setCategories(catalog.categories);
          const contentToPrewarm = [];
          catalog.products.forEach(p => {
            if (p.name) contentToPrewarm.push(p.name);
            if (p.description) contentToPrewarm.push(p.description);
          });
          catalog.categories.forEach(c => {
            if (c.name) contentToPrewarm.push(c.name);
          });
          prewarmTranslations(contentToPrewarm, warmLanguages(tenant));
        }
      } catch {
        // Preserve the current catalogue and retry on the next event/focus.
      } finally {
        refreshInFlight = false;
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refreshCatalog();
    };

    window.addEventListener('focus', refreshCatalog);
    document.addEventListener('visibilitychange', handleVisibility);
    catalogRefresh.current = refreshCatalog;

    getSupabase().then(supabase => {
      if (cancelled) return;
      channel = supabase
        .channel(`public_storefront_catalog_${tenant.id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'products', filter: `tenant_id=eq.${tenant.id}` }, refreshCatalog)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'categories', filter: `tenant_id=eq.${tenant.id}` }, refreshCatalog)
        .subscribe();
    });

    return () => {
      cancelled = true;
      if (catalogRefresh.current === refreshCatalog) catalogRefresh.current = null;
      window.removeEventListener('focus', refreshCatalog);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (channel) channel.unsubscribe();
    };
  }, [tenant?.id]);

  // Keeps open/closed accurate without needing a page refresh. Two separate
  // triggers, since they cover different gaps: a periodic re-check catches
  // the clock simply crossing today's open/close time (no DB change involved
  // at all — the plain useEffect above only ever ran once, on load), and a
  // Realtime subscription catches the merchant editing hours while a
  // customer already has the storefront open.
  const businessHoursRef = useRef(businessHours);
  useEffect(() => { businessHoursRef.current = businessHours; }, [businessHours]);

  useEffect(() => {
    if (isPreview || isStaffMode || !tenant?.id) return;

    const clockInterval = setInterval(() => {
      if (!businessHoursRef.current?.length) return;
      const { todayHours: computedToday, isOpen } = computeStoreOpenState(businessHoursRef.current);
      setTodayHours(computedToday);
      setIsStoreOpen(isOpen);
    }, 30000);

    let channel = null;
    let cancelled = false;
    (async () => {
      const supabase = await getSupabase();
      if (cancelled) return;
      channel = supabase
        .channel(`business_hours_${tenant.id}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'business_hours', filter: `tenant_id=eq.${tenant.id}` },
          async () => {
            const { data: hoursData } = await supabase
              .from('business_hours')
              .select('day_of_week, open_time, close_time, is_closed')
              .eq('tenant_id', tenant.id);
            if (hoursData?.length) {
              setBusinessHours(hoursData);
              const { todayHours: computedToday, isOpen } = computeStoreOpenState(hoursData);
              setTodayHours(computedToday);
              setIsStoreOpen(isOpen);
            }
          }
        )
        .subscribe();
    })();

    return () => {
      cancelled = true;
      clearInterval(clockInterval);
      if (channel) channel.unsubscribe();
    };
  }, [tenant?.id, isPreview]);

  useEffect(() => {
    if (!tenant) return undefined;

    const primaryColor = storefrontConfig?.banner_bg_color || theme?.primary_color || '#6366f1';
    document.documentElement.style.setProperty('--sf-primary', primaryColor);
    // The website wrote this page's head already (title, description, canonical, robots and
    // structured data: public/_worker.js), fuller than this one; it stays while the visitor is here.
    if (hasEdgeHead()) return undefined;

    const canonicalUrl = `https://sellio.sg/store/${encodeURIComponent(tenantSlug)}`;
    const title = `${tenant.name} | Sellio Storefront`;
    const description = `${tenant.name} on Sellio. Browse this merchant's storefront and available products or services.`;
    const imageUrl = tenant.logo_url || null;
    const shouldIndex = !isPreview && !isStaffMode;

    const previousTitle = document.title;
    document.title = title;

    const metaChanges = [];
    const setMeta = (selector, attribute, value) => {
      let node = document.querySelector(selector);
      const created = !node;
      if (!node) {
        node = document.createElement('meta');
        const name = selector.match(/meta\[name="([^"]+)"\]/)?.[1];
        const property = selector.match(/meta\[property="([^"]+)"\]/)?.[1];
        if (name) node.setAttribute('name', name);
        if (property) node.setAttribute('property', property);
        document.head.appendChild(node);
      }
      metaChanges.push({ node, attribute, previous: node.getAttribute(attribute), created });
      node.setAttribute(attribute, value);
    };

    setMeta('meta[name="description"]', 'content', description);
    setMeta('meta[name="robots"]', 'content', shouldIndex
      ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
      : 'noindex, nofollow');
    setMeta('meta[property="og:type"]', 'content', 'website');
    setMeta('meta[property="og:title"]', 'content', title);
    setMeta('meta[property="og:description"]', 'content', description);
    setMeta('meta[property="og:url"]', 'content', canonicalUrl);
    setMeta('meta[name="twitter:title"]', 'content', title);
    setMeta('meta[name="twitter:description"]', 'content', description);
    if (imageUrl) {
      setMeta('meta[property="og:image"]', 'content', imageUrl);
      setMeta('meta[name="twitter:image"]', 'content', imageUrl);
    }

    let canonical = document.querySelector('link[rel="canonical"]');
    const createdCanonical = !canonical;
    const previousCanonical = canonical?.getAttribute('href');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', canonicalUrl);

    const schema = document.createElement('script');
    schema.type = 'application/ld+json';
    schema.dataset.sellioStorefrontSchema = tenantSlug;
    schema.text = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: title,
      description,
      url: canonicalUrl,
      isPartOf: {
        '@type': 'WebSite',
        name: 'Sellio',
        url: 'https://sellio.sg/',
      },
      about: {
        '@type': 'Organization',
        name: tenant.name,
        url: canonicalUrl,
        ...(tenant.logo_url ? { logo: tenant.logo_url } : {}),
        ...(tenant.address ? { address: tenant.address } : {}),
      },
      inLanguage: 'en',
    });
    document.head.appendChild(schema);

    return () => {
      document.title = previousTitle;
      metaChanges.forEach(({ node, attribute, previous, created }) => {
        if (created) node.remove();
        else if (previous !== null) node.setAttribute(attribute, previous);
        else node.removeAttribute(attribute);
      });
      if (createdCanonical) canonical.remove();
      else if (previousCanonical) canonical.setAttribute('href', previousCanonical);
      schema.remove();
    };
  }, [isPreview, isStaffMode, storefrontConfig, tenant, tenantSlug, theme]);

  useEffect(() => {
    if (!notFound && !unavailableStore) return undefined;
    const robots = document.querySelector('meta[name="robots"]');
    const previous = robots?.getAttribute('content');
    if (robots) robots.setAttribute('content', 'noindex, nofollow');
    return () => {
      if (robots && previous) robots.setAttribute('content', previous);
    };
  }, [notFound, unavailableStore]);

  useEffect(() => {
    try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch {}
  }, [cart, CART_KEY]);

  const cartCount = cart.reduce((sum, i) => sum + i.quantity, 0);
  const cartTotal = cart.reduce((sum, i) => sum + (i.price * i.quantity), 0);
  const primaryColor = storefrontConfig?.banner_bg_color || theme?.primary_color || '#6366f1';
  const currency = tenant?.currency || 'SGD';
  // Money as the shop's currency writes it (lib/money.js): S$10.80, RM10.80, Rp38.000.
  const money = (n) => formatMoney(Number(n) || 0, currency);
  const isFnB = isFnBIndustry(tenant?.industry);

  // Each item as the shop lists it now, for its stock: a cart never holds more of an item
  // than the seller has when they count it (Alvin, 23 Nov 2026; shopCart.js stockLimit),
  // whichever way it's added (the item's screen, a card's +, the cart's +, the assistant).
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const stockItem = (productId, fallback = null) => productById.get(productId) || fallback;
  // A home seller's checkout: the cart's items as the shop lists them now, for each one's own ways
  // and delivery charge (lib/shopSelling.js, orderWays and orderDelivery).
  const checkoutLines = useMemo(() => cart.map((line) => ({
    item: productById.get(line.product_id) || null, name: String(line.name || '').trim(), quantity: line.quantity, amount: line.price * line.quantity,
  })), [cart, productById]);
  // The cart line's most, for the cart's + (the item's other lines count too).
  const lineMost = (line) => lineRoom(cart, stockItem(line.product_id), line.key);

  // quantity: how many the item's screen chose (1 from a card's +); a line holds at most
  // MAX_LINE_QUANTITY (the database's limit for one line), and an item no more than its stock.
  const addToCart = (product, variant = null, notes = null, quantity = 1) => {
    if (checkoutGuard.current) return;
    const qty = Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.floor(Number(quantity) || 1)));
    // Notes now factor into the merge key too — otherwise adding the same
    // product+variant twice with two different special requests would silently
    // merge into one line and lose one of the notes (or overwrite it), the same
    // way two different variants already correctly stay as separate lines.
    const key = cartLineKey(product.id, variant, notes);
    const item = stockItem(product.id, product);
    const have = cart.find((i) => i.key === key)?.quantity || 0;
    const room = lineRoom(cart, item, key);
    const left = stockLeft(item);
    if (room <= have) {
      // Nothing more fits: say why instead of adding nothing silently (an item whose stock
      // isn't counted stops at MAX_LINE_QUANTITY).
      toast.info(left === null ? t('mostOfItem').replace('{count}', String(MAX_LINE_QUANTITY))
        : t(left === 0 ? 'soldOut' : 'stockAllInCart'));
      return;
    }
    // Fewer than chosen fit: "Only 3 items left · 1 in your cart".
    if (have + qty > room) {
      toast.info(left === null ? t('mostOfItem').replace('{count}', String(MAX_LINE_QUANTITY))
        : storeStockText(t, left, heldInCart(cart, product.id), true));
    }
    setCart(prev => {
      const existing = prev.find(i => i.key === key);
      const before = existing ? existing.quantity : 0;
      const next = Math.min(lineRoom(prev, item, key), before + qty);
      if (next <= before) return prev;
      if (existing) return prev.map(i => i.key === key ? { ...i, quantity: next } : i);
      return [...prev, { key, product_id: product.id, name: product.name, price: product.price + (variant?.price_modifier || 0), image_url: product.image_url, quantity: next, variant: variant?.label || null, notes: notes || null }];
    });
  };

  // The cart's − and + (and the assistant's): fewer always works; more stops at the stock.
  const updateQuantity = (key, qty) => {
    if (checkoutGuard.current) return;
    if (qty <= 0) { setCart(prev => prev.filter(i => i.key !== key)); return; }
    setCart(prev => prev.map(i => {
      if (i.key !== key) return i;
      if (qty <= i.quantity) return { ...i, quantity: qty };
      return { ...i, quantity: Math.max(i.quantity, Math.min(qty, lineRoom(prev, stockItem(i.product_id), key))) };
    }));
  };

  // ── An item's Like, Chat and Buy now (its Add to cart is addToCart) ──
  // On a store's public page, a home seller's or a business's alike (Alvin, 23 Nov 2026): not
  // a table's order, staff taking an order or the owner's preview (one Add to order button).
  const publicBuyer = !isPreview && !isStaffMode && !isDineIn;
  // Report an item, or block this seller (Alvin, 30 Dec 2026): a small link on an item and one at the foot of the page. Once
  // they've blocked the seller, the page says so instead; at one of its tables, the menu always shows. In the page's language.
  const canBlock = publicBuyer && !ownShop;
  const { isBlocked } = useBlockedSellers();
  const hiddenSeller = canBlock && !!viewer?.id && isBlocked(tenant?.id);
  const [sellerSheet, setSellerSheet] = useState(null); // { start: 'report' | 'block', item }
  const sheetOpened = useRef(null); // (kept while the sheet closes)
  if (sellerSheet) sheetOpened.current = sellerSheet;
  const words = useWordsIn(lang, !!sellerSheet || hiddenSeller);
  const shopBrief = tenant ? { id: tenant.id, name: tenant.name, slug: tenant.slug, logo_url: tenant.logo_url, type: tenant.seller_type } : null;
  // The likes of the shop's items, as on Explore (none for an item that isn't on Explore).
  useLikesFor(publicBuyer ? products.map((p) => p.id) : [], null);

  // Into this shop's cart with at least `quantity` (the same line Add to cart writes: Buy now
  // on an item already in the cart doesn't add it twice), then straight to checkout.
  const buyNow = (product, variant = null, notes = null, closeItem, quantity = 1) => {
    if (ownShop) { blockOwnShop(); return; }
    if (checkoutGuard.current || !isStoreOpen) return; // closed: as Add to cart (nothing added)
    const qty = Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.floor(Number(quantity) || 1)));
    const key = cartLineKey(product.id, variant, notes);
    const line = cart.find((i) => i.key === key);
    if (!line) addToCart(product, variant, notes, qty);
    else if (line.quantity < qty) updateQuantity(key, qty);
    beginCheckout(false, closeItem);
  };

  // Signed out: log in, then back on this shop with the item liked (below).
  const signInToLike = (product) => {
    rememberReturnPath(`${window.location.pathname}?like=${encodeURIComponent(product.id)}`);
    toast.info(t('logInToLike'));
    navigate('/Auth', { replace: handOverBackStep() });
  };
  const likeItem = async (product) => {
    if (!(await isSignedIn())) { signInToLike(product); return; }
    toggleKnownLike(product.id).catch((e) => {
      if (needsSignIn(e)) signInToLike(product);
      else toast.error(likeErrorMessage(e));
    });
  };
  // A chat with the seller about the item. The chat page asks a signed-out buyer to log in,
  // and opens the chat already started about it.
  const chatAbout = (product) => {
    navigate(`/explore/chats/new?listing=${encodeURIComponent(product.id)}`, { replace: handOverBackStep() });
  };

  // Back from logging in to like an item: like it (the database checks it can be liked).
  useEffect(() => {
    if (loading || !tenant) return;
    const params = new URLSearchParams(window.location.search);
    const likeId = params.get('like');
    if (!likeId) return;
    params.delete('like');
    const query = params.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    if (!publicBuyer || !products.some((p) => String(p.id) === likeId)) return;
    setListingLike(likeId, true)
      .then(() => toast.success(t('likedFound')))
      .catch((e) => { if (!needsSignIn(e)) toast.error(likeErrorMessage(e)); });
  }, [loading, tenant]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!tenant?.id) return;
    const deviceId = getOrCreateDeviceId();
    if (!deviceId) return;
    getSupabase().then(async supabase => {
      try {
        const { data: id } = await supabase.rpc('get_or_create_customer', {
          p_tenant_id: tenant.id,
          p_device_id: deviceId,
        });
        if (id) setCustomerId(id);
      } catch (e) {
        console.warn('Customer tracking error:', e.message);
      }
    });
  }, [tenant?.id]);

  // The orders placed from this phone (their ids are kept here), with the note written for
  // each whole order (the _v2 lookups, 16 Nov 2026; the old ones, without notes, if they fail).
  const fetchSavedOrders = async () => {
    if (!tenant) return [];
    const currentSessionOrders = (() => { try { const s = localStorage.getItem(SESSION_ORDERS_KEY); return s ? JSON.parse(s) : []; } catch { return []; } })();
    if (!currentSessionOrders.length) return [];
    const supabase = await getSupabase();
    const lookup = shopSelling ? 'get_shop_orders' : 'get_storefront_orders';
    const params = { p_tenant_id: tenant.id, p_order_ids: currentSessionOrders };
    let { data, error } = await supabase.rpc(`${lookup}_v2`, params);
    if (error) ({ data } = await supabase.rpc(lookup, params));
    return data || [];
  };

  const loadOrderHistory = async () => {
    if (!tenant) return;
    const orders = await fetchSavedOrders();
    setOrderHistory(orders);
    const done = orders.filter((o) => o.status === 'completed').map((o) => o.id);
    if (signedIn && done.length) setMyRatings(await myOrderRatings(done));
  };

  // Ratings, once the shop has loaded: its average; for a signed-in buyer, their ratings
  // and the once-per-order prompt; and the rate window again after signing in to rate.
  useEffect(() => {
    if (loading || !tenant?.id || isPreview || isStaffMode) return undefined;
    let cancelled = false;
    (async () => {
      const found = await fetchRatingSummaries([tenant.id]);
      if (cancelled) return;
      setRatingSummary(found[tenant.id] || null);
      const params = new URLSearchParams(window.location.search);
      const rateId = params.get('rate');
      const rateStars = Math.min(5, Math.max(0, Number(params.get('stars')) || 0));
      if (rateId) {
        params.delete('rate');
        params.delete('stars');
        const query = params.toString();
        window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
      }
      const yes = await isSignedIn();
      if (cancelled) return;
      setSignedIn(yes);
      if (!yes) return;
      const orders = await fetchSavedOrders();
      const done = orders.filter((o) => o.status === 'completed');
      const mine = await myOrderRatings(done.map((o) => o.id));
      if (cancelled) return;
      setMyRatings(mine);
      const back = rateId && done.find((o) => o.id === rateId);
      if (back && (!mine[back.id] || mine[back.id].can_change)) {
        setRateTarget({ order: back, stars: rateStars || mine[back.id]?.stars || 0 });
        return;
      }
      const monthAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
      const waitingOrder = done
        .filter((o) => !mine[o.id] && !promptDismissed(o.id) && new Date(o.updated_date || o.created_date).getTime() > monthAgo)
        .sort((a, b) => new Date(b.updated_date || b.created_date) - new Date(a.updated_date || a.created_date))[0];
      setPromptOrder(waitingOrder || null);
    })().catch((e) => console.warn('Ratings unavailable:', e?.message || e));
    return () => { cancelled = true; };
  }, [loading, tenant?.id]);

  const pickRating = (order, stars) => {
    if (promptOrder?.id === order.id) dismissPrompt(order.id);
    setPromptOrder(null);
    setRateTarget({ order, stars });
  };
  const onRated = (saved) => {
    setMyRatings((prev) => ({ ...prev, [saved.order_id]: { order_id: saved.order_id, stars: saved.stars, note: saved.note, can_change: true, note_public: !!saved.note_public, note_state: saved.note_state || 'visible' } }));
    setRateTarget(null);
    forgetRatingSummary(tenant.id);
    fetchRatingSummaries([tenant.id]).then((found) => setRatingSummary(found[tenant.id] || null));
    toast.success(saved.first ? 'Thanks for rating!' : 'Rating updated');
  };
  // A home seller's stars always show on their shop page; a business can hide them on
  // its own ordering page (Settings → Business). Explore shows them either way.
  // Hidden on the shop's own page when its owner turned it off (Explore still shows it).
  const showRating = !!ratingSummary && tenant?.settings?.show_rating_on_store !== false;
  const promptVisible = !!promptOrder && !showOrderHistory && !showCart && !showCheckout && !showProductModal && !orderSuccess && !rateTarget && !showRatingSheet;

  const checkoutGuard = useRef(false);
  // A free shop's details from its checkout form, for sending the order again.
  const lastShopDetails = useRef(null);
  // The key lib/mobileCheckout.js keeps for this checkout (one per shop, table or takeaway).
  const checkoutScope = (shopOrder) => (shopOrder ? `shop:${tenant.id}` : `storefront:${tenant.id}:${tableId || 'takeaway'}`);
  const handleSubmitOrder = async (shopDetails) => {
    if (checkoutGuard.current || isSubmitting || !cart.length) return;
    if (ownShop) { blockOwnShop(); return; }
    // A free shop's checkout passes how the buyer gets the order (step 15).
    const shopOrder = shopSelling && shopDetails?.method ? shopDetails : null;
    if (shopOrder) lastShopDetails.current = shopOrder;
    // No connection: nothing is sent, and the checkout says so (and that nothing was paid).
    if (isOffline()) { setCheckoutProblem({ kind: 'offline', offline: true }); return; }
    checkoutGuard.current = true;
    setIsSubmitting(true);
    const savedCartTotal = cartTotal;
    const savedCart = [...cart];

    // Server-side pricing: the place_order DB function looks up every price,
    // assigns the order number, saves the order + order_items, updates the
    // table session and customer stats in one transaction. The browser only
    // sends WHAT was ordered, never prices.
    let order = null;
    let error = null;
    try {
      const supabase = await getSupabase();
      const items = savedCart.map(item => ({
        key: item.key,
        product_id: item.product_id,
        quantity: item.quantity,
        options: item.variant ? String(item.variant).split(', ') : [],
        notes: item.notes || null,
      }));
      order = shopOrder
        ? await submitCheckout(supabase, {
            p_tenant_id: tenant.id,
            p_items: items,
            p_method: shopOrder.method,
            p_name: shopOrder.name,
            p_phone: shopOrder.phone,
            p_address: shopOrder.address,
            p_date: shopOrder.date,
            p_notes: shopOrder.notes,
            p_customer_id: customerId || null,
          }, checkoutScope(shopOrder), 'place_shop_order')
        : await submitCheckout(supabase, {
            p_tenant_id: tenant.id,
            p_items: items,
            p_type: isDineIn ? 'dine_in' : 'takeaway',
            p_table_id: tableId || null,
            p_notes: checkoutForm.notes || null,
            p_customer_id: customerId || null,
          }, checkoutScope(null));
    } catch (e) {
      error = e;
    }

    checkoutGuard.current = false;
    if (!error && order) {
      const orderNumber = order.order_number;
      const serverTotal = parseFloat(order.total_amount);
      setLastCart(Array.isArray(order.items) ? order.items : savedCart);
      setLastCartTotal(Number.isFinite(serverTotal) ? serverTotal : savedCartTotal);
      setPlacedOrderNumber(orderNumber); setLastOrder(order); setCart([]);
      try { localStorage.removeItem(CART_KEY); } catch {}
      // Track this order in session
      const updatedSessionOrders = [...sessionOrderIds, order.id];
      setSessionOrderIds(updatedSessionOrders);
      try { localStorage.setItem(SESSION_ORDERS_KEY, JSON.stringify(updatedSessionOrders)); } catch {}
      setCheckoutProblem(null);
      setShowCheckout(false); setIsSubmitting(false); setOrderSuccess(true);
      // A signed-in buyer hears as the shop accepts and readies it: in Sellio's Android app,
      // they're offered those alerts on their phone.
      if (order.buyer_id) offerPushAlerts('order');
    } else if (error?.message?.startsWith('Store unavailable')) {
      // The store stopped taking orders while this customer was browsing.
      setIsSubmitting(false);
      setShowCheckout(false);
      setShowCart(false);
      setUnavailableStore(tenant);
    } else {
      const isLimitReached = error?.message?.includes('Order limit reached');
      // Different audiences need different messages here: a real customer scanning
      // a table QR or browsing the online menu has no use for an upgrade nudge —
      // they can't act on it, and it's just confusing. Staff using "Take Orders"
      // (identified by isStaffMode) are the ones who can actually do something
      // about the plan, so they get the upgrade message as a toast instead of a
      // blocking modal.
      if (isLimitReached && !isStaffMode) {
        setShowLimitReachedModal(true);
      } else if (isLimitReached) {
        toast.error("This store has reached its monthly order limit. Please contact your Manager to upgrade the plan.");
      } else if (error?.hint === 'out_of_stock') {
        // An item sold out or ran low while the buyer chose: which, and how many are left (its
        // stock is fetched again, so the cart's + and the item's count follow).
        setCheckoutProblem({ kind: 'rejected', reason: outOfStockReason(error, t), offline: false });
        catalogRefresh.current?.();
      } else if (error?.hint === 'item_method_unavailable' || error?.hint === 'method_unavailable') {
        // The seller changed how an item (collection only now, say) or the whole shop is sold while
        // the buyer chose: it says so, and both are fetched again, so the checkout offers what's left.
        const reason = itemWayReason(error, lang);
        setCheckoutProblem(reason ? { kind: 'rejected', reason, offline: false } : { ...checkoutProblemFor(error), offline: isOffline() });
        catalogRefresh.current?.();
        getSupabase().then((supabase) => supabase.rpc('get_shop_selling', { p_tenant_id: tenant.id }))
          .then(({ data }) => { if (data) setShopSelling(data); }).catch(() => {});
      } else {
        // Anything else stays on the checkout: whether the order reached the shop, and
        // what to do (place_order's own reasons, e.g. "An item in your cart is no longer
        // available", are customer-safe and shown as they are).
        console.warn('Order not placed:', error);
        setCheckoutProblem({ ...checkoutProblemFor(error), offline: isOffline() });
      }
      setIsSubmitting(false);
    }
  };
  // After an unconfirmed order, a different one: the person was told the earlier one may
  // have arrived, and chose to send this one (with its own key).
  const sendThisOrderInstead = (shopDetails) => {
    if (checkoutGuard.current || isSubmitting) return;
    const details = shopSelling ? (shopDetails?.method ? shopDetails : lastShopDetails.current) : null;
    forgetCheckout(checkoutScope(details));
    setCheckoutProblem(null);
    handleSubmitOrder(details);
  };

  if (loading) {
    // The shop's page before its look is known: placeholder shapes with Sellio's dots,
    // over everything as before (LoadingShapes: both go the moment the shop shows).
    return (
      <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: '#ffffff', zIndex: 1, fontFamily: 'Inter, sans-serif' }}>
        <LoadingShapes label="Loading the shop"><StoreShapes /></LoadingShapes>
      </div>
    );
  }

  if (notFound) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', fontFamily: 'Inter, sans-serif', flexDirection: 'column', gap: 12 }}>
        <p style={{ fontSize: 48, margin: 0 }}>🔍</p>
        <p style={{ fontWeight: 700, fontSize: 20, margin: 0 }}>Store not found</p>
        <p style={{ color: '#94a3b8', fontSize: 14 }}>The store you're looking for doesn't exist.</p>
      </div>
    );
  }

  if (unavailableStore) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', fontFamily: 'Inter, sans-serif', flexDirection: 'column', gap: 12, padding: '0 24px', textAlign: 'center', boxSizing: 'border-box' }}>
        {unavailableStore.logo_url
          ? <img src={unavailableStore.logo_url} alt={unavailableStore.name || ''} style={{ height: 56, maxWidth: 160, objectFit: 'contain' }} />
          : <p style={{ fontSize: 48, margin: 0 }}>🔒</p>}
        {unavailableStore.name?.trim() ? (
          <p style={{ color: '#94a3b8', fontSize: 13, margin: 0 }}>{unavailableStore.name.trim()}</p>
        ) : null}
        <p style={{ fontWeight: 700, fontSize: 20, margin: 0, color: '#0f172a' }}>{t('storeUnavailable')}</p>
        <p style={{ color: '#64748b', fontSize: 14, margin: 0, maxWidth: 320, lineHeight: 1.5 }}>{t('storeUnavailableDesc')}</p>
        {isDineIn ? (
          <p style={{ color: '#64748b', fontSize: 14, margin: 0, maxWidth: 320, lineHeight: 1.5 }}>{t('storeUnavailableAskStaff')}</p>
        ) : null}
      </div>
    );
  }

  if (hiddenSeller) return <Suspense fallback={null}><BlockedSeller shop={shopBrief} onBack={() => goBack(navigate)} t={words} /></Suspense>;

  return (
    <>
      {!isStoreOpen && !showOrderHistory && (
        <div style={{
          position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 300,
          background: 'rgba(15,23,42,0.95)',
          backdropFilter: 'blur(8px)',
          color: 'white',
          padding: '14px 20px',
          display: 'flex', alignItems: 'center', gap: 14,
          borderTop: '1px solid rgba(255,255,255,0.08)',
        }}>
          <div style={{ position: 'relative', flexShrink: 0, width: 40, height: 40 }}>
            <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
              <rect x="6" y="14" width="22" height="16" rx="1.5" stroke="white" strokeWidth="1.8" fill="none"/>
              <path d="M4 14 L8 8 H26 L30 14" stroke="white" strokeWidth="1.8" strokeLinejoin="round" fill="none"/>
              <rect x="13" y="20" width="8" height="10" rx="1" stroke="white" strokeWidth="1.5" fill="none"/>
              <path d="M4 14 H30" stroke="white" strokeWidth="1.5"/>
              <circle cx="30" cy="30" r="8" fill="#0f172a" stroke="white" strokeWidth="1.5"/>
              <circle cx="30" cy="30" r="6" fill="#334155"/>
              <path d="M30 26.5 V30 L32.5 32.5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
          <div>
            <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'white', lineHeight: 1.3 }}>{t('closedNow')}</p>
            <p style={{ margin: '3px 0 0', fontSize: 12, color: 'rgba(255,255,255,0.6)', lineHeight: 1.5 }}>
              {(() => {
                if (!businessHours?.length) return null;
                const DAY_SHORT = { monday:'Mon', tuesday:'Tue', wednesday:'Wed', thursday:'Thu', friday:'Fri', saturday:'Sat', sunday:'Sun' };
                const ORDER = ['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
                const fmt = (t) => {
                  if (!t) return '';
                  const [h, m] = t.split(':').map(Number);
                  const ampm = h >= 12 ? 'PM' : 'AM';
                  const h12 = h % 12 || 12;
                  return m === 0 ? `${h12}${ampm}` : `${h12}:${String(m).padStart(2,'0')}${ampm}`;
                };
                const open = ORDER.map(d => businessHours.find(h => h.day_of_week === d)).filter(h => h && !h.is_closed);
                if (!open.length) return 'Closed all week';
                const groups = [];
                let cur = null;
                for (const h of open) {
                  if (cur && cur.open_time === h.open_time && cur.close_time === h.close_time) {
                    cur.days.push(h.day_of_week);
                  } else {
                    if (cur) groups.push(cur);
                    cur = { days: [h.day_of_week], open_time: h.open_time, close_time: h.close_time };
                  }
                }
                if (cur) groups.push(cur);
                return groups.map(g => {
                  const dayStr = g.days.length === 1
                    ? DAY_SHORT[g.days[0]]
                    : `${DAY_SHORT[g.days[0]]} – ${DAY_SHORT[g.days[g.days.length - 1]]}`;
                  return `Open ${dayStr}, ${fmt(g.open_time)} – ${fmt(g.close_time)}`;
                }).join(' · ');
              })()}
            </p>
          </div>
        </div>
      )}
      {/* FIX: previously only the add-to-cart callback was disabled while closed -
          everything else (opening a product's detail modal, category tabs, search,
          etc.) stayed fully interactive with no accounting for the closed state,
          and tapping into one of those apparently hit something that crashed to a
          blank screen. Rather than chase the exact interaction that broke, this
          makes the whole content area inert while closed - nothing in here can be
          tapped at all, so there's nothing left that could trigger it. Preview mode
          stays fully interactive so the merchant can still test/preview normally. */}
      <div style={{
        ...(!isStoreOpen && !isPreview ? { paddingBottom: 68, pointerEvents: 'none', userSelect: 'none' } : {}),
        // Matches the same max-width/centered treatment every other page in the
        // app already uses on larger screens (Dashboard, Orders, etc.) - makes
        // Take Order on a tablet feel like part of the same app instead of a
        // stretched-out mobile page.
        ...(isDesktop ? { maxWidth: 1280, margin: '0 auto', padding: '0 24px' } : {}),
      }}>
        <StorefrontView
          tenant={tenant}
          storefrontConfig={storefrontConfig}
          homeShop={!!shopSelling}
          selling={shopSelling}
          theme={theme}
          products={products}
          categories={categories}
          showBackButton={!isDineIn || isStaffMode}
          onProductModalChange={setShowProductModal}
          openProductRequest={assistantProductRequest}
          cart={cart}
          setCart={setCart}
          showCart={showCart}
          setShowCart={setShowCart}
          showOrderHistory={showOrderHistory}
          setShowOrderHistory={(v) => { setShowOrderHistory(v); if (v) loadOrderHistory(); }}
          rating={showRating ? ratingSummary : null}
          onRatingClick={() => setShowRatingSheet(true)}
          onAddToCart={ownShop ? blockOwnShop : !isStoreOpen ? () => {} : addToCart}
          buyerBar={publicBuyer ? { onBuyNow: buyNow, onLike: likeItem, onChat: chatAbout, onReport: canBlock ? (product) => setSellerSheet({ start: 'report', item: { id: product.id, name: product.name, image: product.image_url } }) : null } : null}
          foot={canBlock ? (
            <button type="button" onClick={() => setSellerSheet({ start: 'block', item: null })} data-testid="shop-block" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44, padding: '0 14px', border: 'none', background: 'none', color: '#64748b', fontSize: 12, fontFamily: 'inherit', cursor: 'pointer' }}>
              <Ban size={13} aria-hidden="true" />{t('blockSeller')}
            </button>
          ) : null}
          cartCount={cartCount}
          cartTotal={cartTotal}
          isDesktop={isDesktop}
          notice={ownShop ? (
            <div data-testid="own-shop-note" role="note" style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '10px 12px', borderRadius: 12, background: `${primaryColor}12`, border: `1px solid ${primaryColor}33`, color: '#334155', fontSize: 13, lineHeight: 1.45 }}>
              <Eye size={16} color={primaryColor} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{t('ownShopNote')}</span>
            </div>
          ) : null}
        />
      </div>

      {/* ── FLOATING CART BUTTON ── (mobile only — desktop has the persistent sidebar) */}
      {cartCount > 0 && !showCart && !showCheckout && isStoreOpen && (
        <div style={{ position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', zIndex: 50 }}>
          <button onClick={() => setShowCart(true)} style={{
            background: primaryColor, color: 'white', border: 'none',
            borderRadius: 999, padding: '10px 20px', fontSize: 13, fontWeight: 600, cursor: 'pointer',
            display: 'flex', alignItems: 'center', gap: 8, boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
            whiteSpace: 'nowrap',
          }}>
            <span style={{ background: 'rgba(255,255,255,0.25)', borderRadius: '50%', width: 20, height: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700 }}>{cartCount}</span>
            {money(cartTotal)}
          </button>
        </div>
      )}

      {/* ── CART DRAWER ── (mobile only — desktop shows the same content in the
           persistent sidebar instead, so there's never two cart UIs at once) */}
      {showCart && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 100 }}>
          <div onClick={() => setShowCart(false)} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)' }} />
          <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: '#fff', borderRadius: '20px 20px 0 0', padding: '20px 16px', maxHeight: '80vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <p style={{ fontWeight: 700, fontSize: 17, margin: 0 }}>{t('yourOrder')}</p>
              <button onClick={() => setShowCart(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: 22, lineHeight: 1 }}>✕</button>
            </div>
            {isDineIn && table && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: `${primaryColor}12`, borderRadius: 20, padding: '6px 12px 6px 8px', border: `1px solid ${primaryColor}25`, marginBottom: 12 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={primaryColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="7" width="18" height="3" rx="1.5"/>
                  <line x1="7" y1="10" x2="5" y2="19"/>
                  <line x1="17" y1="10" x2="19" y2="19"/>
                </svg>
                <span style={{ fontSize: 13, fontWeight: 600, color: primaryColor }}>{table.name}</span>
              </div>
            )}
            {cart.length === 0 ? (
              // The same empty cart as Explore's Cart page, in the shop's colour.
              <div data-testid="store-cart-empty" style={{ padding: '24px 0 28px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
                <span style={{ width: 56, height: 56, borderRadius: '50%', background: `${primaryColor}1A`, color: primaryColor, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <ShoppingCart size={26} aria-hidden="true" />
                </span>
                <p style={{ margin: '14px 0 0', fontSize: 16, fontWeight: 700, color: '#0f172a' }}>{t('emptyCart')}</p>
              </div>
            ) : (
              <>
                {cart.map(item => (
                  <div key={item.key} style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12, paddingBottom: 12, borderBottom: '0.5px solid #e5e7eb' }}>
                    {item.image_url && <img src={item.image_url} style={{ width: 52, height: 52, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />}
                    <div style={{ flex: 1 }}>
                      <p style={{ fontWeight: 600, fontSize: 13, margin: '0 0 2px', color: '#0f172a' }}>{item.name}</p>
                      {item.variant && <p style={{ fontSize: 11, color: '#94a3b8', margin: '0 0 4px' }}>{item.variant}</p>}
                      <p style={{ fontWeight: 700, fontSize: 13, color: primaryColor, margin: 0 }}>{money(item.price * item.quantity)}</p>
                    </div>
                    {/* The stepper as on Explore's Cart and the item's own screen (Alvin, 2 Dec 2026: "I
                        want to have the delete icon when item is only 1"): at 1 the left button is a
                        bin that takes the item out; above 1 it's a minus. */}
                    {(() => {
                      const full = item.quantity >= lineMost(item);
                      const last = item.quantity <= 1;
                      const button = { width: 40, height: 36, border: 'none', background: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' };
                      return (
                        <div role="group" aria-label={item.name} data-testid="store-cart-stepper" style={{ display: 'flex', alignItems: 'center', height: 36, borderRadius: 999, border: '1px solid #e2e8f0', flexShrink: 0 }}>
                          <button type="button" onClick={() => updateQuantity(item.key, item.quantity - 1)} aria-label={last ? t('remove') : t('oneLess')} data-testid="store-cart-less" style={{ ...button, cursor: 'pointer', color: '#334155' }}>
                            {last ? <Trash2 size={16} aria-hidden="true" /> : <Minus size={16} aria-hidden="true" />}
                          </button>
                          <span data-testid="store-cart-count" style={{ minWidth: 20, textAlign: 'center', fontSize: 14, fontWeight: 600, color: '#0f172a' }}>{item.quantity}</span>
                          <button type="button" onClick={() => updateQuantity(item.key, item.quantity + 1)} disabled={full} aria-label={t('oneMore')} data-testid="store-cart-more" style={{ ...button, cursor: full ? 'default' : 'pointer', color: full ? '#cbd5e1' : '#334155' }}>
                            <Plus size={16} aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                ))}
                <div style={{ borderTop: '0.5px solid #e5e7eb', paddingTop: 12, marginBottom: 16, display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontWeight: 600, fontSize: 15 }}>{t('total')}</span>
                  <span style={{ fontWeight: 700, fontSize: 18, color: primaryColor }}>{money(cartTotal)}</span>
                </div>
                {!isStoreOpen ? (
                  <div style={{ width: '100%', padding: 14, background: '#f1f5f9', color: '#94a3b8', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, textAlign: 'center' }}>
                    🔒 Store is closed
                  </div>
                ) : (
                  <button onClick={startCheckout} style={{ width: '100%', padding: 14, background: primaryColor, color: 'white', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 700, cursor: 'pointer' }}>{t('proceedToCheckout')}</button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ── ORDER HISTORY ── */}
      {showOrderHistory && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 100 }}>
          <div onClick={() => setShowOrderHistory(false)} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)' }} />
          <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: '#fff', borderRadius: '20px 20px 0 0', padding: '20px 16px', maxHeight: '80vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <p style={{ fontWeight: 700, fontSize: 17, margin: 0 }}>{t('yourOrders')}</p>
              <button onClick={() => setShowOrderHistory(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: 22, lineHeight: 1 }}>✕</button>
            </div>
            {shopSelling ? (
              <ShopOrderHistory orders={orderHistory} currency={currency} lang={lang} food={isFnB} primaryColor={primaryColor} paymentQrUrl={tenant.payment_qr_url} showHandoverQr={signedIn}
                renderExtra={(order) => <OrderRateRow order={order} rating={myRatings[order.id]} onPick={(n) => pickRating(order, n)} accent={primaryColor} />} />
            ) : orderHistory.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '32px 0' }}><p style={{ fontSize: 36, margin: '0 0 8px' }}>🍽️</p><p style={{ color: '#94a3b8', fontSize: 14 }}>{t('noOrdersYet')}</p></div>
            ) : (
              orderHistory.map(order => {
                const statusStyle = STATUS_COLORS[order.status] || STATUS_COLORS.pending;
                return (
                  <div key={order.id} style={{ marginBottom: 14, padding: 14, background: '#f8fafc', borderRadius: 12, border: '0.5px solid #e5e7eb' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <div>
                        <p style={{ fontWeight: 700, fontSize: 14, margin: '0 0 2px' }}>#{order.order_number}</p>
                        <p style={{ fontSize: 11, color: '#94a3b8', margin: 0 }}>{new Date(order.created_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                      </div>
                      <span data-testid="history-status" style={{ fontSize: 11, fontWeight: 600, padding: '4px 10px', borderRadius: 999, background: statusStyle.bg, color: statusStyle.color }}>{STATUS_WORD[order.status] ? t(STATUS_WORD[order.status]) : order.status}</span>
                    </div>
                    {(order.items || []).map((item, idx) => (
                      <div key={idx} style={{ fontSize: 12, color: '#64748b', marginBottom: 2 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span>{item.name}{item.variant ? ` (${item.variant})` : ''} × {item.quantity}</span>
                          <span style={{ fontWeight: 600 }}>{money(item.price * item.quantity)}</span>
                        </div>
                        {item.notes && (
                          <p data-testid="history-item-note" style={{ margin: '1px 0 3px', fontSize: 11.5, color: '#475569', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t('itemNote').replace('{note}', item.notes)}</p>
                        )}
                      </div>
                    ))}
                    {order.notes && (
                      <div data-testid="history-order-note" style={{ marginTop: 8, padding: '8px 10px', background: '#fff', borderRadius: 8, border: '1px solid #f1f5f9' }}>
                        <p style={{ margin: 0, fontSize: 10.5, fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>{t('yourNote')}</p>
                        <p style={{ margin: '2px 0 0', fontSize: 12, color: '#0f172a', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{order.notes}</p>
                      </div>
                    )}
                    <div style={{ borderTop: '0.5px solid #e5e7eb', marginTop: 8, paddingTop: 8, display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: 13 }}>
                      <span>{t('total')}</span>
                      <span style={{ color: primaryColor }}>{money(order.total_amount)}</span>
                    </div>
                    <OrderRateRow order={order} rating={myRatings[order.id]} onPick={(n) => pickRating(order, n)} accent={primaryColor} />
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ── CHECKOUT ── */}
      {showCheckout && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 100 }}>
          <div onClick={() => { if (!isSubmitting) setShowCheckout(false); }} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)' }} />
          <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: '#fff', borderRadius: '20px 20px 0 0', padding: '20px 16px', maxHeight: '85vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <p style={{ fontWeight: 700, fontSize: 17, margin: 0 }}>Confirm order</p>
              <button onClick={() => { if (!isSubmitting) setShowCheckout(false); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: 22 }}>✕</button>
            </div>
            {isDineIn && table && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: `${primaryColor}12`, borderRadius: 20, padding: '6px 12px 6px 8px', border: `1px solid ${primaryColor}25`, marginBottom: 14 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={primaryColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="7" width="18" height="3" rx="1.5"/>
                  <line x1="7" y1="10" x2="5" y2="19"/>
                  <line x1="17" y1="10" x2="19" y2="19"/>
                </svg>
                <span style={{ fontSize: 13, fontWeight: 600, color: primaryColor }}>{table.name}</span>
              </div>
            )}
            <CheckoutProblem problem={checkoutProblem} t={t} lang={lang} shop={tenant?.name} online={online} />
            <div style={{ marginBottom: 14 }}>
              {cart.map(item => (
                <div key={item.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 10, marginBottom: 10, borderBottom: '0.5px solid #f1f5f9' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {item.image_url && <img src={item.image_url} style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />}
                    <div>
                      <p style={{ fontWeight: 600, fontSize: 13, margin: 0, color: '#0f172a' }}>{item.name}{item.variant ? ` (${item.variant})` : ''}</p>
                      <p style={{ fontSize: 12, color: '#64748b', margin: '2px 0 0' }}>× {item.quantity}</p>
                    </div>
                  </div>
                  <span style={{ fontWeight: 700, fontSize: 13, color: primaryColor }}>{money(item.price * item.quantity)}</span>
                </div>
              ))}
              {!shopSelling && (
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 4 }}>
                <span style={{ fontWeight: 700, fontSize: 15 }}>{t('total')}</span>
                <span style={{ fontWeight: 700, fontSize: 17, color: primaryColor }}>{money(cartTotal)}</span>
              </div>
              )}
            </div>
            {shopSelling ? (
              <ShopCheckout
                selling={shopSelling}
                cartTotal={cartTotal}
                lines={checkoutLines}
                currency={currency}
                primaryColor={primaryColor}
                lang={lang}
                isSubmitting={isSubmitting}
                isStoreOpen={isStoreOpen}
                closedText={t('orderingUnavailable')}
                placeText={checkoutProblem?.kind === 'earlier' ? t('sendThisOrder')
                  : ['offline', 'failed', 'storage', 'unconfirmed'].includes(checkoutProblem?.kind) ? t('tryAgain') : t('placeOrder')}
                placingText={t('placingOrder')}
                onSubmit={checkoutProblem?.kind === 'earlier' ? sendThisOrderInstead : handleSubmitOrder}
                changeText={t('changeMyOrder')}
                onChangeOrder={() => { setShowCheckout(false); setShowCart(true); }}
              />
            ) : (<>
            <div style={{ marginBottom: 16 }}>
              <label style={{ fontSize: 12, color: '#64748b', display: 'block', marginBottom: 4 }}>Notes (optional)</label>
              <textarea
                disabled={isSubmitting}
                value={checkoutForm.notes}
                onChange={e => setCheckoutForm(p => ({ ...p, notes: e.target.value }))}
                placeholder="Any special requests?"
                rows={2}
                style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '0.5px solid #e5e7eb', fontSize: 14, outline: 'none', resize: 'none', boxSizing: 'border-box' }}
              />
            </div>
            {!isStoreOpen ? (
              <div style={{ width: '100%', padding: 14, background: '#f1f5f9', color: '#94a3b8', borderRadius: 12, fontSize: 15, fontWeight: 600, textAlign: 'center' }}>
                🔒 {t('orderingUnavailable')}
              </div>
            ) : checkoutProblem ? (
              <CheckoutProblemActions
                problem={checkoutProblem}
                t={t}
                primaryColor={primaryColor}
                busy={isSubmitting}
                onRetry={() => handleSubmitOrder()}
                onChangeOrder={() => { setShowCheckout(false); setShowCart(true); }}
                onSendAnyway={() => sendThisOrderInstead()}
                onShowStaff={isStaffMode ? undefined : () => setShowOrderToStaff(true)}
              />
            ) : (
              <button
                onClick={handleSubmitOrder}
                disabled={isSubmitting}
                style={{ width: '100%', padding: 14, background: isSubmitting ? '#94a3b8' : primaryColor, color: 'white', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 700, cursor: isSubmitting ? 'not-allowed' : 'pointer' }}
              >
                {isSubmitting ? t('placingOrder') : `${t('placeOrder')} · ${money(cartTotal)}`}
              </button>
            )}
            </>)}
          </div>
        </div>
      )}

      {/* ── AN ORDER THAT COULDN'T BE SENT, LARGE, TO SHOW STAFF ── */}
      {showCheckout && showOrderToStaff && (
        <OrderForStaff
          shop={tenant?.name}
          place={isDineIn ? table?.name : t('takeaway')}
          lines={cart}
          total={cartTotal}
          currency={currency}
          maybeSent={checkoutProblem?.kind === 'unconfirmed' || checkoutProblem?.kind === 'earlier'}
          t={t}
          primaryColor={primaryColor}
          onClose={() => setShowOrderToStaff(false)}
        />
      )}

      {/* ── ORDER LIMIT REACHED (customers only — staff get a toast instead) ── */}
      {showLimitReachedModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)', padding: 20 }}>
          <div style={{ background: 'white', borderRadius: 20, padding: '28px 24px', maxWidth: 340, width: '100%', textAlign: 'center' }}>
            <div style={{ width: 56, height: 56, borderRadius: '50%', background: '#fef3c7', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20.42 4.58a5.4 5.4 0 0 0-7.65 0l-.77.78-.77-.78a5.4 5.4 0 0 0-7.65 0C1.46 6.7 1.33 10.28 4 13l8 8 8-8c2.67-2.72 2.54-6.3.42-8.42z"/>
              </svg>
            </div>
            <p style={{ fontWeight: 800, fontSize: 18, margin: '0 0 8px', color: '#0f172a' }}>Online Ordering Unavailable</p>
            <p style={{ fontSize: 14, color: '#64748b', margin: '0 0 20px', lineHeight: 1.5 }}>
              We're unable to process online orders right now. Please approach one of our staff to place your order.
            </p>
            <button
              onClick={() => setShowLimitReachedModal(false)}
              style={{ width: '100%', padding: '12px', borderRadius: 12, border: 'none', background: '#0f172a', color: 'white', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {/* ── ORDER SUCCESS ── */}
      {orderSuccess && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 200, background: '#f8fafc', overflowY: 'auto' }}>
          <div style={{ padding: '40px 16px 40px', display: 'flex', flexDirection: 'column', alignItems: 'center', minHeight: '100vh', maxWidth: 400, margin: '0 auto' }}>

            {/* The check pops in with confetti (OrderPlacedCheck.jsx). */}
            <OrderPlacedCheck />

            <p style={{ fontWeight: 800, fontSize: 22, margin: '0 0 12px', textAlign: 'center', color: '#0f172a', letterSpacing: '-0.01em' }}>{t('orderPlaced')}</p>
            {/* The order number, bigger than the heading: a takeaway is collected with it. */}
            <div data-testid="placed-order-number" style={{ width: '100%', background: 'white', borderRadius: 16, border: '1px solid #e2e8f0', padding: '12px 16px 14px', marginBottom: 16, textAlign: 'center', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
              <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#64748b', letterSpacing: '0.06em', textTransform: 'uppercase' }}>{t('yourOrderNumber')}</p>
              <p style={{ margin: '2px 0 0', fontSize: 46, lineHeight: 1.1, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.01em', fontVariantNumeric: 'tabular-nums' }}>#{placedOrderNumber}</p>
              {table && (
                <>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 14, fontWeight: 600, color: '#475569', marginTop: 6 }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="7" width="18" height="3" rx="1.5"/>
                  <line x1="7" y1="10" x2="5" y2="19"/>
                  <line x1="17" y1="10" x2="19" y2="19"/>
                </svg>
                {table.name}
              </span>
                </>
              )}
            </div>

            {lastOrder?.id && (
              <OrderTracker
                tenantId={tenant.id}
                order={lastOrder}
                homeShop={!!shopSelling}
                kind={shopSelling ? shopMethod(lastOrder) : isDineIn ? 'table' : 'counter'}
                packing={!!shopSelling && !isFnB}
                shopName={tenant?.name}
                tableName={table?.name}
                t={t}
                primaryColor={primaryColor}
              />
            )}

            {shopSelling && lastOrder?.fulfilment && (
              <div style={{ width: '100%', background: 'white', borderRadius: 16, border: '1px solid #e2e8f0', padding: '14px 16px', marginBottom: 16, boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
                <ShopOrderDetails order={lastOrder} currency={currency} lang={lang} food={isFnB} sellerPhone={tenant.phone} />
              </div>
            )}

            {shopSelling && lastOrder && <ShopHandoverCard order={lastOrder} lang={lang} />}

            {/* Order summary card */}
            <div style={{ width: '100%', background: 'white', borderRadius: 16, border: '1px solid #e2e8f0', overflow: 'hidden', marginBottom: 16, boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
              <div style={{ padding: '14px 16px', borderBottom: '1px solid #f1f5f9' }}>
                <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#0f172a', letterSpacing: '0.02em', textTransform: 'uppercase' }}>{t('yourOrderSummary')}</p>
              </div>
              <div style={{ padding: '12px 16px' }}>
                {lastCart.map((item, idx) => (
                  <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: idx < lastCart.length - 1 ? 10 : 0, paddingBottom: idx < lastCart.length - 1 ? 10 : 0, borderBottom: idx < lastCart.length - 1 ? '1px dashed #f1f5f9' : 'none' }}>
                    <div style={{ flex: 1, minWidth: 0, marginRight: 12 }}>
                      <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.quantity}× {item.name}
                      </p>
                      {item.variant && (
                        <p style={{ margin: '2px 0 0', fontSize: 11, color: '#94a3b8' }}>{item.variant}</p>
                      )}
                      {item.notes && (
                        <p data-testid="item-note" style={{ margin: '3px 0 0', fontSize: 12, color: '#475569', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t('itemNote').replace('{note}', item.notes)}</p>
                      )}
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 600, color: '#374151', flexShrink: 0 }}>{money(item.price * item.quantity)}</span>
                  </div>
                ))}
                {lastOrder?.notes && (
                  <div data-testid="order-note" style={{ marginTop: 12, padding: '10px 12px', background: '#f8fafc', borderRadius: 10, border: '1px solid #f1f5f9' }}>
                    <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: '#64748b', letterSpacing: '0.04em', textTransform: 'uppercase' }}>{t('yourNote')}</p>
                    <p style={{ margin: '3px 0 0', fontSize: 13, color: '#0f172a', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{lastOrder.notes}</p>
                  </div>
                )}
                <div style={{ borderTop: '1px solid #f1f5f9', marginTop: 12, paddingTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 14, fontWeight: 700, color: '#0f172a' }}>{t('total')}</span>
                  <span style={{ fontSize: 16, fontWeight: 800, color: primaryColor }}>{money(lastCartTotal)}</span>
                </div>
              </div>
            </div>

            {/* Payment QR card — shown only when merchant has uploaded QR */}
            {tenant.payment_qr_url ? (
              <div style={{ width: '100%', background: 'white', borderRadius: 16, border: '1px solid #e2e8f0', overflow: 'hidden', marginBottom: 16, boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
                <div style={{ padding: '14px 16px', borderBottom: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#0f172a', letterSpacing: '0.02em', textTransform: 'uppercase' }}>
                    {tenant.payment_qr_label || t('payViaQr')}
                  </p>
                  <span style={{ fontSize: 15, fontWeight: 800, color: primaryColor }}>{money(lastCartTotal)}</span>
                </div>
                <div style={{ padding: '20px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  {/* QR code with long-press hint */}
                  <div style={{ position: 'relative', marginBottom: 20 }}>
                    <img
                      src={tenant.payment_qr_url}
                      alt="Payment QR Code"
                      style={{ width: 200, height: 200, objectFit: 'contain', borderRadius: 12, border: '1px solid #e2e8f0', background: 'white', padding: 10, display: 'block' }}
                    />
                    <div style={{
                      position: 'absolute', bottom: -1, left: '50%', transform: 'translateX(-50%)',
                      background: 'rgba(15,23,42,0.8)', borderRadius: 999, padding: '4px 10px',
                      whiteSpace: 'nowrap', backdropFilter: 'blur(4px)',
                    }}>
                      <span style={{ fontSize: 10, color: 'white', fontWeight: 600, letterSpacing: '0.02em' }}>
                        👆 {t('longPressToScan')}
                      </span>
                    </div>
                  </div>

                  {/* Reference number */}
                  {tenant.payment_reference && (
                    <div style={{ width: '100%', background: '#f8fafc', borderRadius: 10, padding: '10px 14px', marginBottom: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', border: '1px solid #f1f5f9' }}>
                      <div>
                        <p style={{ margin: 0, fontSize: 10, color: '#94a3b8', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('reference')}</p>
                        <p style={{ margin: '2px 0 0', fontSize: 13, fontWeight: 700, color: '#0f172a', fontFamily: 'monospace' }}>{tenant.payment_reference}</p>
                      </div>
                      <button
                        onClick={() => { navigator.clipboard.writeText(tenant.payment_reference); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
                        style={{ fontSize: 12, color: copied ? '#16a34a' : primaryColor, background: copied ? '#dcfce7' : `${primaryColor}15`, border: 'none', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontWeight: 600, transition: 'all 0.2s', minHeight: 32, minWidth: 60 }}
                      >
                        {copied ? `✓ ${t('copied')}` : t('copy')}
                      </button>
                    </div>
                  )}

                  {/* Step-by-step instructions */}
                  <div style={{ width: '100%', background: '#fffbeb', borderRadius: 12, padding: '14px 16px', border: '1px solid #fde68a' }}>
                    <p style={{ margin: '0 0 10px', fontSize: 12, fontWeight: 700, color: '#92400e', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('howToPay')}</p>
                    {[
                      { step: '1', text: t('payStep1') },
                      { step: '2', text: t('payStep2') },
                      { step: '3', text: `${t('payStep3')} (${money(lastCartTotal)})` },
                    ].map(({ step, text }) => (
                      <div key={step} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: step !== '3' ? 8 : 0 }}>
                        <div style={{ width: 22, height: 22, borderRadius: '50%', background: '#f59e0b', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 1 }}>
                          <span style={{ fontSize: 11, fontWeight: 800, color: 'white' }}>{step}</span>
                        </div>
                        <p style={{ margin: 0, fontSize: 13, color: '#78350f', lineHeight: 1.5 }}>{text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              /* Fallback when payment QR is not configured */
              <div style={{ width: '100%', background: 'white', borderRadius: 16, border: '1px solid #e2e8f0', padding: '18px 16px', marginBottom: 16, boxShadow: '0 1px 4px rgba(0,0,0,0.04)', display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ width: 40, height: 40, borderRadius: 12, background: `${primaryColor}12`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={primaryColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="1" y="4" width="22" height="16" rx="2" ry="2"/>
                    <line x1="1" y1="10" x2="23" y2="10"/>
                  </svg>
                </div>
                <div style={{ flex: 1 }}>
                  <p style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 700, color: '#0f172a' }}>{shopSelling ? shopT(lang, 'notPaid') : t('payAtCounter')}</p>
                  <p style={{ margin: 0, fontSize: 13, color: '#64748b', lineHeight: 1.5 }}>{shopSelling ? shopT(lang, 'payLater') : t('payAtCounterDesc')}</p>
                </div>
              </div>
            )}

            {/* Back to menu */}
            <button
              onClick={() => { setOrderSuccess(false); setLastCart([]); setLastCartTotal(0); }}
              style={{ width: '100%', minHeight: 52, padding: '14px 16px', background: 'white', border: '1.5px solid #e2e8f0', borderRadius: 14, fontSize: 15, fontWeight: 700, cursor: 'pointer', color: '#374151', touchAction: 'manipulation', transition: 'background 0.15s' }}
            >
              {t('backToMenu')}
            </button>
            <p data-testid="find-order-later" style={{ margin: '14px 4px 0', fontSize: 13, color: '#64748b', lineHeight: 1.5, textAlign: 'center' }}>
              {t('findLater').split('{icon}').map((part, index) => (
                <Fragment key={index}>
                  {index > 0 && (
                    <span aria-label={t('yourOrders')} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 22, height: 22, borderRadius: 999, border: '1px solid #e2e8f0', background: 'white', verticalAlign: 'middle', margin: '0 2px' }}>
                      <Clock size={13} color="#374151" aria-hidden="true" />
                    </span>
                  )}
                  {part}
                </Fragment>
              ))}
            </p>
          </div>
        </div>
      )}

      {/* Ratings: the shop's breakdown, the rate window, the once-per-order prompt. */}
      <RatingSheet open={showRatingSheet} onClose={() => setShowRatingSheet(false)} shopName={tenant?.name} summary={ratingSummary} shopId={tenant?.id} />
      <RateOrderSheet
        open={!!rateTarget}
        onClose={() => setRateTarget(null)}
        order={rateTarget?.order}
        initialStars={rateTarget?.stars}
        existing={rateTarget ? myRatings[rateTarget.order.id] || null : null}
        shopName={tenant?.name}
        signedIn={signedIn}
        returnPath={window.location.pathname}
        onRated={onRated}
        accent={primaryColor}
      />
      {promptVisible && (
        <RatePrompt
          order={promptOrder}
          bottom={!isStoreOpen ? 84 : cartCount > 0 ? 76 : 20}
          onPick={(n) => pickRating(promptOrder, n)}
          onDismiss={() => { dismissPrompt(promptOrder.id); setPromptOrder(null); }}
        />
      )}

      {sheetOpened.current && canBlock && (
        <Suspense fallback={null}>
          <SellerSheet open={!!sellerSheet} onClose={() => setSellerSheet(null)} item={sheetOpened.current.item} start={sheetOpened.current.start} shop={shopBrief} signedIn={!!viewer?.id} zIndex={400} t={words} />
        </Suspense>
      )}

      {/* The assistant stays mounted (keeping the conversation) while the cart,
          checkout, order history or an item's product screen is open; it just hides. */}
      {products.length > 0 && tenant?.chat_enabled !== false && (isPreview || isStoreOpen) && (
        <MenuAssistantWidget
          products={products}
          tenant={tenant}
          storefront={storefrontConfig}
          hidden={showCart || showCheckout || showOrderHistory || showProductModal || promptVisible}
          onProductSelect={(product) => { setAssistantProductRequest({ product }); setShowProductModal(true); }}
          onAddToCart={ownShop ? undefined : addToCart}
          cart={cart}
          onUpdateCartQuantity={updateQuantity}
          onOpenCart={() => setShowCart(true)}
          isStoreOpen={isStoreOpen}
          isPreview={isPreview}
        />
      )}
    </>
  );
}

export default function Storefront() {
  return (
    <LanguageProvider>
      <StorefrontInner />
    </LanguageProvider>
  );
}