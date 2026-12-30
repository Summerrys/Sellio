import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AppLoader from '@/components/ui-custom/AppLoader';
import { useWorldAccess } from '@/lib/worldAccess';
import { useAppText } from '@/lib/appText';
import { getSupabase } from '@/lib/supabaseClient';
import { goBack } from '@/lib/goBack';
import { createSupabaseBackend, toWorldError } from '@/world/api';
import { canShow3d } from '@/world/device';
import { createIslandHost, ISLAND_URL } from '@/world/islandHost';
import { ExplorePage } from '@/pages/Explore';

const MapHome = lazy(() => import('@/components/home/MapHome'));

// Sellio World: an island of Sellio's shops to explore, played from behind a hero you choose once.
// Sellio Plaza sits in the middle, with Pop-up Street, the F&B District, Retail Avenue and Services
// Garden leading off it.
//
// The game (src/world/WorldGame.jsx) is a tap away on the map that is Home for the people it is open to
// (components/home/MapHome.jsx, from pages/Explore.jsx); this page opens it straight away, whatever they
// chose for "Open Sellio in". The island version of 17 Nov 2026 (public/assets/world/island.html, shown in a frame,
// answered by src/world/islandHost.js) is kept at /World?island=1.
//
// Until Alvin opens it (lib/worldAccess.js), it's for Sellio's admins: everyone else is told it's
// coming soon.
export default function World() {
  const { t } = useAppText('explore');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const access = useWorldAccess();
  if (access === 'checking') return <AppLoader />;
  if (access !== 'yes') return <WorldSoon title={t('Sellio World is coming soon')} text={t('Walk Sellio’s streets, collect coins and style your stall. It opens soon.')} />;
  if (!canShow3d()) return <WorldSoon title={t('Sellio World can’t open here')} text={t('This device or browser can’t show it in 3D. Everything for sale is on Explore.')} />;
  if (params.get('island') === '1') return <IslandPage navigate={navigate} />;
  return <Suspense fallback={<AppLoader />}><MapHome Page={ExplorePage} game /></Suspense>;
}

function IslandPage({ navigate }) {
  const backend = useMemo(() => createSupabaseBackend(getSupabase), []);
  // Links to a section of the landing page (like /#pricing) need a full page load.
  const go = useCallback((url) => (url.startsWith('/#') ? window.location.assign(url) : navigate(url)), [navigate]);
  return <Island backend={backend} go={go} />;
}

function WorldSoon({ title, text }) {
  const { t } = useAppText('explore');
  return (
    <div className="min-h-screen flex items-center justify-center px-6" style={{ background: 'linear-gradient(160deg, #1e3a8a 0%, #6b21a8 100%)' }} data-testid="world-soon">
      <div className="max-w-sm text-center text-white flex flex-col items-center gap-3">
        <span aria-hidden="true" className="w-16 h-16 rounded-full flex items-center justify-center text-[32px] font-bold"
          style={{ background: 'radial-gradient(circle at 35% 30%, #fff3b0 0 16%, #ffc23d 46%, #d88e0c 100%)', color: '#6b3f00' }}>S</span>
        <h1 className="m-0 text-[26px] leading-8 font-extrabold">{title}</h1>
        <p className="m-0 text-[15px] leading-[22px] text-white/85">{text}</p>
        <Link to="/explore" className="mt-2 h-11 px-6 rounded-full bg-white text-[15px] font-bold text-indigo-900 inline-flex items-center">{t('Back to Explore')}</Link>
      </div>
    </div>
  );
}

function Island({ backend, go }) {
  const navigate = useNavigate();
  const frame = useRef(null);
  const [round, setRound] = useState(0);

  useEffect(() => createIslandHost({
    backend,
    navigate: go,
    leave: () => goBack(navigate),
    frame: () => frame.current?.contentWindow,
    toError: toWorldError,
  }), [backend, go, navigate]);

  // Signing in or out (here or in another tab) starts the game again, with that person's coins.
  useEffect(() => {
    let known;
    let off = null;
    let gone = false;
    backend.getUser().then((u) => { if (!gone) known = u?.id || null; }).catch(() => { if (!gone) known = null; });
    Promise.resolve(backend.onAuthChange((u) => {
      const id = u?.id || null;
      if (known === undefined || id === known) return;
      known = id;
      setRound((n) => n + 1);
    })).then((fn) => { if (gone) fn?.(); else off = fn; }).catch(() => {});
    return () => { gone = true; off?.(); };
  }, [backend]);

  return (
    <div
      data-pull-refresh-block
      style={{
        position: 'fixed', inset: 0, zIndex: 50, background: '#2a1252',
        paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        paddingLeft: 'env(safe-area-inset-left, 0px)', paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
    >
      <iframe
        key={round}
        ref={frame}
        title="Sellio World"
        src={ISLAND_URL}
        allow="autoplay"
        style={{ display: 'block', width: '100%', height: '100%', border: 0, background: '#2a1252' }}
      />
    </div>
  );
}
