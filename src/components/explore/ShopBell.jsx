import React from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { useAppUser } from '@/lib/AppUserContext';
import { useChatUnread } from '@/lib/chat';
import { useBusinessBar } from '@/components/navigation/MerchantTabBar';
import NotificationBell from '@/components/notifications/NotificationBell';
import { useAppText } from '@/lib/appText';
import { HEADER_ICON_BUTTON, HEADER_ICON_BADGE, HEADER_ICON_GROUP } from '@/components/ui-custom/headerIcons';

// The notification bell on Explore's tabs, for anyone logged in: a shop's orders, chats
// and ratings (the same bell as My shop), and a buyer's news about their purchases.
// A business has no Chat tab in its bar, so its chats (buying and selling) sit next to
// the bell here; a home seller's are in the bar. withChat: false on the Chats page itself.
export default function ShopBell({ withChat = true }) {
  const { appUser } = useAppUser() || {};
  const hasShop = !!appUser?.tenant_id;
  const business = useBusinessBar(hasShop);
  if (!appUser) return null;
  return (
    <div className={HEADER_ICON_GROUP}>
      {withChat && business && <ChatsButton />}
      <NotificationBell />
    </div>
  );
}

function ChatsButton() {
  const { t } = useAppText('explore');
  const unread = useChatUnread(true);
  const count = (Number(unread.buying) || 0) + (Number(unread.selling) || 0);
  return (
    <Link
      to="/explore/chats"
      aria-label={count ? t('Chats, {count} unread', { count }) : t('Chats')}
      title={t('Chats')}
      className={HEADER_ICON_BUTTON}
    >
      <MessageCircle />
      {count > 0 && (
        <span className={HEADER_ICON_BADGE}>
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}
