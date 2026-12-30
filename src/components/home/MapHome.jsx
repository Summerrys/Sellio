import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { getSupabase } from '@/lib/supabaseClient';
import { useAppUser } from '@/lib/AppUserContext';
import { useAppText } from '@/lib/appText';
import { holdLaunch, launchOver } from '@/lib/appLaunch';
import { keptDetectedCountry, loadExploreCountry } from '@/lib/exploreSearch';
import { directionsLink, openOutside } from '@/lib/nativeApp';
import { useWhereabouts } from '@/lib/whereabouts';
import ExploreTabBar from '@/components/explore/ExploreTabBar';
import SellioHome from '@/home/SellioHome';
import { openHomeMap, setMapWorker } from '@/home/HomeMap';
import { countryAt } from '@/home/geo';
import { toPlace, useNearItems, usePlaceRows } from '@/home/places';
import kai from '@/home/pictures/hero-kai.webp';
import mei from '@/home/pictures/hero-mei.webp';
import leo from '@/home/pictures/hero-leo.webp';
import arjun from '@/home/pictures/hero-arjun.webp';
import nadia from '@/home/pictures/hero-nadia.webp';
import suri from '@/home/pictures/hero-suri.webp';
import mochi from '@/home/pictures/hero-mochi.webp';
import street from '@/home/pictures/street.webp';
import { createSupabaseBackend } from '@/world/api';
import { keptAnswers } from '@/world/keep';
import { opensIn } from '@/world/device';

// Sellio's Home on the map (src/home/SellioHome.jsx; Alvin, 30 Dec 2026), with what is real round it: where the
// person is, the shops that have put themselves on the map, what is for sale near them, today's coins and the
// game. For the people Sellio World is open to (lib/worldAccess.js), as Home (pages/Explore.jsx) and at /World,
// which opens it in the game.
const loadGame = () => import('@/world/WorldGame');
const WorldGame = lazy(loadGame);
const FACES = { kai, mei, leo, arjun, nadia, suri, mochi };
setMapWorker(workerUrl);
// (the game's own feed was for a window it no longer has)
const backend = { ...createSupabaseBackend(getSupabase), getItems: undefined };
const SPLASH_MS = 5000; // the launch splash doesn't wait longer than this for the streets
const noShell = () => null;

// What the game has waiting today, and the person's hero: for its card, and their face on the map.
function useToday(signedIn) {
  const [profile, setProfile] = useState(() => keptAnswers()?.profile || null);
  const load = useCallback(() => { if (signedIn) backend.session().then(setProfile, () => { /* the card says something general */ }); }, [signedIn]);
  useEffect(load, [load]);
  return [profile, load];
}

/** Page: Explore's page. game: open in the game, as a page of its own (/World). */
export default function MapHome({ Page, game: gameOnly = false }) {
  const { t, language } = useAppText('explore');
  const navigate = useNavigate();
  const { appUser } = useAppUser() || {};
  const [startIn] = useState(() => (gameOnly ? 'game' : opensIn()));
  const [no3d, setNo3d] = useState(false);

  /* the launch splash stays until there is something to see */
  const hold = useRef(null);
  useLayoutEffect(() => { hold.current = holdLaunch(); return () => hold.current?.(); }, []);
  const onUp = useCallback(() => { hold.current?.(); }, []);
  useEffect(() => { const id = setTimeout(onUp, SPLASH_MS); return () => clearTimeout(id); }, [onUp]);
  const onShown = useCallback(() => { onUp(); return launchOver(); }, [onUp]);

  /* where they are */
  const { can, you: found, state, ask } = useWhereabouts();
  const [placeName, setPlaceName] = useState(null);
  const [land] = useState(() => { const choice = loadExploreCountry(); return choice === 'auto' ? keptDetectedCountry() || null : choice === 'all' ? null : choice; });
  const spot = found?.at.join();
  const you = useMemo(() => (found ? { at: found.at, heading: found.heading, place: placeName, country: countryAt(found.at) } : null), [spot, found?.heading, placeName]);  
  const onLocate = useCallback(async () => {
    const how = await ask();
    if (how === 'denied') toast.info(t('Sellio can’t see where you are. Allow it for Sellio in your phone’s or browser’s settings.'), { id: 'home-place' });
    else if (how !== 'on') toast.info(t('Your place couldn’t be found just now. Try again in a moment.'), { id: 'home-place' });
  }, [ask, t]);

  /* the shops, and what is for sale near them */
  const rows = usePlaceRows();
  const places = useMemo(() => (rows || []).map((row) => toPlace(row, found?.at || null, t)), [rows, spot, t]);  
  const [shown, setShown] = useState(null); // what Explore shows: its category and country
  const nearItems = useNearItems({ kind: shown?.kind || 'all', country: shown?.country || null, pending: !shown || state === 'asking', you: found?.at || null, places });
  const shopItems = useCallback((id) => places.find((s) => s.id === id)?.picks || [], [places]);

  /* the game */
  const [today, loadToday] = useToday(!!appUser);
  const hero = today?.hero || null, waiting = today?.cap_left === 0 ? 0 : today?.drops?.length;
  const world = useMemo(() => ({
    picture: street,
    line: !today ? t('Walk, visit shops and collect coins') : !hero ? t('Pick a hero and start') : waiting ? t('{count} coins waiting', { count: waiting }) : t('More coins tomorrow'),
  }), [today, hero, waiting, t]);
  // Links to a section of the landing page (like /#pricing) need a full page load.
  const go = useCallback((url) => (url.startsWith('/#') ? window.location.assign(url) : navigate(url)), [navigate]);
  const game = useCallback(({ onPanel, strip, walkToShop, leave }) => (
    <Suspense fallback={<div className="hm-wait" role="status" aria-label={t('Loading Sellio World')} />}>
      <GameHere onLeft={loadToday}>
        <WorldGame backend={backend} navigate={go} player={appUser?.full_name || ''} shell={noShell} strip={strip} onPanel={onPanel} walkToShop={walkToShop} onBrowse={leave} onShown={onShown}
          onNo3d={() => { setNo3d(true); toast.info(t('This device can’t show Sellio World.')); leave(); }} />
      </GameHere>
    </Suspense>
  ), [go, appUser?.full_name, onShown, loadToday, t]);
  // (its code comes in once the map is up, so Play doesn't wait for it)
  useEffect(() => { const id = setTimeout(() => { loadGame().catch(() => { /* asked for again on Play */ }); }, 4000); return () => clearTimeout(id); }, []);

  // (a browser driven by a program gets a hold of the map: verification/map-home.browser.mjs)
  const api = useRef({});
  useEffect(() => { if (navigator.webdriver) window.__sellioHome = api; }, []);

  const onDirections = useCallback((shop) => openOutside(directionsLink(shop)), []);
  const canScan = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  if (no3d) return <Page />;
  return (
    <SellioHome Page={Page} createMap={openHomeMap} game={game} places={places} you={you} canLocate={can} onLocate={onLocate} onPlace={setPlaceName} nearItems={nearItems} shopItems={shopItems} onShown={setShown}
      face={hero ? FACES[hero] || null : null} world={world} tabBar={<ExploreTabBar active="home" />} canScan={canScan} onDirections={onDirections} startIn={startIn} alone={gameOnly} language={language} land={land} onUp={onUp} api={api} />
  );
}

// Out of the game: its coins are counted again for the card.
function GameHere({ onLeft, children }) {
  useEffect(() => onLeft, [onLeft]);
  return children;
}
