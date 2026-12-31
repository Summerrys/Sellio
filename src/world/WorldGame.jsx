import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackToClose } from '@/lib/useBackToClose';
import './world.css';
import './explore.css';
import { DISTRICTS, PLAZA, toLots } from './map/layout';
import { autoTheme } from './engine/constants';
import { useWorldGame } from './useWorldGame';
import { keepExplore, keptAnswers, keptExplore, parkWorld, takeWorld } from './keep';
import { noteNo3d, opensIn, remember, remembered, setOpensIn } from './device';
import { Hud, useToasts, Toasts, popAt } from './ui/Chrome';
import { Joystick, ActionBar, KeyHints } from './ui/Controls';
import { GoalPill, nextGoal, Coach, COACH_STEPS } from './ui/Guide';
import { StallSheet } from './ui/StallSheet';
import { StylePanel } from './ui/StylePanel';
import { DailyPanel } from './ui/DailyPanel';
import { HelpSheet } from './ui/HelpSheet';
import { PlotSheet, SignInSheet } from './ui/PlotSheet';
import { StorefrontSheet, LeaseSheet, ComingSoonSheet, HopSheet } from './ui/DistrictSheets';
import { HeroSheet } from './ui/HeroSheet';
import { AreaTitle, IslandView, Loading } from './ui/Start';
import { ExploreWindow, PEEK } from './ui/ExploreWindow';
import { DEFAULT_CHARACTER, characterOf } from './engine/characters';

const FONTS_HREF = 'https://fonts.googleapis.com/css2?family=Caveat:wght@700&family=Figtree:wght@400;500;600;700&family=Fredoka:wght@500;600;700&display=swap';
const RETURN_KEY = 'sellio-world-return';
const COACH_KEY = 'sellio-world-coached';
const FOLLOW_KEY = 'sellio-world-follow';
const LAST_KEY = 'sellio-world-last'; // where this player was last, and on which day
const TIME_KEY = 'sellio-world-time'; // 'day' or 'dusk' (nothing: by the clock)
const SAVER_KEY = 'sellio-world-saver';
const SIDE_PANEL = (390 + 20) / 2, EXPLORE_PANEL = (420 + 20) / 2, EXPLORE_CARD = (336 + 20) / 2;
const sideways = () => window.innerWidth >= 640 && window.innerHeight <= 460; // a phone held so
// Panels stand at the side on wide screens (the same rule as in world.css); the hero picker needs
// more room, for the heroes beside it.
const sidePanel = (name) => sideways() || window.innerWidth >= (name === 'hero' ? 900 : 700);
// The Explore window is a card at the left on a computer, and a strip between the thumbs on a phone
// held sideways. Anywhere else, so on a tablet or an unfolded phone too, it comes up from the bottom:
// the left corner is the walking stick's.
const exploreAside = (touch) => sideways() || (!touch && window.innerWidth >= 900);
const CAPACITY = 48;
const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const PLACE_NAMES = { plaza: PLAZA.name, ...Object.fromEntries(DISTRICTS.map((d) => [d.key, d.name])) };

