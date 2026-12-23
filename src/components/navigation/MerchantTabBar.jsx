import React, { useEffect } from 'react';
import { House, ShoppingBag, MessageCircle, CircleUserRound, ClipboardList, Monitor, Package } from 'lucide-react';
import { createPageUrl } from '@/utils';
import { useTenant } from '@/components/tenant/TenantContext';
import { itemWords } from '@/lib/planFeatures';
import { isShopTenant } from '@/lib/shopSelling';
import { useChatUnread } from '@/lib/chat';
import BottomTabBar from './BottomTabBar';
import OrdersTab, { useNewOrderCount } from './OrdersTab';
import { useAppText } from '@/lib/appText';

// A business's phone bottom bar, the same on its workspace pages and on Explore:
// Home (Explore) · Products · Counter · Chat · Me — laid out as a home seller's
// Home · Listings · Sell · Chat · Me, so moving up from a free shop changes nothing (Alvin,
// 30 Nov 2026). Orders is the tab on the right edge of the screen (OrdersTab). Everyone on the
// team sees all five; the Counter page tells staff without Counter access that they don't have
// it (as other pages do). The Dashboard opens from "My shop" (Explore's header and Me), Settings
// from Me. An owner's Chat is Explore's (as a buyer and as the shop); a staff login's, the shop's,
// if its role has Chat with Buyers (User Management → Roles; Alvin, 23 Dec 2026). If not, Orders
// takes the tab's place, and the tab on the edge goes (Inventory, for a role without Orders).
//   active: 'home' | 'Products' | 'Counter' | 'chats' | 'Orders' | 'Inventory' | 'me' (or null)
//   rocket: Explore is on screen (Home turns into a rocket back to the top, scrolled down)
//   onTab(key, isActive): runs on every tab (the workspace keeps each tab's scroll)
//   homeClick / meClick: Explore's own Home and Me steps (Back returns to Home)
//   staff / onStaffMe: a staff login has no Explore, so its Home is the Dashboard and its
//   Me opens the menu (its pages, profile and sign out)
export default function MerchantTabBar({ active = null, onTab, homeClick, meClick, chatClick, rocket = false, hideFrom = 'lg', bottomInset, zIndex = 'z-30', staff = false, onStaffMe }) {
  const { t } = useAppText();
  const { user, tenant, tenantId, isOwner, hasPermission } = useTenant();
  const noChats = staff && !hasPermission('chats.view');
  const inventoryInstead = noChats && !hasPermission('orders.view') && hasPermission('inventory.view');
  const newOrders = useNewOrderCount(tenantId, noChats && !inventoryInstead);
  // Chat's count: an owner's chats as a buyer and as the shop (Explore's Chat); staff, the shop's.
  const unread = useChatUnread(!noChats);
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
            : tab('home', t('Home'), House, '/explore', { click: homeClick })), rocket: rocket && !staff },
          tab('Products', itemWords(tenant?.seller_type, t).Products, ShoppingBag, createPageUrl('Products'), { pulse: tourActive && !tour.products }),
          inventoryInstead ? tab('Inventory', t('Inventory'), Package, createPageUrl('Inventory'))
            : noChats ? { ...tab('Orders', t('Orders'), ClipboardList, createPageUrl('Orders')), badge: newOrders }
            : { ...tab('chats', t('Chat'), MessageCircle, staff ? createPageUrl('Chats') : '/explore/chats', { click: chatClick }), badge: chatCount },
          staff
            ? tab('me', t('Me'), CircleUserRound, createPageUrl('Dashboard'), { click: (event) => { event.preventDefault(); onStaffMe?.(); } })
            : tab('me', t('Me'), CircleUserRound, '/explore/me', { click: meClick, pulse: tourActive && !tour.settings }),
        ]}
      />
      {!noChats && <OrdersTab hideFrom={hideFrom} pulse={tourActive && !tour.orders} />}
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
