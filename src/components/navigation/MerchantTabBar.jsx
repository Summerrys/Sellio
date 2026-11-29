import React, { useEffect } from 'react';
import { House, ShoppingBag, MessageCircle, CircleUserRound, Monitor } from 'lucide-react';
import { createPageUrl } from '@/utils';
import { useTenant } from '@/components/tenant/TenantContext';
import { itemWords } from '@/lib/planFeatures';
import { isShopTenant } from '@/lib/shopSelling';
import { useChatUnread } from '@/lib/chat';
import BottomTabBar, { TAB_LOGO } from './BottomTabBar';
import OrdersTab from './OrdersTab';
import { useAppText } from '@/lib/appText';

// A business's phone bottom bar, the same on its workspace pages and on Explore:
// Home (the Sellio logo: Explore) · Products · Counter · Chat · Me — laid out as a home seller's
// Home · Listings · Sell · Chat · Me, so moving up from a free shop changes nothing (Alvin,
// 30 Nov 2026). Orders is the tab on the right edge of the screen (OrdersTab). Everyone on the
// team sees all five; the Counter page tells staff without Counter access that they don't have
// it (as other pages do). The Dashboard opens from "My shop" (Explore's header and Me), Settings
// from Me. An owner's Chat is Explore's (as a buyer and as the shop); a staff login's, the shop's.
//   active: 'home' | 'Products' | 'Counter' | 'chats' | 'me' (or null)
//   rocket: Explore is on screen (its logo turns into a rocket back to the top, scrolled down)
//   onTab(key, isActive): runs on every tab (the workspace keeps each tab's scroll)
//   homeClick / meClick: Explore's own Home and Me steps (Back returns to Home)
//   staff / onStaffMe: a staff login has no Explore, so its Home is the Dashboard and its
//   Me opens the menu (its pages, profile and sign out)
export default function MerchantTabBar({ active = null, onTab, homeClick, meClick, chatClick, rocket = false, hideFrom = 'lg', bottomInset, zIndex = 'z-30', staff = false, onStaffMe }) {
  const { t } = useAppText();
  const { user, tenant, tenantId, isOwner } = useTenant();
  // Chat's count: an owner's chats as a buyer and as the shop (Explore's Chat); staff, the shop's.
  const unread = useChatUnread(true);
  const chatCount = staff ? (Number(unread.by_tenant?.[tenantId]) || 0) : (Number(unread.buying) || 0) + (Number(unread.selling) || 0);
  // The getting-started tour: each page still to visit pulses (Settings is under Me).
  const tour = user?.tour_progress || {};
  const tourActive = isOwner && !user?.has_seen_tour && !!tour.dashboard;

  const tab = (key, label, icon, to, { click, pulse } = {}) => ({
    key,
    label,
    icon,
    to,
    active: active === key,
    pulse: !!pulse,
    onClick: (event) => {
      click?.(event);
      onTab?.(key, active === key);
    },
  });

  const center = {
    to: createPageUrl('Counter'),
    onClick: () => onTab?.('Counter', active === 'Counter'),
    label: t('Counter'),
    icon: Monitor,
    iconClassName: 'w-8 h-8',
    ariaLabel: t('Counter — take orders'),
    dataTour: 'counter-shortcut',
    active: active === 'Counter',
  };

  return (
    <>
      <BottomTabBar
        hideFrom={hideFrom}
        zIndex={zIndex}
        bottomInset={bottomInset}
        center={center}
        tabs={[
          { ...(staff
            ? tab('home', t('Home'), House, createPageUrl('Dashboard'))
            : tab('home', t('Home'), House, '/explore', { click: homeClick })), logo: TAB_LOGO, rocket: rocket && !staff },
          tab('Products', itemWords(tenant?.seller_type, t).Products, ShoppingBag, createPageUrl('Products'), { pulse: tourActive && !tour.products }),
          { ...tab('chats', t('Chat'), MessageCircle, staff ? createPageUrl('Chats') : '/explore/chats', { click: chatClick }), badge: chatCount },
          staff
            ? tab('me', t('Me'), CircleUserRound, createPageUrl('Dashboard'), { click: (event) => { event.preventDefault(); onStaffMe?.(); } })
            : tab('me', t('Me'), CircleUserRound, '/explore/me', { click: meClick, pulse: tourActive && !tour.settings }),
        ]}
      />
      <OrdersTab hideFrom={hideFrom} pulse={tourActive && !tour.orders} />
    </>
  );
}

// Explore shows a business's bar to its owner and staff. Until the store has loaded, the
// bar this phone showed last time stands in, so a business doesn't see the shop bar flash.
const LAST_BAR = 'sellio_business_bar';
export function useBusinessBar(hasShop) {
  const { tenant } = useTenant();
  const known = tenant ? !isShopTenant(tenant) : null;
  useEffect(() => {
    if (known === null) return;
    try { localStorage.setItem(LAST_BAR, known ? '1' : '0'); } catch { /* storage unavailable */ }
  }, [known]);
  if (!hasShop) return false;
  if (known !== null) return known;
  try { return localStorage.getItem(LAST_BAR) === '1'; } catch { return false; }
}
