import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { LocateFixed, Map as MapIcon, Search } from 'lucide-react';
import { useAppText } from '@/lib/appText';
import { useBackToClose } from '@/lib/useBackToClose';
import { setOrdersSpace } from '@/lib/ordersTabSpace';
import { KindRow, NearRow, ToolRow, WorldCard } from './HomeFront';
import ShopCard from './ShopCard';
import { keepHome, keepView, keptHome, keptView } from './keep';
import { RING, useSheet } from './useSheet';
import { countryAt } from './geo';
import './home.css';

// Sellio's Home (Alvin, 30 Dec 2026): the streets round you in 3D with the shops near you, under one
// search bar.
//  - Tap the search bar: Explore opens over the map, with everything for sale.
//  - Play: the game takes the screen and only the search bar stays.
// Explore's own page is the sheet that carries the search bar (useSheet.js): pulled up it is Explore,
// halfway it shows the shortcuts and what is near, and down it is the search bar alone.
//
// On a computer (and a phone held sideways) there is room for both, so the shortcuts stand in a panel at
// the left of the map, and Explore is a page of its own over it.
//
// Where the data comes from is components/home/MapHome.jsx. Another page of Sellio and back: Home is as it was
// left (keep.js), the map included.
const STRIP = RING + 20; // what the search bar takes at the bottom of the game, px
const FAR = 3000; // metres: further than this and no shop counts as near
const TRAVELLING = 150000; // and further than this the map is for the shops, not for the streets round the person
const sideways = () => window.innerWidth >= 640 && window.innerHeight <= 460;
const beside = () => sideways() || (window.innerWidth >= 900 && !window.matchMedia('(pointer: coarse)').matches);
// (where they last looked, unless that is in another country than the one on show)
const lastLook = (country) => { const v = keptView(), there = v && countryAt(v.center); return v && (!country || !there || there === country) ? v : null; };
const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Page: Explore's page, which takes `home`. createMap(host, options): the map (HomeMap.js), or null where
 * there is no 3D. game({ onPanel, strip, walkToShop, leave }): the game, drawn while it is played. places: the
 * shops with a place (places.js). you: { at, heading, place, country } or null; canLocate: whether to offer to
 * look, and onLocate() looks. nearItems: what is for sale near them (null while it loads), for what onShown said
 * is showing. shopItems(id): a shop's own. tabBar: the app's bottom bar. startIn: 'map' | 'game'. alone: the game
 * is a page of its own (/World), so the phone's Back leaves it. land: the country to open on when nothing
 * is known. onUp: there is something to see. prompt: a card that takes the game card's place on the sheet.
 */
