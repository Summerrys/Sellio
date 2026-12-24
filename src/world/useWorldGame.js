import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { streetGeometry } from './engine/constants';
import { rng, hashSeed } from './engine/kit';
import { loadHero, saveHero } from './engine/characters';
import { keepAnswers, keptAnswers, dropWorld } from './keep';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLAIM_GAP_MS = 340; // the server allows one pickup every 300 ms

function sgNow() {
  const d = new Date();
  return new Date(d.getTime() + (8 * 60 + d.getTimezoneOffset()) * 60000);
}
const sgDay = () => { const s = sgNow(); return `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, '0')}-${String(s.getDate()).padStart(2, '0')}`; };
const hm = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + m; };

// Coins a signed-out visitor can see but not pick up (they hop and ask the
// visitor to sign in). Placed like the server does, one per band.
function guestDrops(layout, shopCount) {
  const g = streetGeometry(layout, shopCount);
  const r = rng(hashSeed(`guest:${sgDay()}`));
  const n = 15;
  return Array.from({ length: n }, (_, i) => ({
    id: `guest-${i}`, x: (r() * 2 - 1) * g.x, z: g.zmin + (i + 0.15 + r() * 0.7) * (g.zmax - g.zmin) / n,
    value: r() < 0.6 ? 1 : 2, night: false, // street coins are worth 1 or 2 (Alvin, 24 Nov 2026)
  }));
}

/**
 * Game state and server calls for Sellio World. The server decides every
 * reward; this hook keeps the latest answers, queues coin pickups so they
 * reach the server in walking order, and shows coins in flight right away.
 *
 * There is a daily limit (Alvin, 24 Nov 2026: 30 coins a day). The server
 * counts everything earned by playing towards it: street coins, shop visits,
 * missions and the daily reward. It sends what is left (cap_left; null when
 * there is no limit); `capLeft` here is that, less the coins still on their
 * way to the server. At zero the rest of today's coins leave the street.
 *
 * Back from another page of Sellio it starts from the last answers (keep.js)
 * and asks again behind them.
 */
