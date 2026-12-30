import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { getSupabase } from '@/lib/supabaseClient';
import { useAppUser } from '@/lib/AppUserContext';
import { useAppText } from '@/lib/appText';
import { rememberReturnPath } from '@/lib/authNavigation';
import { useLikesFor } from '@/lib/likes';
import { useRatingSummaries } from '@/lib/ratings';
import { detectExploreCountry, keptDetectedCountry, loadExploreCountry } from '@/lib/exploreSearch';
import { kindsCopy, visibleKinds } from '@/lib/exploreKinds';
import { keepSnapshot, loadSnapshot } from '@/lib/offlineStore';
import { ItemCard, KINDS, MerchantCard } from '@/pages/Explore';
import { TakeMe } from '@/world/ui/ExploreWindow';

// NOT USED since 30 Dec 2026 (see WorldHome.jsx).
//
// What is for sale, inside the game's Explore window (src/world/ui/ExploreWindow.jsx): Explore's
// own listings, categories and cards, in the country Explore shows, a page at a time, and under
// each card whose shop is on the island "Take me there". Its filters, suggestions and location
// are on Explore's own page, which the window's filter button opens.
const PAGE_SIZE = 24;
const KEEP_MS = 10 * 60 * 1000;

// The country Explore shows here (its location pin's choice, else where the visitor is).
export function useExploreCountry() {
  const [choice] = useState(loadExploreCountry);
  const [detected, setDetected] = useState(keptDetectedCountry); // undefined: not known yet
  useEffect(() => {
    if (choice !== 'auto') return undefined;
    let gone = false;
    detectExploreCountry().then((found) => {
      if (!gone) setDetected((was) => (found !== undefined ? found : was === undefined ? null : was));
    });
    return () => { gone = true; };
  }, [choice]);
  const country = choice === 'auto' ? detected || null : choice === 'all' ? null : choice;
  return { country, pending: choice === 'auto' && detected === undefined };
}
export const WorldCountry = createContext({ country: null, pending: false });

// Explore's categories, as [key, label]: those with something listed in that country.
export function useBrowseKinds({ country, pending }) {
  const { t } = useAppText('explore');
  const [listed, setListed] = useState(() => loadSnapshot(kindsCopy(country))?.data ?? null);
  useEffect(() => {
    if (pending) return undefined;
    let gone = false;
    (async () => {
      const supabase = await getSupabase();
      const { data, error } = await supabase.rpc('explore_kinds', country ? { p_country: country } : {});
      if (gone || error || !Array.isArray(data)) return;
      setListed(data);
      keepSnapshot(kindsCopy(country), data);
    })().catch(() => { /* every category shows */ });
    return () => { gone = true; };
  }, [country, pending]);
  return useMemo(() => visibleKinds(KINDS, listed).map(({ key, label }) => [key, t(label)]), [listed, t]);
}

async function fetchPage({ search, kind, country }, offset) {
  const supabase = await getSupabase();
  const page = { p_search: search || null, p_limit: PAGE_SIZE, p_offset: offset, ...(country ? { p_country: country } : {}) };
  const { data, error } = kind === 'merchants'
    ? await supabase.rpc('explore_merchants', page)
    : await supabase.rpc('explore_search', { ...page, p_kind: kind === 'all' ? null : kind, p_sort: 'best' });
  if (error) throw error;
  return data || [];
}
const idOf = (row) => row.product_id || row.shop_id;

// The list as it was, for coming back from a listing.
let last = null; // { key, rows, more, total, at }

