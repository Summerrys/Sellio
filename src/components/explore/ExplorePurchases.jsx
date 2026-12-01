import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, CheckCircle2, ChevronRight, Loader2, MapPin, MessageCircle, RefreshCw, ShoppingBag, Store, X } from 'lucide-react';
import { toast } from 'sonner';
import { showError } from '@/lib/plainError';
import { useAppUser } from '@/lib/AppUserContext';
import { rememberReturnPath } from '@/lib/authNavigation';
import { exploreItem } from '@/lib/chat';
import { buyerStatusLabel, formatShopDate, shopMethod } from '@/lib/shopSelling';
import { myOrderRatings, removeMyComment } from '@/lib/ratings';
import { cancelMyOrder, claimDeviceOrders, fetchPurchase, fetchPurchases } from '@/lib/purchases';
import { keepAnswer, keptAnswer } from '@/lib/keptAnswers';
import { mapLinkProps } from '@/lib/nativeApp';
import { fetchMyHandover, handoverMethod } from '@/lib/handover';
import { fetchMyPackingPhoto, photoLinks } from '@/lib/packingPhoto';
import HandoverPass from '@/components/handover/HandoverPass';
import { PackingPhotoViewer } from '@/components/handover/PackingPhotoView';
import { OrderRateRow, RateOrderSheet } from '@/components/ratings/RatingParts';
import ExploreTabBar, { TAB_BAR_SPACE } from './ExploreTabBar';
import { BRAND_COLOR, BRAND_GRADIENT, ShopAvatar, chatUrl, formatPrice, goBack, newChatUrl, storeUrl } from './shared';
import { useAppText, N_ } from '@/lib/appText';

// My purchases (Me → My purchases): the signed-in buyer's orders from every shop,
// Ongoing and Past, and each order's page: where it's at (a step-by-step timeline),
// how it's collected or delivered, the items, paying the seller, chatting with them,
// cancelling a home seller's order before it's accepted, and rating it once done (and
// taking the comment down at any time).

const PAGE = 20;

// A business's order (its ordering page) has no collection or delivery details.
const isHomeSeller = (o) => o?.shop_type === 'individual';
const BUSINESS_STATUS = {
  pending: N_('Waiting for the shop'), confirmed: N_('Accepted'), preparing: N_('Preparing'), ready: N_('Ready'),
  served: N_('Served'), completed: N_('Completed'), cancelled: N_('Cancelled'),
};
// A home seller's order in lib/shopSelling.js's English words, shown through t() like the rest
// of this screen (its steps use the same words).
const HOME_STATUS = new Set([
  N_('Waiting for the seller'), N_('Accepted'), N_('Preparing'), N_('Packing'), N_('Ready for collection'), N_('Out for delivery'),
  N_('Collected'), N_('Delivered'), N_('Cancelled'),
]);
// t: the screen's own (lib/appText.js).
export function purchaseStatus(o, t) {
  if (!o) return '';
  const words = isHomeSeller(o) ? buyerStatusLabel('en', o.status, shopMethod(o)) : BUSINESS_STATUS[o.status];
  return words && (HOME_STATUS.has(words) || Object.values(BUSINESS_STATUS).includes(words)) ? t(words) : (words || o.status);
}

const CHIP = {
  pending: 'bg-amber-50 text-amber-800',
  confirmed: 'bg-blue-50 text-blue-800',
  preparing: 'bg-violet-50 text-violet-800',
  ready: 'bg-emerald-50 text-emerald-800',
  served: 'bg-emerald-50 text-emerald-800',
  completed: 'bg-slate-100 text-slate-600',
  cancelled: 'bg-rose-50 text-rose-700',
};

function StatusChip({ order }) {
  const { t } = useAppText('explore');
  return (
    <span data-testid="purchase-status" className={`text-[11px] font-semibold px-2.5 py-1 rounded-full whitespace-nowrap ${CHIP[order.status] || CHIP.pending}`}>
      {purchaseStatus(order, t)}
    </span>
  );
}

const itemName = (i, t) => i?.name || i?.product_name || t('Item');
const itemsLine = (items, t) => (items || []).map((i) => `${Number(i.quantity) || 1}× ${itemName(i, t)}${i.variant ? ` (${i.variant})` : ''}`).join(', ');
// 14 Nov, 6:30 am; in Indonesian 14 Nov, 06.30 (the app's times: lib/appDates.js).
const when = (iso, locale) => (iso ? new Date(iso).toLocaleString(locale, { day: 'numeric', month: 'short', hour: locale === 'id-ID' ? '2-digit' : 'numeric', minute: '2-digit' }) : '');
const unpaid = (o) => o.payment_status !== 'paid' && o.status !== 'cancelled';

