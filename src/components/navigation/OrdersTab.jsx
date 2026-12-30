import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ClipboardList } from 'lucide-react';
import { createPageUrl } from '@/utils';
import { getSupabase } from '@/lib/supabaseClient';
import { useTenant } from '@/components/tenant/TenantContext';
import { useAppText } from '@/lib/appText';
import { useOrdersSpace } from '@/lib/ordersTabSpace';
import { cn } from '@/lib/utils';

// A business's Orders, always at hand (Alvin, 30 Nov 2026: Chat takes Orders' place in the bottom
// bar, so a business's bar is the same as a home seller's, and Orders becomes a tab on the right
// edge of the screen, "draggable so merchants can move it freely vertically but not touching on the
// bottom navigation"). It shows wherever the business's bottom bar does, with the count of new
// orders (waiting to be accepted), and steps aside where it would be in the way: on Orders itself,
// the Counter and the kitchen screen, and while products are being selected (Products' select bar
// and Delete bar take the top and the bottom; Products marks the page with data-selecting). Staff
// who can't see orders don't get it. New orders ring only on Orders and the kitchen screen, as before
// (Alvin: not at the Counter, where a waiter is taking orders).
// Dragged up or down it stays between the page's header and the bottom bar, and this phone
// remembers where (as a share of that space, so it fits any screen). If it gets in the way of
// Android's swipe-from-the-edge Back, the fallback Alvin chose is a pill at the bottom right.
// Its words are white, or dark on a light shop colour (Alvin, 1 Dec 2026; --color-on-primary).
// On Sellio's Home the right edge has the map's and the game's own buttons, so Home says where there is room
// (lib/ordersTabSpace.js).

const HIDDEN_ON = ['/orders', '/counter', '/kitchendisplay'];
const PLACE_KEY = 'sellio.ordersTab.place'; // 0 (just under the header) … 1 (just above the bar)
const START = 0.62;
const GAP = 12; // px kept clear of the header and the bottom bar
const MOVED = 6; // px of movement before a press is a drag, not a tap

function storedPlace() {
  try {
    const raw = localStorage.getItem(PLACE_KEY);
    const value = Number(raw);
    return raw !== null && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : START;
  } catch { return START; }
}

// The free space for the tab: below the lowest header on screen, above the bottom bar.
function freeSpace(height) {
  const headers = [...document.querySelectorAll('[data-app-header], [data-testid="explore-header"]')]
    .map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0 && r.top < 1);
  const top = Math.max(0, ...headers.map((r) => r.bottom)) + GAP;
  const bar = [...document.querySelectorAll('nav[data-tour="bottom-nav"]')].map((el) => el.getBoundingClientRect()).find((r) => r.height > 0);
  const bottom = (bar ? bar.top : window.innerHeight) - GAP - height;
  return { top, bottom: Math.max(top, bottom) };
}