export default function WorldBrowse({ query, kind, scroller, away, onTake }) {
  const { t } = useAppText('explore');
  const navigate = useNavigate();
  const { appUser } = useAppUser() || {};
  const { country, pending } = useContext(WorldCountry);
  const [search, setSearch] = useState(query.trim());
  useEffect(() => {
    const id = setTimeout(() => setSearch(query.trim()), query.trim() ? 300 : 0);
    return () => clearTimeout(id);
  }, [query]);

  const key = JSON.stringify([kind, country, search]);
  const [again, setAgain] = useState(0);
  const [list, setList] = useState(() => (last?.key === key && Date.now() - last.at < KEEP_MS ? { ...last, status: 'ready' } : { key, rows: [], more: false, total: null, status: 'loading' }));
  const loaded = useRef(list.status === 'ready' ? key : null);
  useEffect(() => {
    if (pending || loaded.current === key) return undefined;
    let gone = false;
    setList((was) => ({ ...was, status: 'loading' }));
    fetchPage({ search, kind, country }, 0).then((rows) => {
      if (gone) return;
      loaded.current = key;
      setList({ key, rows, more: rows.length === PAGE_SIZE, total: kind === 'merchants' ? rows.length : Number(rows[0]?.total_count) || 0, status: 'ready' });
    }, (error) => {
      if (gone) return;
      console.warn('Explore in Sellio World:', error?.message || error);
      setList({ key, rows: [], more: false, total: null, status: 'error' });
    });
    return () => { gone = true; };
  }, [key, pending, again]);
  useEffect(() => { if (list.status === 'ready') last = { key: list.key, rows: list.rows, more: list.more, total: list.total, at: Date.now() }; }, [list]);

  /* the next page, as the end of the list comes near */
  const end = useRef(null), busy = useRef(false);
  const { rows, more, status } = list;
  const current = status === 'ready' && list.key === key;
  useEffect(() => {
    const node = end.current;
    if (!node || !more || !current) return undefined;
    const watch = new IntersectionObserver((entries) => {
      if (busy.current || !entries.some((e) => e.isIntersecting)) return;
      busy.current = true;
      fetchPage({ search, kind, country }, rows.length).then((next) => {
        setList((was) => {
          if (was.key !== key) return was;
          const have = new Set(was.rows.map(idOf));
          return { ...was, rows: [...was.rows, ...next.filter((r) => !have.has(idOf(r)))], more: next.length === PAGE_SIZE };
        });
      }, () => { /* tried again as they scroll */ }).finally(() => { busy.current = false; });
    }, { root: scroller.current, rootMargin: '600px 0px' });
    watch.observe(node);
    return () => watch.disconnect();
  }, [more, current, key, rows.length]);

  /* the cards' hearts and ratings, as on Explore */
  const shown = kind === 'merchants' ? [] : rows;
  useLikesFor(shown.map((r) => r.product_id), appUser?.id || null);
  const [ratings] = useRatingSummaries(rows.map((r) => r.shop_id));
  const signInToLike = useCallback((productId) => {
    rememberReturnPath(`/explore?like=${encodeURIComponent(productId)}`);
    toast.info(t('Log in to like listings.'));
    navigate('/Auth');
  }, [navigate, t]);

  const label = KINDS.find((k) => k.key === kind)?.label;
  const heading = search ? (list.total === 1 ? t('1 listing') : t('{count} listings', { count: list.total ?? 0 }))
    : kind === 'all' ? t('Everything for sale') : label ? t(label) : '';
  const cards = current && (rows[0]?.product_id ? 'items' : 'merchants');
  return (
    <div data-testid="world-browse" aria-busy={!current && status !== 'error'}>
      <h3>{current || !search ? heading : ' '}</h3>
      {!current && status !== 'error' && (
        <div className="ex-grid" role="status" aria-label={t('Loading listings')}>{[0, 1, 2, 3].map((i) => <span key={i} className="ex-card ex-ghost" />)}</div>
      )}
      {status === 'error' && (
        <p className="ex-none">{t('We couldn’t load listings just now.')}<br /><button type="button" className="ex-take" onClick={() => setAgain((n) => n + 1)}>{t('Try again')}</button></p>
      )}
      {current && rows.length === 0 && <p className="ex-none">{search ? t('Nothing found for “{search}”. Try another word.', { search }) : t('Nothing matches yet.')}</p>}
      {cards && rows.length > 0 && (
        <div className={cards === 'items' ? 'ex-grid' : 'ex-rows'}>
          {rows.map((row) => (
            <div key={idOf(row)} className="ex-card">
              {cards === 'items'
                ? <ItemCard item={row} rating={ratings[row.shop_id]} signedIn={!!appUser} onNeedSignIn={signInToLike} />
                : <MerchantCard shop={row} rating={ratings[row.shop_id]} />}
              <TakeMe away={away(row.shop_id)} onClick={() => onTake(row)} />
            </div>
          ))}
        </div>
      )}
      <div ref={end} style={{ height: 1 }} />
    </div>
  );
}
