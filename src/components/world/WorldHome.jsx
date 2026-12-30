import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Store } from 'lucide-react';
import { getSupabase } from '@/lib/supabaseClient';
import { useAppUser } from '@/lib/AppUserContext';
import { useAppText } from '@/lib/appText';
import { isNativeApp } from '@/lib/nativeApp';
import { holdLaunch, launchOver } from '@/lib/appLaunch';
import { applyPageMeta, hasEdgeHead, SITE } from '@/lib/pageMeta';
import ExploreTabBar, { markExploreHome } from '@/components/explore/ExploreTabBar';
import ShopBell from '@/components/explore/ShopBell';
import { ExploreDesktopTabs, HeaderActions, HeaderRow, LOGO_URL } from '@/components/explore/shared';
import WorldGame from '@/world/WorldGame';
import { createSupabaseBackend } from '@/world/api';
import WorldBrowse, { WorldCountry, useBrowseKinds, useExploreCountry } from './WorldBrowse';

// NOT USED since 30 Dec 2026: Home is the map of the streets round you now, with the game a tap away on it
// (components/home/MapHome.jsx). Kept as it was, with WorldBrowse.jsx and the game's own Explore window
// (world/ui/ExploreWindow.jsx), until Alvin says they can go.
//
// Sellio World as Sellio's Home (Alvin, 24 Dec 2026: "when they load Sellio, it will straight away
// bring them into the gameplay"): the game (src/world/WorldGame.jsx) with Sellio's own bottom bar
// and header round it, Explore's listings in its window and the account's name in its hello. The
// launch splash stays up until the game can be seen. Shown by Explore's page (pages/Explore.jsx) to
// the people Sellio World is open to (lib/worldAccess.js), and by /World.
const backend = createSupabaseBackend(getSupabase);

// The header on wide screens: the row Explore's own header has (the search is the game's window).
function WorldHeader() {
  const { t } = useAppText('explore');
  const { appUser } = useAppUser() || {};
  const hasShop = !!appUser?.tenant_id;
  const logo = <img src={LOGO_URL} alt="Sellio" className="h-9 w-auto object-contain" />;
  return (
    <header data-testid="world-header" className="hidden md:block fixed inset-x-0 top-0 bg-white border-b border-slate-100" style={{ paddingTop: 'env(safe-area-inset-top, 0px)', height: 'calc(48px + env(safe-area-inset-top, 0px))' }}>
      <HeaderRow>
        {isNativeApp()
          ? <Link to="/explore" aria-label={t('Sellio home')} className="flex items-center flex-shrink-0">{logo}</Link>
          : <a href="/" aria-label={t('Sellio home')} className="flex items-center flex-shrink-0">{logo}</a>}
        <ExploreDesktopTabs />
        <HeaderActions>
          {appUser && (
            <Link to={hasShop ? '/Dashboard' : '/Account'} className="h-9 px-3 rounded-full bg-white text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5 flex-shrink-0 whitespace-nowrap hover:bg-slate-50" style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.08)' }}>
              <Store className="w-4 h-4 flex-shrink-0" />{hasShop ? t('My shop') : t('My account')}
            </Link>
          )}
          <ShopBell />
        </HeaderActions>
      </HeaderRow>
    </header>
  );
}

// onNo3d: this device can't draw the game (the page then shows Explore).
export default function WorldHome({ onNo3d }) {
  const { t } = useAppText('explore');
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { appUser } = useAppUser() || {};
  const isHome = pathname.toLowerCase().replace(/\/+$/, '') === '/explore';
  const homeNow = useRef(isHome);
  homeNow.current = isHome;

  const hold = useRef(null);
  useLayoutEffect(() => { hold.current = holdLaunch(); return () => hold.current?.(); }, []);
  const onShown = useCallback(() => { hold.current?.(); return launchOver(); }, []);
  useEffect(() => { if (isHome) markExploreHome(); }, [isHome]);
  // Its name on the tab. The address is Explore's, and so is the rest of the page's head when the website
  // wrote it (public/_worker.js).
  useEffect(() => applyPageMeta({ title: 'Sellio World', ...(hasEdgeHead() ? {} : { canonical: `${SITE}/explore` }) }), []);

  // Links to a section of the landing page (like /#pricing) need a full page load.
  const go = useCallback((url) => (url.startsWith('/#') ? window.location.assign(url) : navigate(url)), [navigate]);
  // Explore's own page, with all its filters, from the search as it stands in the game's window.
  const openExplore = useCallback(({ query = '', kind = 'all' } = {}) => navigate('/explore?view=list', { state: { search: query, kind } }), [navigate]);
  const place = useExploreCountry();
  const country = useMemo(() => ({ country: place.country, pending: place.pending }), [place.country, place.pending]);
  const kinds = useBrowseKinds(country);

  // Home (or the logo) at Home: whatever is open over the game closes.
  const shell = useCallback(({ home }) => (
    <div
      className="pw-app"
      onClickCapture={(event) => {
        const to = event.target.closest?.('a')?.getAttribute('href');
        if ((to !== '/explore' && to !== '/') || !homeNow.current) return;
        event.preventDefault(); event.stopPropagation(); home();
      }}
    >
      <WorldHeader />
      <ExploreTabBar active="home" />
    </div>
  ), []);

  return (
    <WorldCountry.Provider value={country}>
      <h1 className="sr-only">{t('Sellio World')}</h1>
      <WorldGame backend={backend} navigate={go} player={appUser?.full_name || ''} shell={shell} browse={WorldBrowse} kinds={kinds}
        onBrowse={openExplore} onShown={onShown} onNo3d={onNo3d} />
    </WorldCountry.Provider>
  );
}
