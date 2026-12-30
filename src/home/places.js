import { useEffect, useMemo, useRef, useState } from 'react';
import { withoutBlocked } from '@/lib/blockedList';
import { getSupabase } from '@/lib/supabaseClient';
import { keepSnapshot, loadSnapshot } from '@/lib/offlineStore';
import { metres } from './geo';
import { farWords, iconOf, openWords, TRADES, tradeOf } from './words';

// The shops on Home's map and what is for sale near the person. Two questions to the database:
//   explore_places: the shops that have put themselves on the map, with what the map needs of each;
//   explore_near: listings, nearest shop first.
// Where the database doesn't have them yet, the map shows no shops and the listings are Explore's own.
const missing = new Set(); // questions the database didn't know, not asked again until Sellio is opened anew
const unknown = (error) => error?.code === 'PGRST202' || error?.code === '42883';
async function ask(name, args) {
  if (missing.has(name)) return null;
  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc(name, args);
  if (error) { if (unknown(error)) { missing.add(name); return null; } throw error; }
  return data || [];
}

const COPY = 'home:places', FRESH_MS = 5 * 60 * 1000;
const lists = new Map(); // what was for sale near them, for coming back: key -> { rows, at }
let last = null; // { rows, at }
const waiting = new Set();
/** A shop has just set, moved or removed its place, or this person has blocked or unblocked one: ask again. */
export function placesChanged() { last = null; lists.clear(); for (const again of waiting) again(); }

/** The shops with a place, as the database gives them (the last answer at once, then a new one). */
export function usePlaceRows() {
  const [rows, setRows] = useState(() => last?.rows ?? loadSnapshot(COPY)?.data ?? null);
  const [turn, setTurn] = useState(0);
  useEffect(() => { const again = () => setTurn((n) => n + 1); waiting.add(again); return () => { waiting.delete(again); }; }, []);
  useEffect(() => {
    if (last && Date.now() - last.at < FRESH_MS) return undefined;
    let gone = false;
    ask('explore_places', {}).then((data) => {
      const list = Array.isArray(data) ? data : [];
      last = { rows: list, at: Date.now() };
      keepSnapshot(COPY, list);
      if (!gone) setRows(list);
    }).catch((error) => { console.warn('The shops on the map failed:', error?.message || error); if (!gone) setRows((was) => was || []); });
    return () => { gone = true; };
  }, [turn]);
  return useMemo(() => withoutBlocked(rows, (row) => row.id), [rows, turn]); // (the phone's copy can be from before a seller was blocked)
}

/** A shop as Home shows it: how far, what it sells, whether it is open. */
export function toPlace(row, you, t) {
  const type = row.type === 'merchant' ? 'merchant' : 'home', trade = type === 'merchant' ? tradeOf(row.industry) : null, kinds = row.kinds || [];
  const at = Number.isFinite(row.lng) && Number.isFinite(row.lat) ? [row.lng, row.lat] : null, away = you && at ? metres(you, at) : null;
  const exact = row.exact !== false; // (false: by area only, as home sellers' places were kept until 30 Dec 2026)
  return {
    id: row.id, slug: row.slug, name: String(row.name || '').trim(), logo: row.logo_url || null, type, kinds: ['all', type === 'home' ? 'home' : 'merchants', ...kinds],
    icon: iconOf({ name: row.name || '', type, trade, kinds }), what: type === 'home' ? t('Home seller') : trade ? t(TRADES[trade]) : null, area: row.area || null, open: openWords(row, t),
    country: row.country || null, at, metres: away, exact, away: away == null ? null : farWords(away, !exact, t), lot: !!row.in_world, picks: Array.isArray(row.picks) ? row.picks : [], currency: row.currency || null,
  };
}

const LIMIT = 14, ASK = 40, EACH = 4; // (how many the row has; how many it chooses from; how many of one shop before the others have had their turn)
/** What is for sale near them in a category and a country: null while it loads. */
export function useNearItems({ kind, country, pending, you, places }) {
  // (a little over a hundred metres is near enough for this, and all that leaves the phone)
  const lat = you ? Math.round(you[1] * 1000) / 1000 : null, lng = you ? Math.round(you[0] * 1000) / 1000 : null;
  const key = JSON.stringify([kind, country, lat, lng]);
  const [list, setList] = useState(() => (Date.now() - (lists.get(key)?.at || 0) < FRESH_MS ? { key, rows: lists.get(key).rows } : { key: null, rows: null }));
  const shown = useRef(list.key);
  useEffect(() => {
    if (pending || shown.current === key) return undefined;
    let gone = false;
    (async () => {
      const where = country ? { p_country: country } : {}, what = kind === 'all' ? {} : { p_kind: kind };
      let rows = lat === null ? null : await ask('explore_near', { p_lat: lat, p_lng: lng, ...what, ...where, p_limit: ASK });
      if (!rows) {
        const supabase = await getSupabase();
        const { data, error } = await supabase.rpc('explore_search', { p_sort: 'best', ...what, ...where, p_limit: ASK });
        if (error) throw error;
        rows = data || [];
      }
      return rows;
    })().then((rows) => {
      lists.set(key, { rows, at: Date.now() });
      if (!gone) { shown.current = key; setList({ key, rows }); }
    }, (error) => { console.warn('What is near failed:', error?.message || error); if (!gone) setList((was) => ({ ...was, rows: was.rows || [] })); });
    return () => { gone = true; };
  }, [key, pending]); // (key holds the rest)
  return useMemo(() => {
    if (!list.rows) return null;
    // nearest first where the shop's place is known, and no shop fills the row
    const by = new Map((places || []).map((s) => [s.id, s.metres])), seen = {};
    return list.rows.map((row, i) => { const n = (seen[row.shop_id] = (seen[row.shop_id] || 0) + 1), away = by.get(row.shop_id); return { row, score: (away ?? 1e8 + i * 1000) + (n - 1) * 420 + (n > EACH ? 2e8 : 0) }; })
      .sort((a, b) => a.score - b.score).slice(0, LIMIT).map((x) => x.row);
  }, [list.rows, places]);
}