// How the seller verified the handover (lib/handover.js), as the buyer reads it.
const VERIFIED = {
  qr: N_('Verified by QR scan'),
  pin: N_('Verified with your code'),
};

// The buyer's handover QR for a home seller's order still to be collected or delivered, from the
// server: shown at once when it's ready (or out for delivery), a tap away before that. When the
// seller scans it, it clears to "Collected ✓" / "Delivered ✓" and the order reloads.
function HandoverCard({ order, onHandedOver }) {
  const { t, locale } = useAppText('explore');
  const ready = order.status === 'ready' || order.status === 'served';
  const [open, setOpen] = useState(ready);
  const [none, setNone] = useState(false);
  useEffect(() => { if (ready) setOpen(true); }, [ready]);
  const delivery = handoverMethod(order) === 'delivery';
  if (none) return null;
  return (
    <Card testId="purchase-handover">
      {open ? (
        <HandoverPass
          orderId={order.id}
          onHandedOver={onHandedOver}
          onNone={() => setNone(true)}
          words={{
            title: delivery ? t('Delivery QR') : t('Collection QR'),
            hint: delivery
              ? t('Show this when your order is delivered. The seller or their courier scans it to confirm you’ve got it.')
              : t('Show this when you collect your order. The seller scans it to confirm you’ve got it.'),
            codeLabel: t('Or read out this code'),
            done: delivery ? t('Delivered') : t('Collected'),
            verifiedQr: t(VERIFIED.qr),
            verifiedPin: t(VERIFIED.pin),
            when: (iso) => when(iso, locale),
          }}
          testId="purchase-handover-pass"
        />
      ) : (
        <button type="button" onClick={() => setOpen(true)} data-testid="purchase-show-qr" className="w-full text-sm font-semibold" style={{ color: BRAND_COLOR }}>
          {delivery ? t('Show delivery QR') : t('Show collection QR')}
        </button>
      )}
    </Card>
  );
}

function SubHeader({ title, onBack }) {
  const { t } = useAppText('explore');
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-100" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
      <div className="max-w-xl mx-auto px-2 h-14 flex items-center gap-1">
        <button type="button" onClick={onBack} aria-label={t('Back')} className="w-11 h-11 rounded-full flex items-center justify-center text-slate-700 hover:bg-slate-100">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-lg font-bold text-slate-900 truncate">{title}</h1>
      </div>
    </header>
  );
}

function SignInCard({ returnPath }) {
  const { t } = useAppText('explore');
  return (
    <section className="bg-white rounded-2xl border border-slate-100 p-6 text-center">
      <ShoppingBag className="w-8 h-8 mx-auto text-slate-300" />
      <p className="mt-3 text-base font-bold text-slate-900">{t('Your purchases')}</p>
      <p className="mt-1 text-sm text-slate-500">{t('Log in to see the orders you’ve placed and where they’re at.')}</p>
      <Link to="/Auth" onClick={() => rememberReturnPath(returnPath)} className="mt-4 h-10 px-5 rounded-full text-sm font-semibold text-white inline-flex items-center" style={{ background: BRAND_GRADIENT }}>
        {t('Log in')}
      </Link>
    </section>
  );
}

function LoadError({ onRetry }) {
  const { t } = useAppText('explore');
  return (
    <div className="bg-white rounded-2xl border border-slate-100 p-8 text-center">
      <p className="text-sm text-slate-600">{t('We couldn’t load your orders just now.')}</p>
      <button type="button" onClick={onRetry} className="mt-3 h-9 px-4 rounded-full border border-slate-200 text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5">
        <RefreshCw className="w-4 h-4" />{' '}{t('Try again')}
      </button>
    </div>
  );
}

// Reload when the person comes back to the app (an order may have moved on).
function useOnReturn(callback) {
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') callback(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [callback]);
}

