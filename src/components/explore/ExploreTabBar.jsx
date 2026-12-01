import React, { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { House, LayoutGrid, MessageCircle, CircleUserRound } from 'lucide-react';
import { useAppUser } from '@/lib/AppUserContext';
import { useChatUnread } from '@/lib/chat';
import { useSell } from '@/lib/sell';
import { useAppText } from '@/lib/appText';
import BottomTabBar from '@/components/navigation/BottomTabBar';
import MerchantTabBar, { useBusinessBar } from '@/components/navigation/MerchantTabBar';
import { BOTTOM_INSET } from './shared';

// Explore's bottom bar on phones: Home · Listings · Sell · Chat · Me — the same bar
// (and look) a free shop has in its workspace. A business sees its own workspace bar
// (Home · Products · Counter · Orders · Me) here too. Wider screens keep the header
// links and the Sell button.

// Room to leave at the bottom of a page that shows the bar (phones only).
export const TAB_BAR_SPACE = `calc(80px + ${BOTTOM_INSET})`;

// Back works like other shopping apps: the other tabs sit one step above Home, so
// Back from any of them returns to Home (where it was left), and Back on Home leaves.
let homeIndex = null;
export function markExploreHome() {
  homeIndex = window.history.state?.idx ?? null;
}

// Each tab's own page, and where in history it was last shown. Tapping a tab on one of its other
// pages (My likes, My purchases, Refer & earn… under Me) goes back to the tab's page (Alvin,
// 2 Dec 2026: Me on My likes did nothing); tapping it on its own page goes back to the top.
const TAB_PAGES = { home: '/explore', listings: '/explore/listings', chats: '/explore/chats', me: '/explore/me' };
const tabIndex = {};

export default function ExploreTabBar({ active }) {
  const { t } = useAppText('explore');
  const navigate = useNavigate();
  const { appUser } = useAppUser() || {};
  const hasShop = !!appUser?.tenant_id;
  // A business (its owner and staff) keeps its own bar here: Home · Products · Counter · Orders · Me.
  const business = useBusinessBar(hasShop);
  const unread = useChatUnread(!!appUser && !business);
  const chatCount = (Number(unread.buying) || 0) + (Number(unread.selling) || 0);
  const { openSell } = useSell();
  const { pathname } = useLocation();

  useEffect(() => {
    const idx = window.history.state?.idx ?? null;
    if (idx == null) return;
    // A tab's page at this place in history or after it is gone (replaced, or ahead and about
    // to be dropped), unless this is it
    for (const key of Object.keys(tabIndex)) {
      if (pathname !== TAB_PAGES[key] && idx <= tabIndex[key]) delete tabIndex[key];
    }
    if (active && pathname === TAB_PAGES[active]) tabIndex[active] = idx;
  }, [active, pathname]);

  const open = (key, to) => (event) => {
    event.preventDefault();
    if (key === active) {
      if (pathname === to) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      // On another of the tab's pages: back to the tab's page where it was in history (so the
      // phone's Back from it still goes Home), or in this page's place if it isn't there
      const idx = window.history.state?.idx ?? 0;
      const at = tabIndex[key];
      if (at != null && at < idx) navigate(at - idx);
      else navigate(to, { replace: true });
      return;
    }
    const idx = window.history.state?.idx ?? 0;
    if (key === 'home') {
      if (homeIndex != null && idx === homeIndex + 1) navigate(-1);
      else navigate(to, { replace: true });
      return;
    }
    navigate(to, { replace: active !== 'home' });
  };
  const tab = (key, label, icon, to, extra = {}) => ({ key, label, icon, to, active: key === active, onClick: open(key, to), ...extra });

  if (business) {
    return (
      <MerchantTabBar
        rocket={active === 'home'}
        active={active === 'home' || active === 'me' || active === 'chats' ? active : null}
        homeClick={open('home', '/explore')}
        meClick={open('me', '/explore/me')}
        chatClick={open('chats', '/explore/chats')}
        hideFrom="md"
        zIndex="z-40"
        bottomInset={BOTTOM_INSET}
      />
    );
  }

  return (
    <BottomTabBar
      hideFrom="md"
      zIndex="z-40"
      bottomInset={BOTTOM_INSET}
      sell={hasShop ? { to: '/explore/listings?new=1', onClick: (event) => { event.preventDefault(); openSell(); } } : { to: '/join' }}
      tabs={[
        tab('home', t('Home'), House, '/explore', { rocket: active === 'home' }),
        tab('listings', t('Listings'), LayoutGrid, '/explore/listings'),
        tab('chats', t('Chat'), MessageCircle, '/explore/chats', { badge: chatCount }),
        tab('me', t('Me'), CircleUserRound, '/explore/me'),
      ]}
    />
  );
}
