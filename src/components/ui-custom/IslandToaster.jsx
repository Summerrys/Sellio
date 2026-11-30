import React from 'react';
import { Toaster } from 'sonner';
import { useAppText } from '@/lib/appText';
import { ToastBadge, TOAST_TICK, TOAST_MARK, TOAST_INFO } from './ToastParts';

// Sellio's toasts (Alvin, 30 Nov 2026: "Let's go with Island style"): a dark pill that drops from
// the top of the screen, under the status bar. Up there it never covers the bottom bar, the Sell
// button, the Orders tab or the Counter's checkout, and the phone's keyboard never hides it. With
// an action (Try again, View cart) it opens into a card, the action under the words. Swipe it up
// or tap × to close it. Every toast in the app takes this look (index.css, .sellio-toast): the
// calls stay as they are (toast.success, toast.error, …).

const ICONS = {
  success: <ToastBadge kind="success">{TOAST_TICK}</ToastBadge>,
  error: <ToastBadge kind="error">{TOAST_MARK}</ToastBadge>,
  warning: <ToastBadge kind="warning">{TOAST_MARK}</ToastBadge>,
  info: <ToastBadge kind="info">{TOAST_INFO}</ToastBadge>,
  loading: <ToastBadge kind="loading"><span className="sellio-toast-spinner" /></ToastBadge>,
};

export default function IslandToaster() {
  const { t } = useAppText();
  return (
    <Toaster
      position="top-center"
      className="sellio-toaster"
      offset={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      // left and right 0: the toasts are centred on the screen itself (each is as wide as its words)
      mobileOffset={{ top: 'calc(env(safe-area-inset-top, 0px) + 10px)', left: 0, right: 0 }}
      gap={8}
      closeButton
      icons={ICONS}
      containerAriaLabel={t('Notifications')}
      toastOptions={{ unstyled: true, closeButtonAriaLabel: t('Close'), classNames: { toast: 'sellio-toast' } }}
    />
  );
}