function PurchaseCard({ order }) {
  const { t, locale } = useAppText('explore');
  return (
    <Link
      to={`/explore/purchases/${encodeURIComponent(order.id)}`}
      data-testid="purchase-card"
      className="block bg-white rounded-2xl border border-slate-100 p-4 hover:bg-slate-50 active:bg-slate-100"
    >
      <div className="flex items-center gap-2">
        <ShopAvatar name={order.shop_name} logo={order.shop_logo_url} size={28} />
        <span className="flex-1 min-w-0 truncate text-[15px] font-semibold text-slate-900">{order.shop_name || t('Shop')}</span>
        <StatusChip order={order} />
      </div>
      <p className="mt-2 text-sm text-slate-600 line-clamp-2">{itemsLine(order.items, t) || t('Your order')}</p>
      <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
        <span className="truncate">#{order.order_number} · {when(order.created_date, locale)}</span>
        {unpaid(order) && <span className="text-amber-700 font-medium whitespace-nowrap">· {t('Not paid yet')}</span>}
        <span className="ml-auto text-sm font-semibold text-slate-900 whitespace-nowrap">{formatPrice(order.total_amount, order.currency)}</span>
      </div>
    </Link>
  );
}

// ── /explore/purchases ───────────────────────────────────────────────────────────────
export default function ExplorePurchases() {
  const { t, textKey } = useAppText('explore');
  const navigate = useNavigate();
  const { appUser } = useAppUser() || {};
  // What each list showed last time (lib/keptAnswers.js): opened again, it shows that at once and
  // loads a fresh one behind it (Alvin, 2 Dec 2026). Kept while the app is open, not on the phone.
  const owner = appUser?.id || null;
  const keptFor = (which) => (appUser ? keptAnswer(owner, `purchases:${which}`) : undefined); // { rows, hasMore }
  const [first] = useState(() => keptFor('ongoing'));
  const [box, setBox] = useState('ongoing');
  const [rows, setRows] = useState(first?.rows ?? []);
  const [state, setState] = useState(first ? 'ready' : 'loading'); // loading | ready | error | signin
  const [hasMore, setHasMore] = useState(!!first?.hasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [claimable, setClaimable] = useState(0);
  const [claiming, setClaiming] = useState(false);

  useEffect(() => {
    const previous = document.title;
    document.title = `${t('My purchases')} · Sellio`;
    return () => { document.title = previous; };
  }, [textKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!appUser) { setState('signin'); return undefined; }
    let cancelled = false;
    setState((s) => (s === 'ready' ? s : 'loading'));
    fetchPurchases(box, 0, PAGE)
      .then((list) => {
        keepAnswer(owner, `purchases:${box}`, { rows: list, hasMore: list.length === PAGE });
        if (cancelled) return;
        setRows(list);
        setHasMore(list.length === PAGE);
        setState('ready');
      })
      .catch((e) => {
        if (cancelled) return;
        console.warn('Purchases failed to load:', e?.message || e);
        // A list already on screen (this one's, from last time) stays.
        setState((s) => (e?.code === '42501' ? 'signin' : s === 'ready' ? s : 'error'));
      });
    return () => { cancelled = true; };
  }, [appUser, box, reloadKey, owner]);

  // Orders placed on this phone before logging in.
  useEffect(() => {
    if (!appUser) return undefined;
    let cancelled = false;
    claimDeviceOrders(false).then((n) => { if (!cancelled) setClaimable(n); }).catch(() => {});
    return () => { cancelled = true; };
  }, [appUser, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  useOnReturn(reload);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const list = await fetchPurchases(box, rows.length, PAGE);
      setRows((prev) => [...prev, ...list]);
      setHasMore(list.length === PAGE);
    } catch { /* the button stays for another try */ }
    setLoadingMore(false);
  };

  const claim = async () => {
    setClaiming(true);
    try {
      const n = await claimDeviceOrders(true);
      setClaimable(0);
      toast.success(n === 1 ? t('1 order added to your purchases') : t('{count} orders added to your purchases', { count: n }));
      reload();
    } catch {
      toast.error(t('Couldn’t add them just now. Please try again.'));
    }
    setClaiming(false);
  };

  const pick = (next) => {
    if (next === box) return;
    const last = keptFor(next);
    setBox(next);
    setRows(last?.rows ?? []);
    setHasMore(!!last?.hasMore);
    setState(last ? 'ready' : 'loading');
  };

  return (
    <div className="min-h-screen bg-slate-50" data-testid="purchases-page">
      <SubHeader title={t('My purchases')} onBack={() => goBack(navigate, '/explore/me')} />
      <main className="max-w-xl mx-auto px-4 pt-3" style={{ paddingBottom: TAB_BAR_SPACE }}>
        {state === 'signin' ? <SignInCard returnPath="/explore/purchases" /> : (
          <>
            {claimable > 0 && (
              <section data-testid="claim-banner" className="mb-3 bg-white rounded-2xl border border-slate-100 p-4">
                <p className="text-sm font-semibold text-slate-900">
                  {claimable === 1 ? t('1 order you placed on this phone before logging in') : t('{count} orders you placed on this phone before logging in', { count: claimable })}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">{t('Add them to your purchases to follow them here.')}</p>
                <button type="button" onClick={claim} disabled={claiming} data-testid="claim-orders" className="mt-3 h-9 px-4 rounded-full text-sm font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-60" style={{ background: BRAND_GRADIENT }}>
                  {claiming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}{' '}{t('Add to my purchases')}
                </button>
              </section>
            )}

            <div role="tablist" aria-label={t('Purchases')} className="grid grid-cols-2 gap-1 p-1 rounded-full bg-slate-100 mb-3">
              {[['ongoing', N_('Ongoing')], ['past', N_('Past')]].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={box === key}
                  onClick={() => pick(key)}
                  className={`h-9 rounded-full text-sm font-semibold ${box === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
                >
                  {t(label)}
                </button>
              ))}
            </div>

            {state === 'loading' && (
              <div className="bg-white rounded-2xl border border-slate-100 p-8 flex justify-center"><Loader2 className="w-5 h-5 text-slate-400 animate-spin" /></div>
            )}
            {state === 'error' && <LoadError onRetry={reload} />}
            {state === 'ready' && rows.length === 0 && (
              <section className="bg-white rounded-2xl border border-slate-100 p-8 text-center" data-testid="purchases-empty">
                <ShoppingBag className="w-8 h-8 mx-auto text-slate-300" />
                <p className="mt-3 text-sm font-semibold text-slate-900">{box === 'ongoing' ? t('Nothing on its way') : t('No past orders yet')}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {box === 'ongoing' ? t('Orders you place while logged in show up here until they’re done.') : t('Finished and cancelled orders show up here.')}
                </p>
                {box === 'ongoing' && (
                  <Link to="/explore" className="mt-4 h-9 px-4 rounded-full border border-slate-200 text-sm font-semibold text-slate-700 inline-flex items-center">{t('Browse Sellio')}</Link>
                )}
              </section>
            )}
            {state === 'ready' && rows.length > 0 && (
              <div className="space-y-3">
                {rows.map((o) => <PurchaseCard key={o.id} order={o} />)}
                {hasMore && (
                  <button type="button" onClick={loadMore} disabled={loadingMore} className="w-full h-10 rounded-full border border-slate-200 bg-white text-sm font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5">
                    {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />}{' '}{t('Show more')}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </main>
      <ExploreTabBar active="me" />
    </div>
  );
}

// ── The order's steps ─────────────────────────────────────────────────────────────────
function steps(order, t) {
  const home = isHomeSeller(order);
  const method = shopMethod(order);
  const list = [
    { key: 'pending', label: t('Order placed') },
    { key: 'confirmed', label: t('Accepted') },
    { key: 'preparing', label: t('Preparing') },
    { key: 'ready', label: home ? (method === 'delivery' ? t('Out for delivery') : t('Ready for collection')) : t('Ready'), also: home ? [] : ['served'] },
    { key: 'completed', label: home ? (method === 'delivery' ? t('Delivered') : t('Collected')) : t('Completed') },
  ];
  const times = order.status_times || {};
  const timeOf = (s) => [s.key, ...(s.also || [])].map((k) => times[k]).find(Boolean) || null;
  if (order.status === 'cancelled') {
    const reached = list.filter((s) => s.key === 'pending' || timeOf(s));
    return [...reached.map((s) => ({ ...s, done: true, at: timeOf(s) })), { key: 'cancelled', label: t('Cancelled'), done: true, at: times.cancelled || null, cancelled: true }];
  }
  const current = list.findIndex((s) => s.key === order.status || (s.also || []).includes(order.status));
  return list.map((s, i) => ({ ...s, done: i <= current, current: i === current, at: i <= current ? timeOf(s) : null }));
}

function Timeline({ order }) {
  const { t, locale } = useAppText('explore');
  const all = steps(order, t);
  return (
    <ol className="mt-3" data-testid="purchase-timeline">
      {all.map((s, i) => {
        const last = i === all.length - 1;
        const color = s.cancelled ? '#e11d48' : s.done ? BRAND_COLOR : '#cbd5e1';
        return (
          <li key={s.key} className="flex gap-3" data-testid="timeline-step" data-done={s.done ? 'yes' : 'no'}>
            <div className="flex flex-col items-center">
              <span
                className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0"
                style={{ background: s.done ? color : '#fff', border: `2px solid ${color}` }}
              >
                {s.done && (s.cancelled ? <X className="w-3 h-3 text-white" /> : <Check className="w-3 h-3 text-white" />)}
              </span>
              {!last && <span className="w-0.5 flex-1 min-h-[18px]" style={{ background: all[i + 1].done ? color : '#e2e8f0' }} />}
            </div>
            <div className={`pb-3 -mt-0.5 ${last ? '' : 'min-h-[36px]'}`}>
              <p className={`text-sm ${s.current || s.cancelled ? 'font-bold' : 'font-medium'} ${s.done ? 'text-slate-900' : 'text-slate-400'}`}>{s.label}</p>
              {s.at && <p className="text-xs text-slate-500">{when(s.at, locale)}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Card({ title, children, testId }) {
  return (
    <section className="mt-3 bg-white rounded-2xl border border-slate-100 p-4" data-testid={testId}>
      {title && <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">{title}</h2>}
      {children}
    </section>
  );
}

// The photo the seller took of the order packed, its order number in the picture (Alvin, 23–24
// Nov 2026; lib/packingPhoto.js): once it's packed (ready, out for delivery, or done). Only this
// buyer's account sees it.
const PACKED = new Set(['ready', 'served', 'completed']);
function PackingPhotoCard({ order }) {
  const { t, locale } = useAppText('explore');
  const [photo, setPhoto] = useState(null); // { url, taken_at }
  const [open, setOpen] = useState(false);
  const packed = PACKED.has(order.status);
  useEffect(() => {
    if (!packed) { setPhoto(null); return undefined; }
    let live = true;
    (async () => {
      try {
        const mine = await fetchMyPackingPhoto(order.id);
        if (!mine?.path) { if (live) setPhoto(null); return; }
        const links = await photoLinks([mine.path]);
        if (live) setPhoto(links[mine.path] ? { url: links[mine.path], taken_at: mine.taken_at } : null);
      } catch (e) {
        console.warn('Packing photo failed to load:', e?.message || e);
      }
    })();
    return () => { live = false; };
  }, [packed, order.id, order.status]);
  if (!photo) return null;
  return (
    <Card title={t('Packing photo')} testId="purchase-packing">
      <button type="button" onClick={() => setOpen(true)} aria-label={t('Open the packing photo')} className="block w-full rounded-xl overflow-hidden bg-slate-900" data-testid="purchase-packing-photo">
        <img src={photo.url} alt={t('Your order, packed')} className="block w-full max-h-72 object-cover" />
      </button>
      <p className="mt-2 text-xs text-slate-500" data-testid="purchase-packing-when">
        {t('Packed {when}. The seller took this photo in Sellio.', { when: when(photo.taken_at, locale) })}
      </p>
      {open && <PackingPhotoViewer src={photo.url} words={{ title: t('Packing photo'), close: t('Close photo') }} onClose={() => setOpen(false)} />}
    </Card>
  );
}

function HowYouGetIt({ order }) {
  const { t, locale } = useAppText('explore');
  const f = order.fulfilment || {};
  const method = shopMethod(order);
  return (
    <Card title={method === 'delivery' ? t('Delivery') : t('Self-collection')} testId="purchase-fulfilment">
      <div className="text-sm text-slate-700 space-y-1 leading-relaxed">
        {f.date && <p><span className="text-slate-500">{t('For')}</span> {formatShopDate(f.date, locale)}</p>}
        {method === 'delivery' && f.address && <p>{f.address}</p>}
        {method === 'collection' && (f.collection_address
          ? (
            <p data-testid="purchase-collection-address">
              <span className="text-slate-500">{t('Collect at')}</span>{' '}
              {/* Opens the address in Maps (the phone's Maps app in Sellio's Android app). */}
              <a {...mapLinkProps(f.collection_address)} aria-label={t('{address}, open in Maps', { address: f.collection_address })} data-testid="purchase-collection-map" className="font-semibold text-blue-600 hover:text-blue-700">
                <MapPin className="inline-block w-3.5 h-3.5 -mt-0.5 mr-0.5" aria-hidden="true" />
                {f.collection_address}
              </a>
            </p>
          )
          : <p>{f.area ? `${f.area}. ` : ''}<span className="text-slate-500">{t('The seller shares the exact address once they accept your order.')}</span></p>)}
        {f.seller_notes && <p className="text-slate-500">{f.seller_notes}</p>}
      </div>
    </Card>
  );
}

// ── /explore/purchases/:orderId ───────────────────────────────────────────────────────
export function PurchaseDetail() {
  const { t, locale, textKey } = useAppText('explore');
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { appUser } = useAppUser() || {};
  const [order, setOrder] = useState(null);
  const [state, setState] = useState('loading'); // loading | ready | error | missing | signin
  const [reloadKey, setReloadKey] = useState(0);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [rating, setRating] = useState(null);
  const [rateStars, setRateStars] = useState(null);
  const [opening, setOpening] = useState(false);
  const [verified, setVerified] = useState(null);
  const confirmRef = useRef(null);
  // Bring "Cancel this order?" into view above the bottom bar.
  useEffect(() => {
    if (confirmCancel) confirmRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [confirmCancel]);

  useEffect(() => {
    const previous = document.title;
    document.title = `${t('Order')} · Sellio`;
    return () => { document.title = previous; };
  }, [textKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!appUser) { setState('signin'); return undefined; }
    let cancelled = false;
    fetchPurchase(orderId)
      .then((o) => {
        if (cancelled) return;
        setOrder(o);
        setState(o ? 'ready' : 'missing');
      })
      .catch((e) => {
        if (cancelled) return;
        console.warn('Order failed to load:', e?.message || e);
        setState((s) => (s === 'ready' ? s : e?.code === '42501' ? 'signin' : 'error'));
      });
    return () => { cancelled = true; };
  }, [appUser, orderId, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  useOnReturn(reload);
  // While the order is on its way, check for news every 30 seconds.
  const ongoing = !!order && order.status !== 'completed' && order.status !== 'cancelled';
  useEffect(() => {
    if (!ongoing) return undefined;
    const id = setInterval(reload, 30 * 1000);
    return () => clearInterval(id);
  }, [ongoing, reload]);

  // A home seller's order, collected or delivered: when and how the seller verified the handover.
  const homeOrder = isHomeSeller(order);
  const orderDone = order?.status === 'completed';
  useEffect(() => {
    if (!homeOrder || !orderDone) { setVerified(null); return undefined; }
    let cancelled = false;
    fetchMyHandover(order.id)
      .then((answer) => { if (!cancelled) setVerified(answer?.verified_at ? answer : null); })
      .catch((e) => console.warn('Handover failed to load:', e?.message || e));
    return () => { cancelled = true; };
  }, [homeOrder, orderDone, order?.id]);

  // The buyer's rating, once the order is done.
  const done = order?.status === 'completed';
  useEffect(() => {
    if (!done) return undefined;
    let cancelled = false;
    myOrderRatings([order.id]).then((map) => { if (!cancelled) setRating(map[order.id] || null); });
    return () => { cancelled = true; };
  }, [done, order?.id]);

  const cancel = async () => {
    setCancelling(true);
    try {
      await cancelMyOrder(order.id);
      toast.success(t('Order cancelled. The seller has been told.'));
      setConfirmCancel(false);
      reload();
    } catch (e) {
      showError(e, t('Couldn’t cancel the order'), { t });
      setConfirmCancel(false);
      reload();
    }
    setCancelling(false);
  };

  const [removing, setRemoving] = useState(false);
  const removeComment = async () => {
    setRemoving(true);
    try {
      await removeMyComment(order.id);
      setRating((r) => (r ? { ...r, note: null, note_public: false, note_state: 'visible' } : r));
      toast.success(t('Your comment is removed. Your stars still count.'));
    } catch (e) {
      showError(e, t('Couldn’t remove your comment'), { t });

    }
    setRemoving(false);
  };

  const chatProduct = (order?.items || []).map((i) => i.product_id).find(Boolean) || null;
  const openChat = async () => {
    if (!chatProduct || opening) return;
    setOpening(true);
    try {
      const data = await exploreItem(chatProduct);
      const conversation = data?.viewer?.conversation_id;
      navigate(conversation ? chatUrl(conversation) : newChatUrl(chatProduct));
    } catch {
      toast.error(t('This seller can’t be messaged from this order. Visit their shop to get in touch.'));
    }
    setOpening(false);
  };

  const back = () => goBack(navigate, '/explore/purchases');

  if (state !== 'ready') {
    return (
      <div className="min-h-screen bg-slate-50">
        <SubHeader title={t('Order')} onBack={back} />
        <main className="max-w-xl mx-auto px-4 pt-3" style={{ paddingBottom: TAB_BAR_SPACE }}>
          {state === 'loading' && <div className="bg-white rounded-2xl border border-slate-100 p-8 flex justify-center"><Loader2 className="w-5 h-5 text-slate-400 animate-spin" /></div>}
          {state === 'signin' && <SignInCard returnPath={`/explore/purchases/${encodeURIComponent(orderId)}`} />}
          {state === 'error' && <LoadError onRetry={reload} />}
          {state === 'missing' && (
            <section className="bg-white rounded-2xl border border-slate-100 p-8 text-center" data-testid="purchase-missing">
              <p className="text-sm font-semibold text-slate-900">{t('This order isn’t in your purchases')}</p>
              <p className="mt-1 text-xs text-slate-500">{t('It may have been placed with another account.')}</p>
              <Link to="/explore/purchases" className="mt-4 h-9 px-4 rounded-full border border-slate-200 text-sm font-semibold text-slate-700 inline-flex items-center">{t('My purchases')}</Link>
            </section>
          )}
        </main>
        <ExploreTabBar active="me" />
      </div>
    );
  }

  const fee = Number(order.fulfilment?.fee) || 0;
  const items = order.items || [];
  const home = isHomeSeller(order);

  return (
    <div className="min-h-screen bg-slate-50" data-testid="purchase-page">
      <SubHeader title={t('Order #{order_number}', { order_number: order.order_number })} onBack={back} />
      <main className="max-w-xl mx-auto px-4 pt-3" style={{ paddingBottom: TAB_BAR_SPACE }}>
        <section className="bg-white rounded-2xl border border-slate-100 p-4">
          <div className="flex items-center gap-2">
            <ShopAvatar name={order.shop_name} logo={order.shop_logo_url} size={36} />
            <div className="flex-1 min-w-0">
              <p className="text-[15px] font-semibold text-slate-900 truncate">{order.shop_name || t('Shop')}</p>
              <p className="text-xs text-slate-500">{t('Placed {when}', { when: when(order.created_date, locale) })}</p>
            </div>
            {order.shop_slug && (
              <Link to={storeUrl(order.shop_slug)} className="h-8 px-3 rounded-full border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1">
                <Store className="w-3.5 h-3.5" />{' '}{t('Shop')}
              </Link>
            )}
          </div>
          <div className="mt-4 flex items-center gap-2">
            <p className="text-lg font-bold text-slate-900" data-testid="purchase-headline">{purchaseStatus(order, t)}</p>
          </div>
          {order.status === 'pending' && (
            <p className="text-xs text-slate-500">{home ? t('The seller will accept your order soon.') : t('The shop will accept your order soon.')}</p>
          )}
          {verified && VERIFIED[verified.verified_via] && (
            <p data-testid="purchase-verified" className="mt-1 text-xs font-semibold flex items-center gap-1 text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {t(VERIFIED[verified.verified_via])} · {when(verified.verified_at, locale)}
            </p>
          )}
          <Timeline order={order} />
        </section>

        {homeOrder && <PackingPhotoCard order={order} />}
        {homeOrder && order.status !== 'completed' && order.status !== 'cancelled' && (
          <HandoverCard order={order} onHandedOver={reload} />
        )}
        {home && order.fulfilment && <HowYouGetIt order={order} />}
        {!home && order.table_name && (
          <Card title={t('Table')}><p className="text-sm text-slate-700">{order.table_name}</p></Card>
        )}

        <Card title={t('Items')} testId="purchase-items">
          <ul className="space-y-1.5">
            {items.map((i, idx) => (
              <li key={idx} className="flex gap-3 text-sm">
                <span className="text-slate-500 w-7 flex-shrink-0">{Number(i.quantity) || 1}×</span>
                <span className="flex-1 min-w-0 text-slate-800">
                  {itemName(i, t)}{i.variant ? <span className="text-slate-500"> ({i.variant})</span> : null}
                  {i.notes ? <span className="block text-xs text-slate-500">{i.notes}</span> : null}
                </span>
                <span className="text-slate-700 whitespace-nowrap">{formatPrice((Number(i.price) || 0) * (Number(i.quantity) || 1), order.currency)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 pt-3 border-t border-slate-100 space-y-1 text-sm">
            {fee > 0 && (
              <div className="flex justify-between text-slate-600"><span>{t('Delivery')}</span><span>{formatPrice(fee, order.currency)}</span></div>
            )}
            <div className="flex justify-between items-center font-bold text-slate-900">
              <span>
                {t('Total')}{' '}
                <span className={`text-xs font-semibold ${order.payment_status === 'paid' ? 'text-emerald-600' : order.status === 'cancelled' ? 'text-slate-400' : 'text-amber-700'}`}>
                  · {order.payment_status === 'paid' ? t('Paid') : t('Not paid yet')}
                </span>
              </span>
              <span>{formatPrice(order.total_amount, order.currency)}</span>
            </div>
          </div>
          {unpaid(order) && order.payment_qr_url && (
            showQr ? (
              <div className="mt-3 text-center">
                <img src={order.payment_qr_url} alt={t('The seller’s payment QR')} className="w-48 h-48 object-contain mx-auto bg-white rounded-xl border border-slate-200 p-2" />
                {order.payment_qr_label && <p className="mt-1 text-xs text-slate-500">{order.payment_qr_label}</p>}
              </div>
            ) : (
              <button type="button" onClick={() => setShowQr(true)} data-testid="purchase-show-qr" className="mt-3 text-sm font-semibold" style={{ color: BRAND_COLOR }}>
                {t('Show the seller’s payment QR')}
              </button>
            )
          )}
        </Card>

        {done && (
          <OrderRateRow order={order} rating={rating} onPick={(n) => setRateStars(n)} accent={BRAND_COLOR} t={t} />
        )}
        {done && rating?.note && (
          <section className="mt-2 bg-white rounded-2xl border border-slate-100 p-4" data-testid="purchase-my-comment">
            <p className="text-sm text-slate-700 break-words">“{rating.note}”</p>
            <p className="mt-1 text-xs text-slate-500">
              {rating.note_state === 'removed' ? t('Removed by Sellio after a review.')
                : !rating.note_public ? t('Only the seller sees it.')
                  : rating.note_state === 'reported' ? t('Hidden while Sellio looks at a report.')
                    : order.shop_name ? t('Shown on {shop}’s page.', { shop: order.shop_name }) : t('Shown on the shop’s page.')}
            </p>
            <button type="button" onClick={removeComment} disabled={removing} data-testid="purchase-remove-comment" className="mt-2 text-xs font-semibold text-rose-600 inline-flex items-center gap-1">
              {removing && <Loader2 className="w-3 h-3 animate-spin" />}{' '}{t('Remove my comment')}
            </button>
          </section>
        )}

        <div className="mt-3 space-y-2">
          {chatProduct && (
            <button type="button" onClick={openChat} disabled={opening} data-testid="purchase-chat" className="w-full h-11 rounded-full bg-white border border-slate-200 text-sm font-semibold text-slate-800 inline-flex items-center justify-center gap-2">
              {opening ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageCircle className="w-4 h-4" />}{' '}{t('Chat with the seller')}
            </button>
          )}
          {order.can_cancel && order.status === 'pending' && (
            confirmCancel ? (
              <div ref={confirmRef} className="bg-white rounded-2xl border border-rose-100 p-4" data-testid="purchase-cancel-confirm">
                <p className="text-sm font-semibold text-slate-900">{t('Cancel this order?')}</p>
                <p className="mt-0.5 text-xs text-slate-500">{t('The seller hasn’t accepted it yet. They’ll be told it’s cancelled.')}</p>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => setConfirmCancel(false)} disabled={cancelling} className="flex-1 h-10 rounded-full border border-slate-200 text-sm font-semibold text-slate-700">{t('Keep order')}</button>
                  <button type="button" onClick={cancel} disabled={cancelling} data-testid="purchase-cancel-yes" className="flex-1 h-10 rounded-full bg-rose-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5">
                    {cancelling && <Loader2 className="w-4 h-4 animate-spin" />}{' '}{t('Yes, cancel')}
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmCancel(true)} data-testid="purchase-cancel" className="w-full h-11 rounded-full text-sm font-semibold text-rose-600 hover:bg-rose-50">
                {t('Cancel order')}
              </button>
            )
          )}
          {order.shop_slug && (
            <Link to={storeUrl(order.shop_slug)} className="w-full h-11 rounded-full text-sm font-semibold text-slate-600 inline-flex items-center justify-center gap-1 hover:bg-slate-100">
              {order.shop_name ? t('Visit {shop}', { shop: order.shop_name }) : t('Visit the shop')} <ChevronRight className="w-4 h-4" />
            </Link>
          )}
        </div>
      </main>
      <ExploreTabBar active="me" />

      <RateOrderSheet
        open={!!rateStars}
        onClose={() => setRateStars(null)}
        order={order}
        shopName={order.shop_name || t('the shop')}
        t={t}
        initialStars={rateStars || 0}
        existing={rating}
        signedIn
        returnPath={`/explore/purchases/${encodeURIComponent(order.id)}`}
        accent={BRAND_COLOR}
        onRated={(saved) => {
          setRating({ stars: saved.stars, note: saved.note, can_change: true, note_public: !!saved.note_public, note_state: saved.note_state || 'visible' });
          setRateStars(null);
          toast.success(t('Thanks for rating!'));
        }}
      />
    </div>
  );
}
