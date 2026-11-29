import React from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useChatUnread } from '@/lib/chat';
import { useAppText } from '@/lib/appText';
import { HEADER_ICON_BUTTON, HEADER_ICON_BADGE } from '@/components/ui-custom/headerIcons';

// Workspace header, next to the bell: the shop's chats with buyers, and how many are waiting.
export default function ChatHeaderButton({ tenantId }) {
  const { t } = useAppText();
  const unread = useChatUnread(!!tenantId);
  const count = Number(unread.by_tenant?.[tenantId]) || 0;
  return (
    <Button asChild variant="ghost" size="icon" className={HEADER_ICON_BUTTON}>
      <Link to="/Chats" aria-label={count ? t('Chats, {count} waiting', { count }) : t('Chats')} title={t('Chats')}>
        <MessageCircle />
        {count > 0 && (
          <span className={HEADER_ICON_BADGE}>
            {count > 9 ? '9+' : count}
          </span>
        )}
      </Link>
    </Button>
  );
}