export function useWorldGame(backend) {
  const [kept] = useState(keptAnswers);
  const [phase, setPhase] = useState(kept ? 'ready' : 'loading');
  const [loadError, setLoadError] = useState(null);
  const [user, setUser] = useState(kept ? kept.user : undefined);
  const [street, setStreet] = useState(kept ? kept.street : null);
  const [fnb, setFnb] = useState(kept ? kept.fnb : null); // { shops, reserved }
  const [items, setItems] = useState(kept ? kept.items : null); // what the shops sell, for the Explore window (null: loading)
  const [profile, setProfile] = useState(kept ? kept.profile : null);
  const [sessionError, setSessionError] = useState(null);
  const [pending, setPending] = useState(0);
  const [capPending, setCapPending] = useState(0);
  const [stall, setStall] = useState(null);
  const [levelUp, setLevelUp] = useState(null);
  const [deviceHero, setDeviceHero] = useState(loadHero);
  const queue = useRef(Promise.resolve());
  const lastClaim = useRef(0);
  const profileRef = useRef(null);
  profileRef.current = profile;
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const mode = !street ? 'closed' : street.open ? 'open' : street.preview ? 'preview' : 'closed';
  const myShopId = profile?.my_shop || street?.shops?.find((s) => s.mine)?.tenant_id || null;
  const myStallOnStreet = !!street?.shops?.some((s) => s.tenant_id === myShopId);

  const loadSession = useCallback(async () => {
    const [p, e] = await backend.session().then((r) => [r, null], (error) => [null, error]);
    if (!alive.current) return null;
    if (p) setProfile(p);
    setSessionError(p ? null : e.hint || 'unknown');
    return p;
  }, [backend]);

  // quiet: behind the last answers, which stay if this fails.
  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) { setPhase('loading'); setLoadError(null); keepAnswers(null); dropWorld(); }
    try {
      const u = await backend.getUser();
      if (quiet && (u?.id || null) !== (kept?.user?.id || null)) { if (alive.current) load(); return; }
      backend.getItems?.().then((list) => { if (alive.current) setItems(Array.isArray(list) ? list : []); }, () => { if (alive.current && !quiet) setItems([]); });
      // The F&B District is optional: if it cannot load, its plots stay empty.
      const [s, d, p] = await Promise.all([
        backend.getStreet(), backend.getDistrict('fnb').catch(() => null), u ? backend.session().catch(() => null) : null,
      ]);
      if (!alive.current) return;
      setUser(u); setStreet(s); setFnb({ shops: Array.isArray(d?.shops) ? d.shops : [], reserved: d?.reserved || [] });
      if (!u || !(s.open || s.preview)) setProfile(null);
      else if (p) { setProfile(p); setSessionError(null); }
      else await loadSession(); // (asked once more: it says why)
      if (alive.current) setPhase('ready');
    } catch (e) {
      if (!alive.current || quiet) return;
      setLoadError(e.message || 'Something went wrong.');
      setPhase('error');
    }
  }, [backend, loadSession, kept]);

  useEffect(() => { load({ quiet: !!kept }); }, [load, kept]);
  useEffect(() => { if (phase === 'ready') keepAnswers({ user, street, fnb, items, profile }); }, [phase, user, street, fnb, items, profile]);

  // Signing in or out (here or in another tab) reloads the street.
  const userRef = useRef(undefined);
  userRef.current = user;
  useEffect(() => {
    let unsub = null, cancelled = false;
    Promise.resolve(backend.onAuthChange?.((u) => {
      const cur = userRef.current;
      if (cur === undefined) return; // the first load reads the session itself
      if ((u?.id || null) !== (cur?.id || null)) load();
    })).then((fn) => { if (cancelled) fn?.(); else unsub = fn; });
    return () => { cancelled = true; unsub?.(); };
  }, [backend, load]);

  // A new Singapore day brings new coins and missions; night market hours
  // add bonus coins. Check once a minute and when the tab comes back.
  useEffect(() => {
    const check = () => {
      const p = profileRef.current; if (!p || document.hidden) return;
      const now = sgNow(), mins = now.getHours() * 60 + now.getMinutes();
      const night = p.night && mins >= hm(p.night.start) && mins < hm(p.night.end);
      if (p.day !== sgDay() || (night && !p.night.active)) loadSession();
    };
    const id = setInterval(check, 60000);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', check); };
  }, [loadSession]);

  // Applies a reward answer: new balance, mission progress, new achievements.
  const applyEarn = useCallback((r) => {
    setProfile((p) => {
      if (!p || !r) return p;
      const gained = typeof r.balance === 'number' ? Math.max(0, r.balance - p.balance) : 0;
      const lifetime = p.lifetime + gained;
      // an answer without cap_left (missions, the daily reward): work it out
      const left = typeof p.cap_left === 'number' && r.cap_left === undefined && r.counts ? Math.max(0, p.cap_left - gained) : p.cap_left;
      const unlocked = new Set((r.unlocked || []).map((a) => a.code));
      return {
        ...p,
        balance: typeof r.balance === 'number' ? r.balance : p.balance,
        lifetime,
        missions: r.missions || p.missions,
        cap_left: typeof r.cap_left === 'number' ? r.cap_left : r.ok === false && r.reason === 'daily_limit' ? 0 : left,
        achievements: unlocked.size ? p.achievements.map((a) => (unlocked.has(a.code) ? { ...a, unlocked: true } : a)) : p.achievements,
      };
    });
  }, []);
  // Explorer level-up: celebrate now, then take the next threshold from the server.
  useEffect(() => {
    if (profile && profile.next_level_at != null && profile.lifetime >= profile.next_level_at) {
      const lvl = profile.level + 1;
      setProfile((p) => (p ? { ...p, level: lvl, next_level_at: null } : p));
      setLevelUp(lvl);
      loadSession();
    }
  }, [profile, loadSession]);

  const claimDrop = useCallback((drop) => {
    setPending((n) => n + drop.value); setCapPending((n) => n + drop.value);
    const job = queue.current.then(async () => {
      const gap = CLAIM_GAP_MS - (Date.now() - lastClaim.current);
      if (gap > 0) await sleep(gap);
      for (let attempt = 1; ; attempt++) {
        try {
          const r = await backend.claimDrop(drop.id);
          lastClaim.current = Date.now();
          return r;
        } catch (e) {
          // Network timing can make an honest walk look too quick; the
          // allowance grows with time, so waiting and retrying is safe.
          if (e.hint === 'too_fast' && attempt <= 4) { await sleep(350 * attempt); continue; }
          if (e.hint === 'too_far' && attempt <= 3) { await sleep(700 * 2 ** (attempt - 1)); continue; }
          if (e.hint === 'network' && attempt <= 2) { await sleep(1200 * attempt); continue; }
          throw e;
        }
      }
    });
    queue.current = job.catch(() => {});
    return job.then((r) => {
      if (!alive.current) return r;
      setPending((n) => n - drop.value); setCapPending((n) => n - drop.value);
      applyEarn(r);
      setProfile((p) => (p ? { ...p, drops: p.drops.filter((d) => d.id !== drop.id) } : p));
      return r;
    }, (e) => {
      if (alive.current) {
        setPending((n) => n - drop.value); setCapPending((n) => n - drop.value);
        if (e.hint === 'drop_gone') setProfile((p) => (p ? { ...p, drops: p.drops.filter((d) => d.id !== drop.id) } : p));
      }
      throw e;
    });
  }, [backend, applyEarn]);

  const claimVisit = useCallback(async (shop) => {
    const r = await backend.claimVisit(shop.tenant_id);
    if (r.ok) {
      applyEarn(r);
      setProfile((p) => (p ? { ...p, visits_left: Math.max(0, p.visits_left - 1), visited_today: [...(p.visited_today || []), shop.tenant_id] } : p));
    } else if (r.reason === 'already') {
      setProfile((p) => (p && !p.visited_today?.includes(shop.tenant_id) ? { ...p, visited_today: [...(p.visited_today || []), shop.tenant_id] } : p));
    } else if (r.reason === 'daily_cap') setProfile((p) => (p ? { ...p, visits_left: 0 } : p));
    else if (r.reason === 'daily_limit') setProfile((p) => (p ? { ...p, cap_left: 0 } : p));
    return r;
  }, [backend, applyEarn]);

  const claimDaily = useCallback(async () => {
    const r = await backend.claimDaily();
    if (r.ok) {
      applyEarn({ ...r, counts: true });
      setProfile((p) => (p ? { ...p, streak: { ...p.streak, current: r.streak, best: Math.max(p.streak.best, r.streak), claimed_today: true } } : p));
    } else if (r.reason === 'already') setProfile((p) => (p ? { ...p, streak: { ...p.streak, claimed_today: true } } : p));
    return r;
  }, [backend, applyEarn]);

  const claimMission = useCallback(async (code) => {
    const r = await backend.claimMission(code);
    if (r.ok) { applyEarn({ ...r, counts: true }); setProfile((p) => (p ? { ...p, missions_all_claimed: p.missions_all_claimed || r.bonus > 0 } : p)); }
    return r;
  }, [backend, applyEarn]);

  // The hero is chosen once. A signed-in player's hero is the one kept with
  // the account. A hero remembered on this device, from before signing in or
  // from somebody else's account, is only a suggestion then; signed out, or
  // while the account can't be reached, it is the one to play as.
  const account = user ? profile : null;
  const hero = account ? account.hero || null : deviceHero;
  const suggestedHero = account && !account.hero ? deviceHero : null;
  const accountHero = account?.hero || null;
  useEffect(() => { if (accountHero) { saveHero(accountHero); setDeviceHero(accountHero); } }, [accountHero]);
  const chooseHero = useCallback(async (id) => {
    if (hero) return hero;
    const r = user && backend.chooseHero ? await backend.chooseHero(id) : { hero: id };
    const kept = r?.hero || id; // the server keeps the first choice, whichever device made it
    saveHero(kept);
    if (alive.current) { setDeviceHero(kept); setProfile((p) => (p ? { ...p, hero: kept } : p)); }
    return kept;
  }, [backend, user, hero]);

  // Owner's stall: catalogue, unlocked items, level.
  const applyStall = useCallback((s) => {
    setStall(s);
    setProfile((p) => (p ? { ...p, balance: s.balance } : p));
    setStreet((st) => (st ? { ...st, shops: st.shops.map((x) => (x.tenant_id === s.tenant_id ? { ...x, style: s.style } : x)) } : st));
    if (s.unlocked?.length) applyEarn({ balance: s.balance, unlocked: s.unlocked });
  }, [applyEarn]);
  const loadStall = useCallback(async () => {
    if (!myShopId) return null;
    const s = await backend.myStall(myShopId);
    if (alive.current) { setStall(s); setProfile((p) => (p ? { ...p, balance: s.balance } : p)); }
    return s;
  }, [backend, myShopId]);
  const buy = useCallback(async (itemId) => {
    const s = await backend.buy(myShopId, itemId);
    if (alive.current) applyStall(s);
    return s;
  }, [backend, myShopId, applyStall]);
  const equip = useCallback(async (itemId) => {
    const s = await backend.equip(myShopId, itemId);
    if (alive.current) applyStall(s);
    return s;
  }, [backend, myShopId, applyStall]);

  const capLeft = profile && typeof profile.cap_left === 'number' ? Math.max(0, profile.cap_left - capPending) : null;
  const drops = useMemo(() => {
    if (profile) return capLeft === 0 ? [] : profile.drops || [];
    if (user === null && street && street.open) return guestDrops(street.layout, street.shops.length);
    return [];
  }, [profile, user, street, capLeft]);

  const claimable = !!profile && (
    (!profile.streak.claimed_today) ||
    profile.missions.some((m) => !m.claimed && m.progress >= m.target)
  );

  return {
    phase, loadError, reload: load, refreshSession: loadSession,
    user, street, fnb, mode, profile, sessionError,
    balance: profile ? profile.balance + pending : null,
    pending, drops, canCollect: !!profile,
    capLeft, dailyCap: profile?.daily_cap ?? null,
    myShopId, myStallOnStreet, stall,
    levelUp, clearLevelUp: () => setLevelUp(null),
    claimable, hero, suggestedHero, chooseHero, items,
    claimDrop, claimVisit, claimDaily, claimMission, loadStall, buy, equip,
  };
}
