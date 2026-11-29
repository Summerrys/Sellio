import React from 'react';
import { useAppUser } from '@/lib/AppUserContext';
import NotificationBell from '@/components/notifications/NotificationBell';
import { HEADER_ICON_GROUP } from '@/components/ui-custom/headerIcons';

// The notification bell on Explore's tabs, for anyone logged in: a shop's orders, chats
// and ratings (the same bell as My shop), and a buyer's news about their purchases.
// Chats are in the bottom bar for everyone, a business too (Alvin, 30 Nov 2026), so there's
// no chat button beside the bell any more.
export default function ShopBell() {
  const { appUser } = useAppUser() || {};
  if (!appUser) return null;
  return (
    <div className={HEADER_ICON_GROUP}>
      <NotificationBell />
    </div>
  );
}
