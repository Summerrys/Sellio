import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronUp, Footprints, Gamepad2, Search, SlidersHorizontal, X } from 'lucide-react';
import { formatMoney } from '@/lib/money';

// Explore, as a small window over the game. While you play it is a strip of
// what is for sale around your hero; pull it up to browse, and all the way up
// for the whole list. It looks like Explore does in the app (the search ring,
// the category tabs, the item cards), plus one thing only the world can do:
// "Take me there" walks your hero to the shop.
//
// On phones it slides up from the bottom bar and has three heights. On wide
// screens it is a card at the bottom left that opens into a side panel.
//
// The list itself is the app's (`browse`: components/world/WorldBrowse.jsx),
// with Explore's own cards; this file is the window round it.
export const KINDS = [['all', 'All'], ['food', 'Food/drinks'], ['goods', 'Goods'], ['home', 'Home sellers'], ['merchants', 'Merchants']];
export const PEEK = 76; // px of the window that show while playing (also in explore.css)
const halfOf = () => Math.round(Math.min(352, window.innerHeight * 0.54));
const metres = (d) => (d == null ? '' : `${d < 30 ? Math.max(1, Math.round(d)) : Math.round(d / 5) * 5}\u00a0m`);

// The item's photo; without one, its first letter on Sellio's colours, as in the app.
function Photo({ item, picture }) {
  const [failed, setFailed] = useState(false);
  if (item.image_url && !failed) return <img className="ex-photo" src={item.image_url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />;
  return picture?.(item) || <span className="ex-photo ex-letter" aria-hidden="true"><b>{(item.name || '?').trim().charAt(0).toUpperCase()}</b></span>;
}

// Drags the window by hand: from its top edge, or from the list itself while
// the list is at its top. Everything else (scrolling the list, swiping a row
// sideways) is left to the browser.
function useDrag(box, scroller, at, onAt, on) {
  const now = useRef(at); now.current = at;
  useEffect(() => { const el = box.current; if (el) el.style.transform = ''; }, [at, box]);
  useEffect(() => {
    const el = box.current; if (!el || !on) return undefined;
    let s = null;
    const heights = () => { const H = el.offsetHeight; return { peek: H - PEEK, half: H - Math.min(halfOf(), H), full: 0 }; };
    const begin = (x, y, target) => { s = { x, y, t: performance.now(), v: 0, last: y, from: heights()[now.current], target, mode: null }; };
    const move = (x, y, e) => {
      if (!s) return;
      const dx = x - s.x, dy = y - s.y;
      if (!s.mode) {
        if (Math.hypot(dx, dy) < 7) return;
        const list = scroller.current, inList = list && list.contains(s.target);
        s.mode = Math.abs(dx) > Math.abs(dy) || (now.current === 'full' && inList && (dy < 0 || list.scrollTop > 0)) ? 'theirs' : 'mine';
        if (s.mode === 'mine') el.classList.add('dragging');
      }
      if (s.mode !== 'mine') return;
      if (e.cancelable) e.preventDefault();
      const t = performance.now(), h = heights();
      s.v = s.v * 0.6 + ((y - s.last) / Math.max(1, t - s.t)) * 0.4; s.last = y; s.t = t;
      s.at = Math.max(0, Math.min(h.peek, s.from + dy));
      el.style.transform = `translateY(${s.at}px)`;
      el.classList.toggle('look-open', s.at < h.peek - 46);
    };
    const end = () => {
      const was = s; s = null; if (!was || was.mode !== 'mine') return;
      el.classList.remove('dragging', 'look-open');
      // where the hand was taking it: the speed of the last moment, and a little help in the same direction
      const h = heights(), v = performance.now() - was.t > 120 ? 0 : Math.max(-2.5, Math.min(2.5, was.v));
      const aim = was.at + v * 190 + Math.sign(was.at - was.from) * 50;
      const next = ['full', 'half', 'peek'].reduce((a, b) => (Math.abs(h[b] - aim) < Math.abs(h[a] - aim) ? b : a));
      el.style.transform = `translateY(${h[next]}px)`;
      if (next === now.current) requestAnimationFrame(() => { el.style.transform = ''; }); else onAt(next);
    };
    const ts = (e) => { if (e.touches.length === 1) begin(e.touches[0].clientX, e.touches[0].clientY, e.target); };
    const tm = (e) => move(e.touches[0].clientX, e.touches[0].clientY, e);
    const md = (e) => { if (e.button === 0 && e.target.closest('.ex-grab')) begin(e.clientX, e.clientY, e.target); };
    const mm = (e) => { if (s) move(e.clientX, e.clientY, e); };
    el.addEventListener('touchstart', ts, { passive: true }); el.addEventListener('touchmove', tm, { passive: false });
    el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
    el.addEventListener('mousedown', md); window.addEventListener('mousemove', mm); window.addEventListener('mouseup', end);
    return () => {
      el.removeEventListener('touchstart', ts); el.removeEventListener('touchmove', tm); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end);
      el.removeEventListener('mousedown', md); window.removeEventListener('mousemove', mm); window.removeEventListener('mouseup', end);
    };
  }, [on, onAt, box, scroller]);
}