export default function SellioHome({ adminLink, Page, createMap, game, places, you, canLocate = true, onLocate, onPlace, nearItems, shopItems, onShown, face, world, tabBar, canScan = true, onDirections, startIn = 'map', alone = false, language = 'en', land = null, onUp, prompt = null, api = null }) {
  const { t } = useAppText('explore');
  const [was] = useState(() => (alone ? null : keptHome())); // how it was left
  const first = was?.view || startIn;
  const [view, setView] = useState(first); // 'map' | 'game'
  const [at, setAt] = useState(was?.at || (first === 'game' ? 'mini' : 'half')); // the sheet: 'mini' | 'half' | 'full'
  const [aside, setAside] = useState(beside);
  const [top, setTop] = useState(null); // where Explore's top row goes: over the map
  const [shopId, setShopId] = useState(was?.shopId || null);
  const [shown, setShown] = useState(was?.shown || { kind: 'all', country: undefined, searching: false, search: '', found: null }); // what Explore shows, the map shows
  const [panel, setPanel] = useState(false); // a panel of the game is open over it
  const [later, setLater] = useState(!!was?.later);
  const [flat, setFlat] = useState(!!was?.flat);
  const [noMap, setNoMap] = useState(false);
  const [mapRun, setMapRun] = useState(0); // (counts up when the map is tried again)
  const [mapUp, setMapUp] = useState(false);
  const [going, setGoing] = useState(false); // on the way into the game
  const [walkToShop, setWalkToShop] = useState(null);
  const root = useRef(null), page = useRef(null), host = useRef(null), bar = useRef(null), map = useRef(null), panelBox = useRef(null);
  const instant = useRef(false), opened = useRef(was?.opened || null), explore = useRef({}), cardHeight = useRef(0);
  const now = useRef({}); // what is on screen, for the things that act later
  const playing = view === 'game';
  const shop = places.find((s) => s.id === shopId) || null;
  const nearest = useMemo(() => places.filter((s) => s.metres != null && (!shown.country || s.country === shown.country)).sort((a, b) => a.metres - b.metres), [places, shown.country]);
  // another country picked with the location pin: the map goes there too
  const abroad = !!you && !!you.country && !!shown.country && shown.country !== you.country;
  const distant = !!you && !abroad && !!nearest.length && nearest[0].metres > TRAVELLING, elsewhere = abroad || distant;
  const far = !!you && !elsewhere && !!nearest.length && nearest[0].metres > FAR;
  useEffect(() => { if (shown.country !== undefined) onShown?.(shown); }, [shown, onShown]);

  /* the sheet */
  const foot = useCallback(() => bar.current?.querySelector('nav')?.offsetHeight || 0, []); // (none on wide screens)
  // (the header's own colour comes in as the sheet nears the top, and what stands on the map goes)
  const onFollow = useCallback((up) => {
    for (const [name, value] of [['.hm-top-bg', up], ['.hm-head-bg', up], ['.hm-page>.hm-ride', 1 - up * 4], ['.hm-grab', 1 - up * 3]]) { const el = root.current?.querySelector(name); if (el) el.style.opacity = Math.max(0, Math.min(1, value)).toFixed(3); }
  }, []);
  // (pulled down with nothing searched for, the search is over)
  const onSheet = useCallback((next) => { const s = now.current.shown; if (now.current.at === 'full' && next !== 'full' && s.searching && !s.search) explore.current?.leaveSearch?.(); setAt(next); }, []);
  const spots = useSheet({ page, at, onAt: onSheet, foot, hands: !playing && !shop && !going, onFollow, instant, still: aside });
  useEffect(() => { const on = () => setAside(beside()); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on); }, []);
  // back from another page: at the same place in the list, and kept again when this page goes
  useLayoutEffect(() => { if (was?.at === 'full' && was.scroll) window.scrollTo(0, was.scroll); }, [was]);
  useLayoutEffect(() => {
    if (alone) return undefined;
    return () => { const n = now.current; keepHome({ view: n.view, at: n.at, shown: n.shown, shopId: n.shopId, later: n.later, flat: n.flat, opened: opened.current, explore: explore.current?.keep?.() || null, scroll: n.at === 'full' ? window.scrollY : 0 }); };
  }, [alone]);

  /* the map */
  now.current = { places, shown, at, aside, shop, shopId, you, view, later, flat, abroad, lift: !you ? 66 : far ? 56 : 0 };
  const pins = useMemo(() => places.filter((s) => s.at && (!shown.country || s.country === shown.country) && (shown.found ? shown.found.includes(s.id) : shown.kind === 'all' || s.kinds.includes(shown.kind))).map((s) => ({ id: s.id, name: s.name, type: s.type, icon: s.icon, logo: s.logo, at: s.at, line: [s.what, s.away].filter(Boolean).join(' · ') })), [places, shown]);
  const room = useCallback(() => {
    const { at: a, aside: side } = now.current, H = window.innerHeight, wide = window.innerWidth >= 768 ? 48 : 0;
    const box = (name, down = 0) => { const r = root.current?.querySelector(name)?.getBoundingClientRect(); return r?.width ? [[r.left - 5, r.top + down - 3, r.right + 5, r.bottom + down + 3]] : []; };
    if (side) return { top: wide + 10, bottom: cardHeight.current ? 20 : 10, left: (panelBox.current?.offsetWidth || 0) + 24, right: 10, keep: ['.hm-panel', '.hm-play', '.hm-ctl', '.hm-credit'].flatMap((name) => box(name)) };
    const head = parseFloat(getComputedStyle(page.current).paddingTop) || 48, under = window.innerWidth >= 768 ? 0 : foot(), low = (cardHeight.current ? foot() + cardHeight.current : H - (spots.current()[a === 'full' ? 'half' : a] + head) + 16) - under;
    // (the sheet's edge, or the card's; what rides on it, where the sheet will have taken it: .hm-ride)
    const top = spots.current()[a === 'full' ? 'half' : a] + head, edge = cardHeight.current ? H - foot() - cardHeight.current - 4 : top - 16;
    const down = top - 130 - (root.current?.querySelector('.hm-ride')?.getBoundingClientRect().top || 0), rides = cardHeight.current ? [] : ['.hm-ctl', '.hm-credit', '.hm-far', '.hm-ask'];
    return { top: head + 6, bottom: Math.max(0, Math.min(low + (cardHeight.current || a === 'mini' ? 0 : now.current.lift), H * 0.72)), left: 0, right: 0, keep: [[0, 0, window.innerWidth, head - 4], [0, edge, window.innerWidth, H], ...box('.hm-play'), ...rides.flatMap((name) => box(name, down))] };
  }, [foot, spots]);
  const settled = useRef(false), lookingUntil = useRef(0), byHand = useRef(false); // (byHand: this view is their own doing)
  const up = useRef(onUp); up.current = onUp;
  const named = useRef(onPlace); named.current = onPlace;
  useEffect(() => {
    let made = null;
    const failed = () => { setNoMap(true); if (now.current.view === 'map') setAt('full'); up.current?.(); };
    try {
      made = createMap(host.current, {
        you: you?.at || null, heading: you?.heading ?? null, face, shops: pins, padding: room(), reduceMotion: calm(), language, country: land, start: you ? null : lastLook(land),
        words: { map: t('Map of shops near you'), you: t('You are here') },
        onShop: (s) => { if (s) { setShopId(s.id); setAt((a) => (a === 'full' ? 'half' : a)); } else setShopId(null); },
        onReady: () => { setNoMap(false); setMapUp(true); if (now.current.view === 'map') up.current?.(); },
        onFail: failed, onPlace: (name) => named.current?.(name),
        onHand: () => { byHand.current = true; if (!now.current.aside) setAt((a) => (a === 'half' ? 'mini' : a)); },
        onMoved: ({ center, zoom }) => { if (byHand.current && !now.current.you && zoom > 13.4) keepView({ center, zoom }); },
      });
    } catch (e) { console.warn('Home without its map:', e); }
    if (!made) { failed(); return undefined; }
    settled.current = !!made.kept; // (the map from before is where it was left)
    map.current = made;
    if (api) api.current = { ...(api.current || {}), map: made };
    return () => { map.current = null; setMapUp(false); made.leave(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createMap, mapRun]);
  // (no connection when it was opened: tried again once there is one)
  useEffect(() => {
    if (!noMap) return undefined;
    const again = () => setMapRun((n) => n + 1);
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [noMap]);
  useEffect(() => { map.current?.setShops(pins); }, [pins]);
  useEffect(() => { map.current?.setFace(face); }, [face]);
  // where to look: over the person and their streets; when no shop is near, the person and the closest ones; and
  // before we know where they are, where they last looked, else every shop there is; as for someone far from all of them
  const look = useCallback((duration = 1200) => {
    const m = map.current, { you: me, shown: s } = now.current; if (!m) return;
    m.cover(room()); lookingUntil.current = performance.now() + duration + 60; byHand.current = false;
    const mine = me ? null : lastLook(s.country || land); if (mine) { m.view(mine, duration); return; }
    if (!me || elsewhere) {
      const all = now.current.places.filter((p) => p.at && (!s.country || p.country === s.country)).map((p) => p.at);
      if (all.length) m.show(all, duration, elsewhere ? 10.6 : 13.2); else if (me && !abroad) m.home(duration); else m.town(s.country || land, duration);
      return;
    }
    if (far) m.fit(nearest.slice(0, 2).map((p) => p.at), duration); else m.home(duration);
  }, [far, nearest, room, abroad, elsewhere, land]);
  const country = useRef(was?.shown.country);
  useEffect(() => { const before = country.current; country.current = shown.country; if (mapUp && before !== undefined && before !== shown.country) look(1800); }, [shown.country, mapUp, look]);
  // (the place itself only: a step or two doesn't move the view, which is theirs)
  const spot = you?.at?.join(), stood = useRef(null), known = nearest.length > 0;
  useEffect(() => { map.current?.setYou(you?.at || null, you?.heading ?? null); }, [spot, you?.heading, mapUp]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!mapUp) return;
    const before = stood.current; stood.current = you ? 'known' : 'unknown';
    if (settled.current && (before === null || before === stood.current)) return;
    // (a shop that is open keeps the view: from "See it on the map" in Settings, say)
    if (!now.current.shopId) look(settled.current ? 2600 : 1500);
    settled.current = true;
  }, [!you, mapUp]); // eslint-disable-line react-hooks/exhaustive-deps
  // (the shops came in after the map: it looks again, once, unless a hand is on it already)
  const touched = useRef(!!was), counted = useRef(false);
  useEffect(() => { if (mapUp && !counted.current && (known || (!you && places.length > 0))) { counted.current = true; if (!touched.current && now.current.at === 'half' && !now.current.shopId) look(1200); } }, [mapUp, known, places.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // (the sheet moved: the view keeps to what is free, once it has stopped moving itself; the page may be gone by then)
  const waiting = useRef(0);
  const refit = useCallback(() => {
    clearTimeout(waiting.current);
    waiting.current = setTimeout(() => { if (!page.current) return; if (lookingUntil.current > performance.now()) refit(); else if (now.current.at !== 'full') map.current?.setPadding(room()); }, Math.max(0, lookingUntil.current - performance.now()));
  }, [room]);
  useEffect(() => { if (at === 'mini') touched.current = true; if (mapUp && at !== 'full') refit(); return () => clearTimeout(waiting.current); }, [at, aside, mapUp, refit]);
  // (its card is measured before this runs, so the map goes to the middle of what the card leaves free, and nothing
  // stops it on the way)
  useEffect(() => { if (!mapUp) return; if (shop) lookingUntil.current = performance.now() + 810; map.current.choose(shop ? pins.find((p) => p.id === shop.id) || null : null); }, [shop?.id, mapUp]); // eslint-disable-line react-hooks/exhaustive-deps
  // (the shops a search found, when the map is asked for them)
  const framed = useRef('');
  useEffect(() => {
    const key = shown.found && at !== 'full' && !playing ? shown.found.join() : ''; if (key === framed.current) return; framed.current = key;
    if (key) { const spotsOf = pins.map((p) => p.at); if (spotsOf.length) { map.current?.cover(room()); lookingUntil.current = performance.now() + 960; map.current?.fit(spotsOf, 900); } }
  }, [shown.found, at, playing, pins, room]);
  // Nothing of the map shows behind Explore or the game, so it rests there.
  const covered = playing || (at === 'full' && !going);
  useEffect(() => { const m = map.current; if (!m || !mapUp) return undefined; if (!covered) { m.resume(); return undefined; } const id = setTimeout(() => m.pause(), playing ? 700 : 420); return () => clearTimeout(id); }, [covered, playing, mapUp]);

  // A business's Orders tab (its bar's own) stands on this page's edge too: between Play and the map's buttons, on
  // a short screen on the other edge; in the game between its mission and the thumbs.
  useLayoutEffect(() => {
    const say = () => {
      if (at === 'full') { setOrdersSpace(null); return; }
      if (going || (playing && panel)) { setOrdersSpace('none'); return; }
      const over = window.innerHeight - foot(), pad = parseFloat(getComputedStyle(page.current).paddingTop) || 48, top = pad + 96, y = spots.current();
      if (playing) setOrdersSpace({ top: pad + 138, bottom: over - STRIP - 164 });
      else if (aside) setOrdersSpace({ top: pad + 114, bottom: over - 142 });
      else if (shop) setOrdersSpace({ top, bottom: over - (cardHeight.current || 320) - 14 });
      else if (y.half - 126 + pad - top < 74) setOrdersSpace({ top: pad + 54, bottom: y[at] + pad - 40, left: true });
      else setOrdersSpace({ top, bottom: y[at] + pad - 126 });
    };
    say(); window.addEventListener('resize', say);
    return () => window.removeEventListener('resize', say);
  }, [at, aside, playing, panel, going, !!shop, foot, spots]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setOrdersSpace(null), []);

  /* Explore */
  const openSearch = useCallback(() => {
    opened.current = opened.current || { at: now.current.at }; instant.current = true;
    flushSync(() => { setShopId(null); setAt('full'); });
  }, []);
  const endSearch = useCallback(() => { const from = opened.current; opened.current = null; if (from && !noMap) { instant.current = true; setAt(from.at === 'full' ? 'half' : from.at); } }, [noMap]);
  const seeAll = useCallback(() => setAt('full'), []);
  // (with nothing searched for, the search is over: the shortcuts are back under the map)
  const toMap = useCallback(() => { const s = now.current.shown; if (s.searching && !s.search) explore.current?.leaveSearch?.(); setAt('half'); }, []);
  const openFromPanel = useCallback(() => { openSearch(); page.current?.querySelector('input[type="search"]')?.focus({ preventScroll: true }); }, [openSearch]);
  const onScan = useCallback(() => explore.current?.scan?.(), []);

  /* the game */
  const play = useCallback((to = null) => {
    setShopId(null); setWalkToShop(to); setGoing(true); setAt('mini');
    map.current?.dive(calm() ? 0 : 720);
    setTimeout(() => { setView('game'); setGoing(false); }, calm() ? 0 : 640);
  }, []);
  const leaveGame = useCallback(() => { setView('map'); setPanel(false); setWalkToShop(null); setAt(noMap ? 'full' : 'half'); map.current?.resume(); requestAnimationFrame(() => look(1100)); }, [look, noMap]);

  /* Home, tapped at Home; and the phone's Back, one step at a time */
  const goHome = useCallback(() => {
    if (opened.current || now.current.shown.search) explore.current?.leaveSearch?.();
    setShopId(null); opened.current = null;
    if (view === 'game') leaveGame(); else { setAt('half'); look(800); }
  }, [view, leaveGame, look]);
  useBackToClose(playing && at === 'mini' && !alone, leaveGame);
  useBackToClose(!playing && at === 'full' && !shown.searching && !noMap, toMap);
  useBackToClose(!!shop, useCallback(() => setShopId(null), []));
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented && now.current.shop && !document.querySelector('[aria-modal="true"]')) setShopId(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const showShop = useCallback((id) => { setAt((a) => (a === 'full' ? 'half' : a)); setShopId(id); }, []);
  if (api) api.current = { ...(api.current || {}), play, leaveGame, setAt, goHome, look, showShop };

  /* what goes on the sheet */
  const cover = at !== 'full';
  const away = useCallback((id) => places.find((s) => s.id === id)?.away || null, [places]);
  const toGame = <button type="button" className="hm-to-map" onClick={leaveGame} data-testid="home-to-map"><MapIcon size={20} strokeWidth={2.1} aria-hidden="true" /><span>{t('Map')}</span></button>;
  const near = useCallback((kind, kinds, onKind, tall = false) => (
    <>
      <KindRow kind={kind} kinds={kinds} onKind={(k) => { onKind(k === kind ? 'all' : k); setShopId(null); }} />
      <ToolRow onScan={canScan ? onScan : null} />
      {prompt || (!later && <WorldCard picture={world.picture} line={world.line} onPlay={() => play()} onLater={() => setLater(true)} />)}
      <NearRow title={elsewhere && shown.country ? t('In {country}', { country: t(shown.country) }) : !you || !known || elsewhere ? t('Popular') : far ? t('Closest to you') : t('Near you')} items={nearItems} away={away} onAll={tall ? null : seeAll} tall={tall} />
    </>
  ), [later, world, you, known, far, elsewhere, shown.country, nearItems, away, play, seeAll, canScan, onScan, prompt, t]);
  const front = useCallback(({ kind, onKind, kinds }) => <div className="hf">{near(kind, kinds, onKind)}</div>, [near]);
  const [side, setSide] = useState(null); // (the panel at the left has Explore's categories too)
  const frontAside = useCallback(({ kind, onKind, kinds }) => <Lift value={{ kind, onKind, kinds }} onValue={setSide} />, []);
  const home = {
    top, api: explore, kept: was?.explore || null, place: elsewhere ? null : you?.place || null, cover, beside: !cover || (!playing && !aside) ? undefined : playing && !aside ? toGame : null, // (its cart, wherever the sheet is, so that the bar keeps its size)
    front: aside ? frontAside : front, away, onOpenSearch: openSearch, onSearchEnd: endSearch, onView: setShown, onMap: toMap,
    placeholder: playing && cover ? t('Search Sellio') : null,
    onCountry: (key) => { if (key === 'auto' && canLocate) onLocate?.(); if (cover) setShopId(null); },
    pill: cover ? null : playing ? { game: true, label: t('Back to the game') } : noMap ? null : { game: false, label: t('Map') },
  };
  const word = shown.search || (playing ? t('Search Sellio') : t('Search for an item or shop'));
  const riding = (
    <>
      {!you && canLocate && <button type="button" className="hm-ask" onClick={onLocate} data-testid="home-ask"><LocateFixed size={18} aria-hidden="true" />{t('Show shops near me')}</button>}
      {far && <span className="hm-far">{t('Nearest shop: {away}', { away: nearest[0].away })}</span>}
      <MapButtons flat={flat} onFlat={() => { setFlat(!flat); map.current?.flat(!flat); }} onLocate={you || canLocate ? () => { if (!you) onLocate?.(); else if (elsewhere) { map.current?.cover(room()); map.current?.home(1200); } else look(900); } : null} />
    </>
  );

  return (
    <div ref={root} className={`hm is-${view} at-${at}${aside ? ' aside' : ''}${shop ? ' has-shop' : ''}${panel && playing ? ' panel' : ''}${going ? ' going' : ''}${mapUp ? ' map-up' : ''}${noMap ? ' no-map' : ''}${later ? ' later' : ''}`} data-pull-refresh-block data-testid="map-home">
      <div className="hm-map" ref={host} data-no-edge-swipe />
      <div className="hm-top"><div className="hm-top-bg" aria-hidden="true" /><div ref={setTop} className="hm-top-row" /></div>
      {!playing && (
        <button type="button" className="hm-play" onClick={() => play()} aria-label={t('Play Sellio World')} tabIndex={cover ? 0 : -1}>
          <img src={face || world.picture} alt="" draggable="false" /><span>{t('Play')}</span>
        </button>
      )}
      {playing && game({ onPanel: setPanel, strip: STRIP, walkToShop, leave: leaveGame })}

      <div className="hm-page" ref={page}>
        <div className="hm-back" aria-hidden="true" />
        {!aside && (
          <>
            <div className="hm-ride" inert={cover && !playing ? undefined : ''}><Credit />{riding}</div>
            <button type="button" className="hm-grab" onClick={() => setAt(at === 'half' ? 'mini' : 'half')} aria-expanded={at !== 'mini'} aria-label={at === 'half' ? t('Show more of the map') : t('Show the shortcuts')} inert={cover && !playing ? undefined : ''}><i aria-hidden="true" /></button>
          </>
        )}
        <div className="hm-sheet" inert={aside && cover ? '' : undefined}><Page home={home} /></div>
      </div>

      {aside && cover && (
        <aside className="hm-panel" ref={panelBox}>
          <div className="hm-panel-find">
            <button type="button" className="hm-find" onClick={openFromPanel} data-testid="home-search-aside"><span>{word}</span><i><Search size={18} strokeWidth={2.5} aria-hidden="true" /></i></button>
            {playing && toGame}
          </div>
          {!playing && side && <div className="hm-panel-list hf">{near(side.kind, side.kinds, side.onKind, true)}</div>}
        </aside>
      )}
      {aside && cover && !playing && <div className="hm-ride">{riding}<Credit /></div>}
      {shop && cover && !playing && (
        <ShopCard shop={shop} adminLink={adminLink?.(shop.id) || null} items={shopItems(shop.id)} onClose={() => setShopId(null)} onDirections={() => onDirections?.(shop)} onWalk={shop.lot ? () => play({ shop_id: shop.id, shop_name: shop.name }) : null}
          onHeight={(h) => { cardHeight.current = h; if (!mapUp || now.current.at === 'full') return; if (lookingUntil.current > performance.now()) refit(); else map.current?.setPadding(room()); }} />
      )}
      <div ref={bar} className="hm-bar" onClickCapture={(event) => { if (event.target.closest?.('a')?.getAttribute('href') !== '/explore') return; /* (far down Explore it is the rocket, which goes back up first) */ if (at === 'full' && (noMap || window.scrollY > window.innerHeight * 0.75)) return; event.preventDefault(); event.stopPropagation(); goHome(); }}>{tabBar}</div>
    </div>
  );
}

function Lift({ value, onValue }) { const key = `${value.kind}|${value.kinds.map((k) => k.key).join()}`; useEffect(() => { onValue(value); }, [key]); return null; } // eslint-disable-line react-hooks/exhaustive-deps
function MapButtons({ flat, onFlat, onLocate }) {
  const { t } = useAppText('explore');
  return (
    <div className="hm-ctl">
      <button type="button" onClick={onFlat} aria-label={flat ? t('Tilt the map') : t('Look straight down')}><b>{flat ? '3D' : '2D'}</b></button>
      {onLocate && <button type="button" onClick={onLocate} aria-label={t('Where I am')}><LocateFixed size={21} strokeWidth={2.1} aria-hidden="true" /></button>}
    </div>
  );
}
// (both names are asked for by the licences of the streets: src/home/mapStyle.js)
function Credit() {
  const out = { target: '_blank', rel: 'noreferrer' };
  return <span className="hm-credit"><a href="https://www.openmaptiles.org/" {...out}>© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" {...out}>© OpenStreetMap</a></span>;
}
