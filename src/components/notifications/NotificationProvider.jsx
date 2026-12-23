import React, { createContext, useContext, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import db from '@/lib/db';
import { getSupabase } from '@/lib/supabaseClient';
import { useTenant } from '@/components/tenant/TenantContext';
import { toast } from 'sonner';
import { useAppText } from '@/lib/appText';

const NotificationContext = createContext();

// The chat with this id is open and on screen: full screen (/explore/chats/<id>), or beside the
// list on a computer (?c=<id> on Explore's Chat, its Archived chats, or a staff login's /Chats).
export function chatOnScreen(conversationId, browser = window) {
  if (!conversationId || browser.document.visibilityState !== 'visible') return false;
  const { pathname, search } = browser.location;
  let path = pathname;
  try { path = decodeURIComponent(pathname); } catch { /* keep it as it is */ }
  if (path === `/explore/chats/${conversationId}`) return true;
  return /^\/(chats|explore\/chats(\/archived)?)\/?$/i.test(pathname) && new URLSearchParams(search).get('c') === conversationId;
}

export function NotificationProvider({ children }) {
  const { t } = useAppText();
  const queryClient = useQueryClient();
  // Only for a real sign-in (the Supabase session, looked up by TenantProvider).
  // The saved profile cookie outlives some sign-outs, and a signed-out visitor
  // can't read notifications: the login page showed "permission denied for
  // table notifications" after a pull to refresh.
  const { user } = useTenant();
  const email = user?.email || null;
  const audioRef = useRef(null);

  // Fetch notifications
  const { data: notifications = [] } = useQuery({
    queryKey: ['notifications', email],
    queryFn: async () => {
      if (!email) return [];
      // The session can also end while a page is open (signed out elsewhere).
      const supabase = await getSupabase();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return [];
      return db.entities.Notification.filter(
        { user_email: email },
        '-created_date',
        50
      );
    },
    enabled: !!email,
    refetchInterval: 30000, // Backup polling every 30s
  });

  // Real-time subscription
  useEffect(() => {
    if (!email) return;

    let cancelled = false;
    let unsubscribeFn;
    db.entities.Notification.subscribe((event) => {
      if (event.data?.user_email !== email) return;
      // Marked read elsewhere too (reading a chat marks its alerts read): keep the bell's count right.
      if (event.type === 'update') {
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
        return;
      }
      if (event.type !== 'create') return;
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      // A new message in the chat that's open on screen: the chat shows it already.
      if (event.data.type === 'chat_message' && chatOnScreen(event.data.data?.conversation_id)) return;
      toast.info(event.data.title, {
        description: event.data.message,
        duration: 5000,
      });
      if (event.data.priority === 'high' || event.data.priority === 'critical') {
        playNotificationSound();
      }
    }).then(fn => { if (cancelled) fn(); else unsubscribeFn = fn; });

    return () => { cancelled = true; if (unsubscribeFn) unsubscribeFn(); };
  }, [email, queryClient]);

  const playNotificationSound = () => {
    if (audioRef.current) {
      audioRef.current.play().catch(e => console.log('Audio play failed:', e));
    }
  };

  const markAsReadMutation = useMutation({
    mutationFn: async (notificationId) => {
      return db.entities.Notification.update(notificationId, {
        is_read: true,
        read_at: new Date().toISOString(),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllAsReadMutation = useMutation({
    mutationFn: async () => {
      const unreadNotifications = notifications.filter(n => !n.is_read);
      return Promise.all(
        unreadNotifications.map(n =>
          db.entities.Notification.update(n.id, {
            is_read: true,
            read_at: new Date().toISOString(),
          })
        )
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      toast.success(t('All notifications marked as read'));
    },
  });

  const unreadCount = notifications.filter(n => !n.is_read).length;

  const value = {
    notifications,
    unreadCount,
    markAsRead: (id) => markAsReadMutation.mutate(id),
    markAllAsRead: () => markAllAsReadMutation.mutate(),
    playSound: playNotificationSound,
  };

  return (
    <NotificationContext.Provider value={value}>
      {children}
      <audio ref={audioRef} src="data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmwhBTGH0fPTgjMGHm7A7+OZSBQMS6Ln77BcGwU+ltTy0H4qBSh+zPDajzoJE1yy6+SfUBMJS6Lg8rllIQU2j9Ty0oIuBSV4yPDbki4HGWu/7OKXRxILT6jk8bJeHQU7mtXx0H8pBCuCzvDakTsJElyw6+GdTxkKSZ7h8rllHwU2kdPx1IIvBSp4yO/bkz0KFl2w6+KdUhIMT6fn8LRfHQU7nNXy0IAqBS2Bze/aj0IJEV6w6+SfVBUJSaDg8bViIAU3kdTy1IQxBSh4x+/ckT4KFl6x6+KeUhMLUanl8bNgHgVEnNTy0H8pBSt/yPDbkDwJFF+x6uKeTBYKSaHg8bllIAU5k9Tx1IMyBSh5ye/dlEEKFGCy6uOfUhQMUavm8bRiHwVFntXx0H4pBSh/ye7ckUILFWGz6+OgVBYLS6Ph8r" />
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within NotificationProvider');
  }
  return context;
}