export function ExploreWindow({ at, onAt, docked = false, items, near, place, kinds = KINDS, browse: Browse, onGo, onOpen, onBrowse = null, picture, start, onLeave }) {
  const box = useRef(null), scroller = useRef(null), input = useRef(null), touched = useRef(-1e9);
  const [was] = useState(() => start?.() || {}); // as it was before another page of Sellio was opened
  const [query, setQuery] = useState(was.query || '');
  const [kind, setKind] = useState(was.kind || 'all');
  const open = at !== 'peek';
  const [seen, setSeen] = useState(open); // (the list loads the first time the window is pulled up)
  useEffect(() => { if (open) setSeen(true); }, [open]);
  useDrag(box, scroller, at, onAt, !docked);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (at === 'peek') { scroller.current?.scrollTo?.({ top: 0 }); if (document.activeElement === input.current) input.current?.blur(); }
  }, [at]);
  useLayoutEffect(() => { if (was.scroll && scroller.current) scroller.current.scrollTop = was.scroll; }, [was]);
  const now = useRef(null);
  now.current = { at, query, kind };
  useLayoutEffect(() => { const list = scroller.current; return () => onLeave?.({ ...now.current, scroll: list?.scrollTop || 0 }); }, [onLeave]);
  useEffect(() => { if (!kinds.some(([k]) => k === kind)) setKind('all'); }, [kinds, kind]);

  /* what is close by: the nearest shop's items first */
  const byShop = useMemo(() => { const m = new Map(); for (const i of items || []) { if (!m.has(i.shop_id)) m.set(i.shop_id, []); m.get(i.shop_id).push(i); } return m; }, [items]);
  const order = near?.order;
  const nearby = useMemo(() => (order || []).flatMap((id) => byShop.get(id) || []).slice(0, 10), [order, byShop]);
  const nearKey = nearby.map((i) => i.id).join();
  // (the strip never changes under your finger)
  const [strip, setStrip] = useState(nearby);
  useEffect(() => {
    const wait = Math.max(0, touched.current + 4000 - performance.now());
    if (!wait) { setStrip(nearby); return undefined; }
    const id = setTimeout(() => setStrip(nearby), wait);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nearKey, items]);

  const q = query.trim();
  /** How far a shop is, in words; null when it isn't on the island. */
  const away = (id) => (near?.dist?.[id] == null ? null : metres(near.dist[id]));
  const search = () => { flushSync(() => onAt('full')); input.current?.focus({ preventScroll: true }); };
  const toggle = () => onAt(at === 'peek' ? (docked ? 'full' : 'half') : 'peek');
  const go = (target) => { setQuery(''); onAt('peek'); onGo(target); };
  const pick = (k) => { setKind(k); scroller.current?.scrollTo?.({ top: 0 }); if (at === 'half') onAt('full'); };

  return (
    <section ref={box} className={`ex${docked ? ' docked' : ''} at-${at}`} aria-label="Explore" style={{ '--half': `${typeof window === 'undefined' ? 352 : halfOf()}px` }}>
      <button type="button" className="ex-grab" onClick={toggle} aria-expanded={open} aria-label={open ? 'Close Explore and play' : 'Pull up to browse'}><i aria-hidden="true" />{docked && open && <X size={18} aria-hidden="true" />}</button>

      {/* while playing: what is for sale around you */}
      <div className="ex-peek" inert={open ? '' : undefined} aria-hidden={open}>
        <button type="button" className="ex-find" onClick={search} aria-label="Search shops and items"><Search size={20} strokeWidth={2.4} aria-hidden="true" /><span>Search for an item or shop</span></button>
        <div className="ex-strip" key={strip[0]?.shop_id || 'none'} onPointerDown={() => { touched.current = performance.now(); }} onScroll={() => { touched.current = performance.now(); }}>
          {items === null && [0, 1, 2].map((i) => <span key={i} className="ex-chip ghost" />)}
          {strip.map((i) => (
            <button key={i.id} type="button" className="ex-chip" onClick={() => onOpen(i)} aria-label={`${i.name}, ${formatMoney(i.price, i.currency)}, ${i.shop_name}`}>
              <Photo item={i} picture={picture} />
              <span><b>{i.name}</b><small>{i.shop_name}{docked && away(i.shop_id) ? ` · ${away(i.shop_id)}` : ''}</small><em>{formatMoney(i.price, i.currency)}</em></span>
            </button>
          ))}
        </div>
        <button type="button" className="ex-all" onClick={() => onAt('full')}><ChevronUp size={16} aria-hidden="true" />See everything for sale</button>
      </div>

      {/* pulled up: Explore */}
      <div className="ex-open" inert={open ? undefined : ''} aria-hidden={!open}>
        <form className="ex-ring" role="search" onSubmit={(e) => { e.preventDefault(); input.current?.blur(); }}>
          <input ref={input} type="search" value={query} onChange={(e) => setQuery(e.target.value)} onFocus={() => { if (at !== 'full') onAt('full'); }} placeholder="Search for an item or shop" aria-label="Search Sellio Explore" enterKeyHint="search" />
          {query && <button type="button" className="ex-clear" onClick={() => { setQuery(''); input.current?.focus(); }} aria-label="Clear search"><X size={16} aria-hidden="true" /></button>}
          <button type="submit" className="ex-go-search" aria-label="Search"><Search size={18} strokeWidth={2.5} aria-hidden="true" /></button>
        </form>
        <div className="ex-kinds">
          <div role="tablist" aria-label="Filter listings">
            {kinds.map(([k, label]) => <button key={k} type="button" className="ex-kind" role="tab" aria-selected={kind === k} onClick={() => pick(k)}><span>{label}</span></button>)}
          </div>
          {onBrowse && <button type="button" className="ex-more" onClick={() => onBrowse({ query: q, kind })} aria-label="Open Explore with all its filters"><SlidersHorizontal size={18} aria-hidden="true" /></button>}
        </div>
        <div className="ex-list" ref={scroller}>
          {!q && kind === 'all' && nearby.length > 0 && (
            <>
              <h3>Near you <small>{place ? `on ${place}`.replace('on Sellio Plaza', 'from Sellio Plaza') : ''}</small></h3>
              <div className="ex-near">
                {nearby.map((i) => (
                  <div key={i.id} className="ex-mini">
                    <button type="button" className="ex-mini-main" onClick={() => onOpen(i)}><Photo item={i} picture={picture} /><b>{i.name}</b><em>{formatMoney(i.price, i.currency)}</em></button>
                    <button type="button" className="ex-walk" onClick={() => go(i)} aria-label={`Take me to ${i.shop_name}, ${away(i.shop_id)}`}><Footprints size={14} aria-hidden="true" />{away(i.shop_id)}</button>
                  </div>
                ))}
              </div>
            </>
          )}
          {seen && Browse && <Browse query={query} kind={kind} scroller={scroller} away={away} onTake={go} onOpen={onOpen} />}
        </div>
      </div>
      {at === 'full' && !docked && <button type="button" className="ex-back" onClick={() => onAt('peek')}><Gamepad2 size={18} aria-hidden="true" />Back to the game</button>}
    </section>
  );
}

/** "Take me there", under a card whose shop is on the island. */
export function TakeMe({ away, onClick, className = '' }) {
  if (away === null) return null;
  return <button type="button" className={`ex-take ${className}`.trim()} onClick={onClick}><Footprints size={15} aria-hidden="true" />Take me there{away && <small>{away}</small>}</button>;
}