// New orders (waiting to be accepted): read again whenever one of the shop's orders changes, when
// the app comes back to the front, and every 30 seconds should the live updates drop.
export function useNewOrderCount(tenantId, enabled = true) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!tenantId || !enabled) return undefined;
    let cancelled = false;
    let client;
    let channel;
    const load = async () => {
      try {
        const supabase = await getSupabase();
        const { count: n, error } = await supabase.from('orders').select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenantId).eq('status', 'pending').eq('is_deleted', false);
        if (error) throw error;
        if (!cancelled) setCount(Number(n) || 0);
      } catch { /* the tab stays, without a count */ }
    };
    load();
    getSupabase().then((sc) => {
      if (cancelled) return;
      client = sc;
      channel = sc.channel(`orders-tab-${tenantId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `tenant_id=eq.${tenantId}` }, () => load())
        .subscribe();
    }).catch(() => {});
    const timer = setInterval(load, 30000);
    const onShow = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onShow);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
      if (client && channel) client.removeChannel(channel);
    };
  }, [tenantId, enabled]);
  return count;
}

// pulse: the getting-started tour still has Orders to visit (it was the Orders tab's).
export default function OrdersTab({ hideFrom = 'lg', pulse = false }) {
  const { t } = useAppText();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { tenantId, hasPermission } = useTenant();
  const allowed = !!tenantId && hasPermission('orders.view');
  const hidden = HIDDEN_ON.some((path) => pathname.toLowerCase().startsWith(path));
  const count = useNewOrderCount(tenantId, allowed && !hidden);
  const ref = useRef(null);
  const press = useRef(null); // { pointerId, startY, startTop, moved }
  const [place, setPlace] = useState(storedPlace);
  const [top, setTop] = useState(null);
  const space = useOrdersSpace();
  const free = useCallback((height) => (space && space !== 'none' ? { top: space.top, bottom: Math.max(space.top, space.bottom - height) } : freeSpace(height)), [space]);
  const noRoom = space === 'none' || (!!space && space.bottom - space.top < 60), onLeft = !!space?.left;

  // Where the stored place puts it on this screen, now and whenever the screen changes size.
  const settle = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const { top: min, bottom: max } = free(el.offsetHeight);
    setTop(min + (max - min) * place);
  }, [place, free]);
  useLayoutEffect(() => { settle(); }, [settle, pathname, allowed, hidden]);
  useEffect(() => {
    window.addEventListener('resize', settle);
    return () => window.removeEventListener('resize', settle);
  }, [settle]);

  if (!allowed || hidden) return null;

  const open = () => navigate(createPageUrl('Orders'));
  const onPointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    press.current = { pointerId: event.pointerId, startY: event.clientY, startTop: top ?? event.currentTarget.getBoundingClientRect().top, moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event) => {
    const p = press.current;
    if (!p || p.pointerId !== event.pointerId) return;
    const dy = event.clientY - p.startY;
    if (!p.moved && Math.abs(dy) < MOVED) return;
    p.moved = true;
    event.currentTarget.style.transition = 'none';
    const { top: min, bottom: max } = free(ref.current.offsetHeight);
    setTop(Math.min(max, Math.max(min, p.startTop + dy)));
  };
  const onPointerUp = (event) => {
    const p = press.current;
    press.current = null;
    if (!p || p.pointerId !== event.pointerId) return;
    event.currentTarget.style.transition = '';
    if (!p.moved) { open(); return; }
    const { top: min, bottom: max } = free(ref.current.offsetHeight);
    const next = max > min ? (Math.min(max, Math.max(min, top)) - min) / (max - min) : 0;
    setPlace(next);
    try { localStorage.setItem(PLACE_KEY, String(Math.round(next * 1000) / 1000)); } catch { /* storage unavailable */ }
  };

  const shown = count > 99 ? '99+' : String(count);
  return (
    <a
      ref={ref}
      href={createPageUrl('Orders')}
      onClick={(event) => event.preventDefault()}
      // A link drags (as a link) with a mouse and opens a menu when pressed and held: neither here,
      // so a press can always become a drag of the tab.
      draggable={false}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { press.current = null; }}
      aria-label={count ? t('Orders, {count} new', { count }) : t('Orders')}
      data-testid="orders-tab"
      data-tour="orders-tab"
      className={cn(hideFrom === 'md' ? 'md:hidden' : 'lg:hidden', 'sellio-orders-tab fixed z-30 w-14 pt-3 pb-2.5 flex flex-col items-center gap-1 shadow-lg select-none touch-none', onLeft ? 'left-0 rounded-r-2xl' : 'right-0 rounded-l-2xl')}
      style={{ top: top ?? `${START * 100}%`, visibility: top == null || noRoom ? 'hidden' : undefined, WebkitTouchCallout: 'none', color: 'rgb(var(--color-on-primary, 255 255 255))', background: 'var(--color-primary-gradient, linear-gradient(135deg, #3b82f6 0%, #9333ea 100%))' }}
    >
      <ClipboardList className="w-6 h-6" aria-hidden="true" />
      <span className="text-[11px] font-semibold leading-none">{t('Orders')}</span>
      {count > 0 ? (
        <span className={cn(onLeft ? '-right-2' : '-left-2', 'absolute -top-2 min-w-[22px] h-[22px] px-1.5 rounded-full bg-red-600 text-white text-xs font-bold leading-[22px] text-center ring-2 ring-white')}>{shown}</span>
      ) : pulse ? (
        <span className="absolute -top-1 -left-1 flex h-3 w-3" aria-hidden="true">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75" style={{ background: 'rgb(var(--color-on-primary, 255 255 255))' }} />
          <span className="relative inline-flex rounded-full h-3 w-3 ring-2 ring-[rgb(var(--color-primary,59_130_246))]" style={{ background: 'rgb(var(--color-on-primary, 255 255 255))' }} />
        </span>
      ) : null}
    </a>
  );
}