// Signboards are drawn into textures, so the fonts must be ready first
// (waits at most 2.5 s, then falls back to system fonts).
let fontsLoaded = false;
async function loadFonts() {
  if (!document.querySelector('link[data-pw-fonts]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = FONTS_HREF; l.dataset.pwFonts = '1';
    document.head.appendChild(l);
  }
  if (!document.fonts?.load) return;
  const loads = Promise.all(['700 64px Fredoka', '600 40px Fredoka', '700 64px Caveat', '600 16px Figtree'].map((f) => document.fonts.load(f))).catch(() => {});
  await Promise.race([loads, new Promise((r) => setTimeout(r, 2500))]);
  fontsLoaded = true;
}

function readReturn() {
  try {
    const raw = sessionStorage.getItem(RETURN_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(RETURN_KEY);
    const r = JSON.parse(raw);
    return Date.now() - r.t < 30 * 60 * 1000 && Number.isFinite(r.x) && Number.isFinite(r.y) ? r : null;
  } catch { return null; }
}

// Where the hero stood when they left, on the same Singapore day. A new day
// starts at the gate of Pop-up Street, where the day's coins are.
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
function readLast() {
  try { const r = JSON.parse(remembered(LAST_KEY) || 'null'); return r?.day === today() && Number.isFinite(r.x) && Number.isFinite(r.y) ? r : null; } catch { return null; }
}

const LINK_WORDS = { signIn: 'the sign-in page', join: 'account sign-up', openShop: 'free shop sign-up', shopSetup: 'your shop setup', merchants: 'Sellio plans for shops' };

/**
 * Sellio World: an island of shops you explore from behind a hero you choose
 * once: Pop-up Street's stalls and coins, the F&B District's storefronts, and
 * Retail Avenue and Services Garden, whose units are open for lease.
 *
 * It opens straight into the game. Someone who has a hero stands behind them
 * where they left off; someone new finds the heroes waiting at the gate of
 * Pop-up Street, taps one and walks on. Explore is a small window at the
 * bottom that pulls up into the whole list. Another page of Sellio and back:
 * the game is as it was (keep.js).
 *
 * `backend` is the Supabase backend in the app (or a stand-in) and
 * `navigate(url)` leaves the game for another Sellio page. `shell({ home })`
 * draws the app's own bar and header round the game, `browse` is the
 * component that lists what is for sale in the Explore window (`kinds`: its
 * categories) and `onBrowse({ query, kind })` opens Explore's own page (in Sellio:
 * the way out of a game that can't load).
 * `onShown()` says when there is something to see, so the app's splash can go,
 * and `onNo3d()` that this device can't show the game. `player` is the name to
 * greet. `picture(item)` and `mockup` are for a mockup only.
 *
 * In Sellio there is no Explore window (`browse`): Home (src/home) keeps its
 * search bar in that place (`strip`: its height on phones) and hides it while a
 * panel is open (`onPanel(open)`). `walkToShop` is a shop to walk to, from its
 * card on Home's map: { shop_id, shop_name }.
 */
export default function WorldGame({ backend, navigate, player = '', debug = false, shell = null, browse, kinds, onBrowse = null, onShown = null, onNo3d = null, picture = null, mockup = null, strip = PEEK, onPanel = null, walkToShop = null }) {
  const game = useWorldGame(backend);
  const rootRef = useRef(null), stageRef = useRef(null), fxRef = useRef(null), worldRef = useRef(null);
  const [fontsReady, setFontsReady] = useState(fontsLoaded);
  const [worldOn, setWorldOn] = useState(0); // changes each time a world is created
  const [engine, setEngine] = useState('loading'); // loading | ready | failed
  const [stage, setStage] = useState('loading'); // loading | choosing | playing | island
  const [sheet, setSheet] = useState(null);
  const [shopId, setShopId] = useState(null);
  const [storeId, setStoreId] = useState(null);
  const [plot, setPlot] = useState(null);
  const [lease, setLease] = useState(null);
  const { hero, suggestedHero } = game; // the hero this player chose, or null before they have
  const [heroPreview, setHeroPreview] = useState(null);
  const [soonKey, setSoonKey] = useState(null);
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState(null); // the shop, pitch or pad in front of the hero
  const [touch, setTouch] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches);
  const [coach, setCoach] = useState(() => (remembered(COACH_KEY) ? null : { at: 0, done: false }));
  const [bump, setBump] = useState(0);
  const [themeChoice, setThemeChoice] = useState(() => remembered(TIME_KEY) || 'auto');
  const [clockTick, setClockTick] = useState(0);
  const [sound, setSound] = useState(true);
  const [saver, setSaver] = useState(() => remembered(SAVER_KEY) === 'on');
  const [gfxLost, setGfxLost] = useState(false);
  const [follow, setFollow] = useState(() => remembered(FOLLOW_KEY) !== 'off');
  const [here, setHere] = useState(null);
  const [area, setArea] = useState({ title: '', sub: '', show: false });
  const signInShown = useRef(false);
  const heroRef = useRef(hero);
  heroRef.current = hero;
  const suggested = useRef(null);
  suggested.current = heroPreview || suggestedHero;
  const heroNow = characterOf(hero || DEFAULT_CHARACTER);
  const lastPlayer = useRef(null); // where Mochi was when the world had to be rebuilt
  const returning = useRef(null);
  const playing = stage === 'playing', playingRef = useRef(false);
  playingRef.current = playing;
  const [docked, setDocked] = useState(() => exploreAside(touch));
  const [startIn, setStartIn] = useState(opensIn);
  const [explore, setExplore] = useState(() => keptExplore()?.at || 'peek'); // peek | half | full
  const [near, setNear] = useState(() => keptExplore()?.near || { order: [], dist: {} }); // the shops by distance from the hero
  const nearNow = useRef(near);
  nearNow.current = near;
  const leaveExplore = useCallback((window) => keepExplore({ ...window, near: nearNow.current }), []);
  const [up, setUp] = useState(false), upRef = useRef(false); // the player can see the game
  upRef.current = up;
  const afterHop = useRef(null); // the shop to walk to once a hop has landed
  const greeted = useRef(null);
  if (greeted.current === null) greeted.current = !!keptAnswers(); // (back from another page: no second hello)
  const miniRef = useRef(null), followRef = useRef(follow);
  followRef.current = follow;
  const setMini = useCallback((el) => { miniRef.current = el; worldRef.current?.attachMiniMap(el); }, []);
  const { toasts, push, dismiss } = useToasts();

  const street = game.street;
  const shops = useMemo(() => street?.shops || [], [street]);
  const reserved = useMemo(() => street?.reserved || [], [street]);
  const fnbShops = useMemo(() => game.fnb?.shops || [], [game.fnb]);
  const fnbReserved = useMemo(() => game.fnb?.reserved || [], [game.fnb]);
  const shop = shops.find((s) => s.tenant_id === shopId) || null;
  const store = fnbShops.find((s) => s.tenant_id === storeId) || null;
  const myShop = shops.find((s) => s.tenant_id === game.myShopId) || null;
  const viewer = game.user === null ? 'guest' : !game.myShopId ? 'shopper' : game.myStallOnStreet ? 'owner' : 'owner-not-live';
  const closed = game.mode === 'closed';
  const soonCount = closed ? Math.min(street?.shops_live ?? 0, CAPACITY) : 0;

  /* what each district card and label says */
  const districts = useMemo(() => {
    const n = fnbShops.length;
    const live = street?.shops_live ?? 0, min = street?.min_shops ?? 30;
    return [
      { ...DISTRICTS[0], note: n === 0 ? 'Units open for lease' : n === 1 ? '1 storefront open' : `${n} storefronts open` },
      { ...DISTRICTS[1], status: closed ? 'opening' : 'live', note: closed ? `Opens at ${min} shops · ${live} live` : `${shops.length} home sellers' stalls · coins` },
      { ...DISTRICTS[2], note: 'Shop units open for lease' },
      { ...DISTRICTS[3], note: 'Studio units open for lease' },
    ];
  }, [fnbShops, street, shops, closed]);
  const hopList = useMemo(() => [{ key: 'plaza', name: PLAZA.name, status: 'live', note: 'The fountain and the giant coin' }, ...districts], [districts]);

  /* page setup: no page scrolling while the game is open */
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    returning.current = readReturn();
    let alive = true;
    loadFonts().then(() => { if (alive) setFontsReady(true); });
    return () => { alive = false; document.body.style.overflow = prev; };
  }, []);

  /* the world, created once the island's size is known */
  const handlers = useRef({});
  const begin = useCallback((w) => {
    const back = lastPlayer.current || returning.current;
    lastPlayer.current = null; returning.current = null;
    if (!heroRef.current) {
      const id = suggested.current || null;
      setHeroPreview(id); w.showHeroes(id); setStage('choosing'); setSheet('hero');
      return;
    }
    const last = back || readLast(), at = last && w.canStand(last.x, last.y) ? { x: last.x, y: last.y, heading: last.heading || 0 } : null;
    w.enter('popup', at ? { at } : { instant: true });
    setStage('playing');
  }, []);
  // (whole rows of lots: a new shop on a free lot changes the street, not the island)
  const layoutKey = useMemo(() => {
    if (!street) return '';
    const lots = closed ? soonCount : Math.min(toLots(shops, reserved).length, CAPACITY), { live: _live, rows: _rows, ...popupLayout } = street.layout || {};
    return JSON.stringify({ popupLayout, popupShops: Math.ceil(lots / 2) * 2, fnbCount: toLots(fnbShops, fnbReserved).length });
  }, [street, closed, soonCount, shops, reserved, fnbShops, fnbReserved]);
  const who = useRef('');
  who.current = `${game.user?.id || ''}|${hero || ''}`;
  // (before the page is painted: back from another page, the first thing on screen is the game)
  useLayoutEffect(() => {
    if (!fontsReady || game.phase !== 'ready' || !layoutKey || !stageRef.current) return undefined;
    const builtFor = () => `${layoutKey}|${who.current}`;
    let world = takeWorld(builtFor()), cancelled = false;
    const leave = () => {
      cancelled = true;
      if (!world) return;
      if (worldRef.current === world) worldRef.current = null;
      world.screens.now = null;
      if (playingRef.current) { lastPlayer.current = world.getPlayer(); parkWorld(world, builtFor()); } else world.dispose();
    };
    if (world) { // the island as you left it
      world.screens.now = handlers;
      worldRef.current = world;
      world.attach(stageRef.current); world.attachMiniMap(miniRef.current);
      setHere(world.district); setSound(world.sfx.enabled);
      setEngine('ready'); setStage('playing'); setWorldOn((n) => n + 1);
      return leave;
    }
    // (what the world reports goes to the screens of this visit; a later visit takes it over)
    const screens = { now: handlers }, events = new Proxy({}, { get: (_, k) => (...a) => screens.now?.current[k]?.(...a) });
    setEngine('loading'); setStage('loading');
    // The 3D engine loads only here, in the browser.
    import('./map/GameWorld').then(({ createGameWorld }) => {
      if (cancelled || !stageRef.current) return;
      world = createGameWorld(stageRef.current, {
        layoutInput: JSON.parse(layoutKey), events, debug,
        theme: themeChoice === 'auto' ? autoTheme() : themeChoice,
        reduceMotion: calm(),
        coarse: window.matchMedia?.('(pointer: coarse)').matches,
        quality: saver ? 'saver' : 'auto',
        character: heroRef.current || DEFAULT_CHARACTER,
      });
      world.screens = screens;
      worldRef.current = world; if (navigator.webdriver) window.__world = world; // (for verification/world-panels.browser.mjs)
      world.setFollow(followRef.current);
      world.attachMiniMap(miniRef.current);
      begin(world); // before the first picture is drawn: the first thing on screen is the game
      setSound(world.sfx.enabled);
      setWorldOn((n) => n + 1);
    }).catch((e) => {
      console.error('Sellio World could not start 3D graphics', e);
      if (!cancelled) setEngine('failed');
    });
    return leave;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontsReady, game.phase, layoutKey, debug]);

  /* keep the world in step with the game state */
  // (stalls and storefronts are built again only when what they show has changed; a stall's own style is set below)
  const streetKey = useMemo(() => (street ? JSON.stringify([game.mode, street.shops_live, shops.map((s) => ({ ...s, style: undefined })), reserved]) : ''), [street, game.mode, shops, reserved]);
  const fnbKey = useMemo(() => JSON.stringify([fnbShops, fnbReserved]), [fnbShops, fnbReserved]);
  useLayoutEffect(() => {
    const w = worldRef.current; if (!worldOn || !w || !streetKey || w.streetKey === streetKey) return;
    w.streetKey = streetKey;
    w.setStreet({ shops: shops.slice(0, CAPACITY), reserved, layout: street.layout, mode: game.mode, liveCount: street.shops_live });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streetKey, worldOn]);
  useLayoutEffect(() => {
    const w = worldRef.current; if (!worldOn || !w || w.fnbKey === fnbKey) return;
    w.fnbKey = fnbKey;
    w.setFnbShops(fnbShops, fnbReserved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fnbKey, worldOn]);
  useEffect(() => {
    if (!worldOn) return;
    for (const d of districts) worldRef.current?.setDistrictInfo(d.key, { sub: d.status === 'soon' ? 'Coming soon' : `${d.note} · ${d.status === 'opening' ? 'Peek' : 'Enter'}`, status: d.status === 'soon' ? 'soon' : 'live' });
    worldRef.current?.setDistrictInfo('plaza', { sub: '' });
  }, [worldOn, districts]);
  useEffect(() => {
    if (!worldOn) return;
    for (const s of shops) if (sheet !== 'style' || s.tenant_id !== game.myShopId) worldRef.current?.setStallStyle(s.tenant_id, s.style);
  }, [worldOn, shops, sheet, game.myShopId]);
  useEffect(() => { if (worldOn && hero && stage !== 'loading') worldRef.current?.setDrops(game.drops, { animate: true }); }, [worldOn, hero, stage, game.drops]);
  useEffect(() => { if (worldOn) worldRef.current?.setCollectEnabled(game.canCollect); }, [worldOn, game.canCollect]);

  // Day or evening look; "auto" follows the clock and is re-checked each minute.
  useEffect(() => { const id = setInterval(() => setClockTick((n) => n + 1), 60000); return () => clearInterval(id); }, []);
  const theme = themeChoice === 'auto' ? autoTheme() : themeChoice;
  useEffect(() => { if (worldOn) worldRef.current?.setTheme(theme); }, [worldOn, theme, clockTick]);

  /* the island view keeps clear of its title and its button */
  useEffect(() => { if (worldOn && stage === 'island') worldRef.current?.setOverviewPadding({ top: 120, bottom: 170 }); }, [worldOn, stage]);
  useEffect(() => {
    const on = () => setDocked(exploreAside(touch));
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [touch]);

  /* one of Sellio's own windows is open over the game (the new-listing form, say): whatever is on top
     in the upper and the lower half of the screen isn't the game's */
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    if (!worldOn) return undefined;
    const over = (y) => { const top = document.elementFromPoint(window.innerWidth / 2, window.innerHeight * y); return !!top && !top.closest('.pw, #sellio-launch-splash'); };
    const id = setInterval(() => setCovered(over(0.35) && over(0.65)), 400);
    return () => clearInterval(id);
  }, [worldOn]);

  /* panels: block walking keys, keep the picture clear of what covers it */
  const browsing = explore !== 'peek';
  useEffect(() => { worldRef.current?.setInputBlocked(!!sheet || covered || (browsing && !docked)); }, [sheet, covered, browsing, docked, worldOn]);
  useEffect(() => {
    const w = worldRef.current; if (!w || engine !== 'ready') return undefined;
    rootRef.current?.classList.toggle('sheet-open', !!sheet);
    rootRef.current?.classList.toggle('browsing', browsing);
    if (!sheet) w.clearFocus();
    const update = () => {
      const h = rootRef.current?.clientHeight || window.innerHeight;
      // (on a computer the Explore card or its window is at the left: the hero stays between the two)
      const left = !browse || !playing || !docked || sideways() ? 0 : browsing ? EXPLORE_PANEL : EXPLORE_CARD;
      if (sheet && sidePanel(sheet)) w.setViewInset(SIDE_PANEL - left, 0, !upRef.current, window.innerWidth - 2 * (SIDE_PANEL + left));
      else if (sheet) {
        // (what the panel and the app's bar under it cover, and the coins at the top)
        const el = rootRef.current?.querySelector('.pw-sheet.open'), covers = el ? h - el.offsetTop : 0, chip = sheet === 'style' ? null : rootRef.current?.querySelector('.pw-chip'), top = chip ? chip.getBoundingClientRect().bottom + 4 : 0;
        if (sheet === 'help' || sheet === 'hop' || sheet === 'daily') w.setViewInset(0, covers * 0.3, !upRef.current);
        else w.setViewInset(0, (covers - (sheet === 'hero' ? 0 : top)) * 0.5, !upRef.current, 0, h - covers - top);
      } else if (browsing && docked) w.setViewInset(-EXPLORE_PANEL, 0);
      else if (browsing) w.setViewInset(0, Math.min(352, h * 0.54) * 0.55);
      else w.setViewInset(0, docked ? 0 : strip * 0.5, !upRef.current);
    };
    const raf = requestAnimationFrame(update);
    window.addEventListener('resize', update);
    // (a panel grows when what it shows comes in)
    const open = sheet && rootRef.current?.querySelector('.pw-sheet.open'), grows = open && typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    if (grows) grows.observe(open);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', update); grows?.disconnect(); };
  }, [sheet, browsing, docked, playing, worldOn, engine, stage]);
  // Nothing of the game shows behind the whole list or a window over it, so it stops drawing.
  const hidden = covered || (explore === 'full' && !docked);
  useEffect(() => {
    const w = worldRef.current; if (!w || engine !== 'ready' || !hidden) return undefined;
    const id = setTimeout(() => w.setPaused(true), 420);
    return () => { clearTimeout(id); w.setPaused(false); };
  }, [hidden, engine, worldOn]);

  const closeSheet = useCallback(() => { setSheet(null); setPlot(null); }, []);
  const panel = !!sheet || stage === 'island' || !playing;
  useEffect(() => { onPanel?.(panel); }, [panel, onPanel]);

  /* a new player picks a hero in the street, once: the choice is final */
  const previewHero = useCallback((id) => { setHeroPreview(id); worldRef.current?.pickHero(id); }, []);
  async function chooseHero(id) {
    setBusy(true);
    try {
      const kept = await game.chooseHero(id); // the server keeps the first choice
      if (kept !== id) push(`Your account already plays as ${characterOf(kept).name}.`);
      setSheet(null); setStage('playing');
      worldRef.current?.startAs(kept);
    } catch (e) { push(e.message); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    const onKey = (e) => { if (e.key !== 'Escape' || sheet === 'hero') return; if (sheet) { e.preventDefault(); closeSheet(); } else if (explore !== 'peek') { e.preventDefault(); setExplore('peek'); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet, explore, closeSheet]);

  /* leaving for another Sellio page; coming back puts you where you were */
  const go = useCallback((url) => {
    const p = worldRef.current?.getPlayer();
    if (p && playingRef.current) try { sessionStorage.setItem(RETURN_KEY, JSON.stringify({ ...p, t: Date.now() })); } catch { /* storage unavailable */ }
    navigate(url);
  }, [navigate]);
  const linkAction = useCallback((key) => {
    const url = backend.links?.[key];
    if (url) { go(url); return; }
    if (key === 'signIn' && backend.signIn) { closeSheet(); backend.signIn(); return; }
    push(`In Sellio, this opens ${LINK_WORDS[key] || 'the next step'}.`);
  }, [backend, go, closeSheet, push]);
  const backToGame = useCallback(() => { setStage('playing'); worldRef.current?.resume(); }, []);
  const playOn = useCallback(() => setExplore('peek'), []);
  // The phone's own Back closes what is open over the game first.
  useBackToClose(stage === 'island', backToGame);
  useBackToClose(browsing, playOn);
  useBackToClose(!!sheet && sheet !== 'hero', closeSheet);

  /* rewards feedback */
  const celebrateUnlocks = useCallback((list) => {
    (list || []).forEach((a, i) => setTimeout(() => {
      push(`Badge unlocked: ${a.name}${a.reward ? ` · +${a.reward} coins` : ''}`, { kind: 'reward', icon: 'trophy', duration: 3600 });
      worldRef.current?.celebrate();
    }, 500 + i * 900));
  }, [push]);
  useEffect(() => {
    if (!game.levelUp) return;
    push(`Explorer level ${game.levelUp}!`, { kind: 'reward', icon: 'trophy' });
    worldRef.current?.celebrate();
    game.clearLevelUp();
  }, [game.levelUp, game, push]);
  const chipPop = useCallback((text) => {
    const chip = rootRef.current?.querySelector('.pw-coins');
    if (!chip) return;
    const r = chip.getBoundingClientRect();
    popAt(fxRef.current, r.left + r.width / 2, r.bottom + 18, text);
    setBump((n) => n + 1);
  }, []);
  useEffect(() => {
    if (game.sessionError && game.sessionError !== 'street_closed' && game.sessionError !== 'not_signed_in') {
      push("Couldn't load your coins.", { action: { label: 'Try again', onClick: () => game.refreshSession() }, duration: 8000 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.sessionError]);

  /* today's limit on coins: say so when it is reached (the hello says it to someone who comes back) */
  const hadLeft = useRef(false);
  useEffect(() => {
    if (game.capLeft > 0) hadLeft.current = true;
    if (game.capLeft !== 0 || !hadLeft.current) return;
    hadLeft.current = false;
    push(`That's all ${game.dailyCap || ''} of today's coins. More arrive tomorrow.`, { kind: 'reward', duration: 5200 });
  }, [game.capLeft, game.dailyCap, push]);

  /* where you are, and getting about */
  const showArea = useCallback((key) => {
    if (!key || !PLACE_NAMES[key]) return;
    const d = districts.find((x) => x.key === key);
    setArea({ title: PLACE_NAMES[key], sub: d ? (d.status === 'soon' ? 'Coming soon' : d.note) : '', show: true, time: 2600 });
  }, [districts]);
  useEffect(() => { if (!area.show) return undefined; const id = setTimeout(() => setArea((a) => ({ ...a, show: false })), area.time || 2600); return () => clearTimeout(id); }, [area]);
  const peek = useCallback((key) => {
    const d = DISTRICTS.find((x) => x.key === key);
    worldRef.current?.flyToDistrict(key);
    if (d?.status === 'soon') push(`${d.name} is coming soon. Take a look around.`);
  }, [push]);
  const hop = useCallback((key) => { closeSheet(); worldRef.current?.hopTo(key); }, [closeSheet]);
  // From a map of the whole island: onto a district's pad, or back to where the hero stands.
  const overview = useCallback(() => { closeSheet(); setExplore('peek'); setStage('island'); setHere(null); worldRef.current?.showOverview(); }, [closeSheet]);
  const land = useCallback((key) => { setStage('playing'); worldRef.current?.enter(key); }, []);
  // The app's Home button: whatever is open closes, and you are back in the game.
  const home = useCallback(() => {
    if (sheet && sheet !== 'hero') closeSheet();
    if (explore !== 'peek') setExplore('peek');
    if (stage === 'island') backToGame();
  }, [sheet, explore, stage, closeSheet, backToGame]);

  /* The app's splash stays up until there is something to see; then the camera
     glides in behind the hero. A device that can't draw it gets Explore instead. */
  const failed = game.phase === 'error';
  const ready = engine === 'ready' && game.phase === 'ready' && stage !== 'loading';
  useEffect(() => {
    if (engine !== 'failed') return;
    noteNo3d();
    onNo3d?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);
  useEffect(() => {
    if (!ready && !failed) { setUp(false); return undefined; }
    let live = true;
    Promise.resolve(onShown?.()).then(() => { if (live) setUp(true); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, failed]);
  useEffect(() => { if (up && ready) worldRef.current?.settle(); }, [up, ready]);

  /* the first thing said to someone who comes back */
  useEffect(() => {
    if (!up || stage !== 'playing' || greeted.current) return;
    greeted.current = true;
    if (!hero || coach) return;
    const n = game.drops.length, name = (player || heroNow.name).trim().split(/\s+/)[0];
    setArea({ title: `Welcome back, ${name}`, sub: game.capLeft === 0 ? "You have all of today's coins. More tomorrow." : n ? `${n} coin${n === 1 ? ' is' : 's are'} waiting on Pop-up Street.` : 'New coins arrive tomorrow.', show: true, hello: true, time: 3800 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [up, stage]);

  /* remember where the hero stands, for next time */
  useEffect(() => {
    if (!playing) return undefined;
    const save = () => { const q = worldRef.current?.getPlayer(); if (q && playingRef.current) remember(LAST_KEY, JSON.stringify({ day: today(), x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10, heading: Math.round(q.heading * 100) / 100 })); };
    const id = setInterval(save, 5000), onHide = () => { if (document.hidden) save(); };
    document.addEventListener('visibilitychange', onHide); window.addEventListener('pagehide', save);
    return () => { save(); clearInterval(id); document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', save); };
  }, [playing]);

  /* what is near the hero, for the Explore window */
  useEffect(() => {
    if (!browse || !worldOn || !playing) return undefined;
    const ids = [...shops, ...fnbShops].map((x) => x.tenant_id);
    const measure = () => {
      const w = worldRef.current; if (!w) return;
      const dist = {};
      for (const id of ids) { const d = w.distanceTo(id); if (d !== null) dist[id] = d; }
      const order = Object.keys(dist).sort((a, b) => dist[a] - dist[b]);
      setNear((was) => (was.order.join() === order.join() && order.every((id) => Math.abs(was.dist[id] - dist[id]) < (docked || browsing ? 1 : 6)) ? was : { order, dist }));
    };
    measure();
    if (explore === 'full' && !docked) return undefined; // (the hero stands still behind it)
    const id = setInterval(measure, 1100);
    return () => clearInterval(id);
  }, [worldOn, playing, explore, docked, browsing, shops, fnbShops]);

  /* the first minute: walk, look, pick up a coin, visit a shop */
  const coachSteps = useMemo(() => COACH_STEPS.filter((x) => x.id !== 'coin' || (game.canCollect && game.drops.length > 0)), [game.canCollect, game.drops.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const coachStep = coach ? coachSteps[coach.at]?.id : null;
  const coached = useCallback((id) => {
    setCoach((c) => (c && !c.done && coachSteps[c.at]?.id === id ? { ...c, done: true } : c));
  }, [coachSteps]);
  useEffect(() => {
    if (!coach?.done) return undefined;
    const t = setTimeout(() => setCoach((c) => {
      if (!c) return c;
      if (c.at + 1 >= coachSteps.length) { remember(COACH_KEY, '1'); return null; }
      return { at: c.at + 1, done: false };
    }), 1100);
    return () => clearTimeout(t);
  }, [coach, coachSteps]);
  const walked = useRef(0), looked = useRef(0);
  useEffect(() => { // count a few steps, not one tap
    if (coachStep !== 'walk' || !hero || sheet) return undefined;
    const id = setInterval(() => { if (worldRef.current?.moving) walked.current += 1; if (walked.current >= 6) coached('walk'); }, 150);
    return () => clearInterval(id);
  }, [coachStep, hero, sheet, coached]);
  useEffect(() => {
    const on = (e) => { if (e.pointerType === 'touch') setTouch(true); else if (e.pointerType === 'mouse') setTouch(false); };
    window.addEventListener('pointerdown', on, true);
    return () => window.removeEventListener('pointerdown', on, true);
  }, []);

  /* what the world reports */
  handlers.current = {
    onReady: () => setEngine('ready'),
    onFailed: () => setEngine('failed'),
    onHeroTap: previewHero,
    onDistrictTap: (key) => {
      const d = DISTRICTS.find((x) => x.key === key);
      if (stage === 'island') { if (!d || d.status === 'soon') peek(key); else land(key); return; }
      if (key === here) return;
      if (d?.status === 'soon') { setSoonKey(key); setSheet('soon'); return; }
      hop(key);
    },
    onComingSoonTap: (key) => { setSoonKey(key); setSheet('soon'); },
    onStorefrontTap: (s) => { coached('visit'); setStoreId(s.tenant_id); setSheet('store'); worldRef.current?.focusStorefront(s.tenant_id, true); },
    onLeaseTap: (u) => { setLease(u); setSheet('lease'); worldRef.current?.focusLease(u.district, u.index); },
    onHopEnd: () => { const id = afterHop.current; afterHop.current = null; if (id) walkTo({ tenant_id: id }); },
    onPrompt: (p) => setPrompt(p),
    onLook: (turned) => { looked.current += turned; if (looked.current > 0.9) coached('look'); },
    onStallTap: (s) => { coached('visit'); setShopId(s.tenant_id); setSheet('stall'); worldRef.current?.focusStall(s.tenant_id); },
    onPlotTap: (p) => { setPlot(p); setSheet('plot'); worldRef.current?.focusPlot(p.slot); },
    onPadTap: () => setSheet('hop'),
    onCoinCollect: (c) => {
      // a coin pays what is left of today's limit at most
      const give = game.capLeft === null ? c.value : Math.min(c.value, game.capLeft);
      if (give <= 0) { worldRef.current?.confirmDrop(c.id); return; }
      coached('coin');
      popAt(fxRef.current, c.screen.x, c.screen.y, `+${give}`, give >= 5 || c.night);
      setBump((n) => n + 1);
      game.claimDrop({ id: c.id, value: give }).then((r) => {
        worldRef.current?.confirmDrop(c.id);
        celebrateUnlocks(r?.unlocked);
      }, (e) => {
        if (e.hint === 'drop_gone') { worldRef.current?.confirmDrop(c.id); return; }
        worldRef.current?.rejectDrop(c.id);
        push(e.message);
        if (e.hint === 'not_signed_in') game.reload();
      });
    },
    onCoinBlocked: () => {
      if (!signInShown.current) { signInShown.current = true; setSheet('signin'); return; }
      push('Sign in to collect Sellio Coins.', { action: { label: 'Sign in', onClick: () => linkAction('signIn') } });
    },
    onCanvasTap: () => {
      if (sheet === 'hero') return true;
      if (!sheet && explore !== 'peek' && !docked) { setExplore('peek'); return true; }
      if (!sheet) return false;
      closeSheet();
      return sheet !== 'stall' && sheet !== 'store' && sheet !== 'lease'; // after a shop's sheet, the tap still walks
    },
    onDistrictChange: (key) => { setHere(key); if (key && greeted.current && !(area.show && area.hello)) showArea(key); },
    onContextLost: () => setGfxLost(true),
  };

  /* actions */
  const visitedToday = (s) => !!s && !!game.profile?.visited_today?.includes(s.tenant_id);
  async function visit(s) {
    if (!s) return;
    const url = backend.links?.storefront?.(s.slug);
    const claim = game.canCollect && !s.mine && !visitedToday(s) && (game.profile?.visits_left ?? 0) > 0 && game.capLeft !== 0;
    if (claim) {
      setBusy(true);
      try {
        const r = await game.claimVisit(s);
        if (r.ok) {
          worldRef.current?.sfx.visit();
          chipPop(`+${r.value}`);
          push(`+${r.value} coins for today's visit to ${(s.name || '').trim()}`, { kind: 'reward' });
          celebrateUnlocks(r.unlocked);
        }
      } catch (e) { push(e.message); }
      finally { setBusy(false); }
    }
    if (url) setTimeout(() => go(url), claim ? 900 : 0);
    else push(`In Sellio, this opens ${(s.name || '').trim()}'s storefront.`);
  }

  const openStyle = useCallback(() => {
    if (!game.myShopId) return;
    setSheet('style');
    worldRef.current?.focusStall(game.myShopId, { alone: true });
    game.loadStall().catch((e) => push(e.message));
  }, [game, push]);
  const onPreview = useCallback((style) => {
    if (!game.myShopId) return;
    worldRef.current?.setStallStyle(game.myShopId, style || myShop?.style);
  }, [game.myShopId, myShop]);
  async function buy(item) {
    setBusy(true);
    try {
      const s = await game.buy(item.id);
      worldRef.current?.burstAtStall(game.myShopId);
      push(`Unlocked ${item.name}. It's on your stall now.`, { kind: 'reward' });
      celebrateUnlocks(s.unlocked);
      return true;
    } catch (e) { worldRef.current?.sfx.nope(); push(e.message); return false; }
    finally { setBusy(false); }
  }
  async function equip(item) {
    setBusy(true);
    try { await game.equip(item.id); worldRef.current?.sfx.tap(); push(`Saved. ${item.name} is on your stall.`); }
    catch (e) { push(e.message); }
    finally { setBusy(false); }
  }
  async function claimDaily() {
    setBusy(true);
    try {
      const before = game.profile?.balance ?? 0, r = await game.claimDaily();
      if (r.ok) {
        const got = Math.max(0, r.balance - before);
        if (got) chipPop(`+${got}`); worldRef.current?.celebrate();
        push(got ? `Day ${r.streak} reward: +${got} coin${got === 1 ? '' : 's'}` : `Day ${r.streak} counted. Today's coins are already done.`, { kind: 'reward' }); celebrateUnlocks(r.unlocked);
      }
    } catch (e) { push(e.message); }
    finally { setBusy(false); }
  }
  async function claimMission(m) {
    setBusy(true);
    try {
      const before = game.profile?.balance ?? 0, r = await game.claimMission(m.code);
      if (r.ok) {
        const got = Math.max(0, r.balance - before);
        if (got) chipPop(`+${got}`); worldRef.current?.celebrate();
        push(`${r.bonus ? 'All missions done' : 'Mission done'}${got ? `: +${got} coin${got === 1 ? '' : 's'}` : ". Today's coins are already done."}`, { kind: 'reward' });
      }
    } catch (e) { push(e.message); }
    finally { setBusy(false); }
  }
  function walkTo(s) {
    closeSheet();
    const fnbShop = fnbShops.some((x) => x.tenant_id === s.tenant_id);
    setTimeout(() => { if (fnbShop) worldRef.current?.walkToStorefront(s.tenant_id); else worldRef.current?.walkToStall(s.tenant_id); }, 50);
  }

  // "Take me there" in the Explore window: a hop first if the shop is in another district.
  function takeMeTo(target) {
    const id = target.shop_id, key = fnbShops.some((x) => x.tenant_id === id) ? 'fnb' : 'popup', away = worldRef.current?.distanceTo(id);
    if (away == null) { push(`${target.shop_name} has no shop on the island yet.`); return; }
    if (here !== key && away > 60) { afterHop.current = id; closeSheet(); worldRef.current?.hopTo(key); }
    else walkTo({ tenant_id: id });
  }
  // From a shop's card on Home's map: straight to its door, once the game is up.
  const walkedTo = useRef(null);
  useEffect(() => {
    if (!walkToShop || walkedTo.current === walkToShop || !up || !playing || !ready || !hero) return undefined;
    walkedTo.current = walkToShop;
    const id = setTimeout(() => takeMeTo(walkToShop), 500);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walkToShop, up, playing, ready, hero]);
  function openItem(item) {
    const url = backend.links?.listing?.(item.id);
    if (url) go(url);
    else push(`In Sellio, this opens the listing: ${item.name}.`);
  }

  /* the main button changes with who is playing */
  const primary = useMemo(() => {
    // (before Pop-up Street opens, only people without a shop see it closed)
    if (closed) return { label: 'Open a free shop', icon: 'shop', onClick: () => linkAction(viewer === 'guest' ? 'join' : 'openShop') };
    if (viewer === 'guest') return { label: 'Sign in to collect', icon: 'signin', onClick: () => setSheet('signin') };
    if (viewer === 'owner') return { label: 'Style my stall', icon: 'style', onClick: openStyle };
    if (viewer === 'owner-not-live') return { label: 'Finish my shop', icon: 'shop', onClick: () => linkAction('shopSetup') };
    return { label: "Today's rewards", icon: 'daily', onClick: () => setSheet('daily') };
  }, [closed, viewer, linkAction, openStyle]);

  const p = game.profile;
  const goal = nextGoal({ profile: p, signedIn: !!game.user, closed, capLeft: game.capLeft });
  const levelProgress = p?.next_level_at ? Math.min(1, p.lifetime / p.next_level_at) : 1;
  const visitPays = game.capLeft === null ? (p?.visit_reward ?? 2) : Math.min(p?.visit_reward ?? 2, Math.max(game.capLeft, 1));
  const soonDistrict = DISTRICTS.find((d) => d.key === soonKey) || null;
  const leaseDistrict = DISTRICTS.find((d) => d.key === lease?.district) || null;
  const list = here === 'fnb' ? { title: 'Storefronts on the boulevard', items: fnbShops }
    : here === 'popup' ? { title: 'Stalls on the street today', items: shops }
      : here === 'retail' || here === 'services' ? null
        : { title: 'Cafés and restaurants', items: fnbShops };

  const ui = (
    <div className={`pw${shell ? ' in-app' : ''}${playing ? '' : ' quiet'}${docked ? ' aside' : ''}${sheet === 'style' ? ' styling' : ''}`} ref={rootRef} style={{ '--strip': `${strip}px` }} data-pull-refresh-block>
      <div className="pw-stage" ref={stageRef} data-no-edge-swipe />
      <div className="pw-fx" ref={fxRef} aria-hidden="true" />
      {playing && (
        <>
          <Hud onMap={() => setSheet('hop')} mapRef={setMini} place={PLACE_NAMES[here] || 'Exploring'} balance={game.balance ?? 0} level={p?.level ?? 1} levelProgress={levelProgress}
            showSignIn={!game.user && !closed} canEarn={!!p} claimable={game.claimable && game.capLeft !== 0} onCoins={() => setSheet('daily')}
            onSignIn={() => setSheet('signin')} bumpKey={bump}>
            {hero && <GoalPill goal={goal} onClick={() => setSheet(game.user ? 'daily' : 'signin')} />}
          </Hud>
          {game.mode === 'preview' && !sheet && here === 'popup' && <div className="pw-preview-tag">Preview · only shop owners see the street until it opens</div>}
          <AreaTitle {...area} />
          {hero && (
            <div className="pw-hands">
              {touch ? <Joystick nudge={coachStep === 'walk' && !coach?.done} onMove={(x, y) => worldRef.current?.setStick(x, y)} onTap={(x, y) => worldRef.current?.tapAt(x, y)} /> : <KeyHints />}
              {coach && !sheet && <Coach steps={coachSteps} at={coach.at} done={coach.done} touch={touch} onSkip={() => { remember(COACH_KEY, '1'); setCoach(null); }} />}
              <ActionBar prompt={sheet ? null : prompt} primary={primary} onPrompt={() => worldRef.current?.usePrompt()} onRecentre={() => worldRef.current?.recentre()} onHelp={() => setSheet('help')} />
            </div>
          )}
        </>
      )}
      <Toasts toasts={toasts} dismiss={dismiss} />

      <StallSheet open={sheet === 'stall'} shop={shop} onClose={closeSheet} onVisit={() => visit(shop)} onStyle={openStyle} busy={busy}
        signedIn={!!game.user} canEarn={game.canCollect} visited={visitedToday(shop)} visitsLeft={p?.visits_left ?? 0} reward={visitPays} capLeft={game.capLeft} />
      <StorefrontSheet open={sheet === 'store'} shop={store} onClose={closeSheet} onVisit={() => visit(store)} busy={busy}
        signedIn={!!game.user} canEarn={game.canCollect} visited={visitedToday(store)} visitsLeft={p?.visits_left ?? 0} reward={visitPays} capLeft={game.capLeft} />
      <LeaseSheet open={sheet === 'lease'} district={leaseDistrict} unit={lease ? lease.index + 1 : 0} reserved={lease?.reserved} onClose={closeSheet} onAction={linkAction} />
      <HeroSheet open={sheet === 'hero'} value={heroPreview} known={suggestedHero} busy={busy} onPick={previewHero} onChoose={chooseHero} />
      <ComingSoonSheet open={sheet === 'soon'} district={soonDistrict} onClose={closeSheet} onLook={() => { closeSheet(); if (soonKey) peek(soonKey); }} />
      <HopSheet open={sheet === 'hop'} onClose={closeSheet} districts={hopList} here={here} onHop={hop}
        onPeek={(k) => { closeSheet(); setSoonKey(k); peek(k); }} onOverview={overview} list={list} onWalk={walkTo} />
      <StylePanel open={sheet === 'style'} stall={game.stall} shopName={myShop?.name || ''} balance={game.balance ?? 0} busy={busy}
        onClose={closeSheet} onPreview={onPreview} onBuy={buy} onEquip={equip} />
      <DailyPanel open={sheet === 'daily'} profile={p} busy={busy} capLeft={game.capLeft} dailyCap={game.dailyCap} onClose={closeSheet} onClaimDaily={claimDaily} onClaimMission={claimMission} />
      <HelpSheet open={sheet === 'help'} onClose={closeSheet} touch={touch} themeChoice={themeChoice} onTheme={(v) => { setThemeChoice(v); remember(TIME_KEY, v === 'auto' ? null : v); }}
        sound={sound} onSound={(on) => { worldRef.current?.sfx.setEnabled(on); setSound(on); }}
        saver={saver} onSaver={(on) => { worldRef.current?.setQuality(on ? 'saver' : 'auto'); setSaver(on); remember(SAVER_KEY, on ? 'on' : null); }}
        follow={follow} onFollow={(on) => { worldRef.current?.setFollow(on); setFollow(on); remember(FOLLOW_KEY, on ? 'on' : 'off'); }}
        startIn={startIn} onStartIn={(v) => { setStartIn(v); setOpensIn(v); }}
        signedIn={!!game.user} dailyCap={game.dailyCap} visitReward={p?.visit_reward ?? 2} hero={hero ? heroNow : null} mockup={mockup} />
      <PlotSheet open={sheet === 'plot'} plot={plot} viewer={viewer} minShops={street?.min_shops ?? 30} liveCount={street?.shops_live ?? 0}
        onClose={closeSheet} onAction={linkAction} />
      <SignInSheet open={sheet === 'signin'} onClose={closeSheet} onAction={(k) => linkAction(k === 'signin' ? 'signIn' : 'join')} />

      {stage === 'island' && <IslandView onBack={backToGame} />}
      {playing && browse && (
        <ExploreWindow at={explore} onAt={setExplore} docked={docked} items={game.items} near={near} place={PLACE_NAMES[here]} kinds={kinds} browse={browse}
          onGo={takeMeTo} onOpen={openItem} onBrowse={onBrowse} picture={picture} start={keptExplore} onLeave={leaveExplore} />
      )}
      {shell?.({ home, say: push })}
      {!ready && engine !== 'failed' && <Loading error={failed ? game.loadError || 'Check your connection and try again.' : null} onRetry={() => game.reload()} onBrowse={onBrowse && (() => onBrowse({}))} />}
      {gfxLost && (
        <div className="pw-overlay" role="alert">
          <div>Graphics paused while the device recovers.<button type="button" className="pw-primary sm" onClick={() => window.location.reload()}>Reload Sellio World</button></div>
        </div>
      )}
    </div>
  );
  return typeof document === 'undefined' ? null : createPortal(ui, document.body);
}
