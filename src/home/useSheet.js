import { useEffect, useLayoutEffect, useRef } from 'react';

// Explore's page as a sheet over the map: three heights, moved by hand or by its buttons. At the top it is
// an ordinary page again (no transform), so everything on it scrolls and sticks as it always has.
export const RING = 41; // the search bar with its coloured ring, px: Explore's own size (pages/Explore.jsx)

/**
 * page: the sheet's element. at: 'mini' | 'half' | 'full'. foot(): the height of the app's bottom bar.
 * hands: whether it can be dragged now. onFollow(up): how far up it is, 0 at half to 1 at the top.
 */
export function useSheet({ page, at, onAt, foot, hands, onFollow, instant, still = false }) {
  const now = useRef(at), follow = useRef(onFollow); follow.current = onFollow;
  const places = useRef(null);
  places.current = () => {
    const H = window.innerHeight, el = page.current, pad = el ? parseFloat(getComputedStyle(el).getPropertyValue('padding-top')) || 0 : 0, base = foot();
    const mini = H - base - 12 - RING - pad;
    // halfway: half the screen for the map, less on a short one so that the way into the game still shows whole
    return { full: 0, half: Math.min(mini, Math.round(Math.max(H * 0.4, Math.min(H * 0.5, H - base - 286))) + 14 - pad), mini };
  };
  const put = useRef(null);
  put.current = (name, moving) => {
    const el = page.current; if (!el) return;
    const y = places.current()[name];
    el.style.transition = moving ? '' : 'none';
    el.style.transform = still ? '' : `translate3d(0,${y}px,0)`;
    if (!moving) el.getBoundingClientRect();
    if (name === 'full') { const done = () => { if (now.current === 'full') el.style.transform = ''; }; if (moving) setTimeout(done, 380); else done(); }
    if (!moving) requestAnimationFrame(() => { el.style.transition = ''; });
  };
  useLayoutEffect(() => {
    const was = now.current; now.current = at;
    if (was === 'full' && at !== 'full') window.scrollTo(0, 0);
    document.documentElement.classList.toggle('hm-locked', at !== 'full'); document.documentElement.classList.toggle('hm-free', at === 'full');
    put.current(at, was !== at && !instant?.current);
    if (instant) instant.current = false;
    follow.current?.(at === 'full' ? 1 : 0);
  }, [at, instant, still]);
  useEffect(() => {
    const on = () => put.current(now.current, false);
    // (a page that can't be scrolled can still be moved by the browser, to show what the keyboard has reached)
    const hold = () => { if (now.current === 'full' && !still) return; for (const el of [document.documentElement, document.body]) if (el.scrollTop || el.scrollLeft) { el.scrollTop = 0; el.scrollLeft = 0; } };
    window.addEventListener('resize', on); document.addEventListener('scroll', hold, true);
    return () => { window.removeEventListener('resize', on); document.removeEventListener('scroll', hold, true); document.documentElement.classList.remove('hm-locked', 'hm-free'); };
  }, [still]);

  useEffect(() => {
    const el = page.current; if (!el || !hands || still) return undefined;
    let s = null, dragged = 0;
    const begin = (x, y, target) => { s = { x, y, t: performance.now(), v: 0, last: y, from: places.current()[now.current], target, mode: null }; };
    const move = (x, y, e) => {
      if (!s) return;
      const dx = x - s.x, dy = y - s.y;
      if (!s.mode) {
        if (Math.hypot(dx, dy) < 6) return;
        // sideways rows scroll by themselves; so does the page once it is at the top
        s.mode = Math.abs(dx) > Math.abs(dy) || (now.current === 'full' && (dy < 0 || window.scrollY > 0)) ? 'theirs' : 'mine';
        if (s.mode === 'mine') { s.y = y; el.classList.add('dragging'); }
      }
      if (s.mode !== 'mine') return;
      if (e.cancelable) e.preventDefault();
      const t = performance.now(), h = places.current();
      s.v = s.v * 0.6 + ((y - s.last) / Math.max(1, t - s.t)) * 0.4; s.last = y; s.t = t;
      s.at = Math.max(0, Math.min(h.mini + 8, s.from + y - s.y));
      el.style.transition = 'none'; el.style.transform = `translate3d(0,${s.at}px,0)`;
      follow.current?.(Math.max(0, Math.min(1, 1 - s.at / Math.max(1, h.half))));
    };
    const end = () => {
      const was = s; s = null; if (!was || was.mode !== 'mine') return;
      dragged = performance.now(); el.classList.remove('dragging'); el.style.transition = '';
      if (was.at === undefined) return;
      // where the hand was taking it: the speed of the last moment, and a little help in the same direction
      const h = places.current(), v = performance.now() - was.t > 120 ? 0 : Math.max(-2.5, Math.min(2.5, was.v)), aim = was.at + v * 180 + Math.sign(was.at - was.from) * 46;
      const next = ['full', 'half', 'mini'].reduce((a, b) => (Math.abs(h[b] - aim) < Math.abs(h[a] - aim) ? b : a));
      if (next === now.current) { put.current(next, true); follow.current?.(next === 'full' ? 1 : 0); } else onAt(next);
    };
    const ts = (e) => { if (e.touches.length === 1) begin(e.touches[0].clientX, e.touches[0].clientY, e.target); else end(); };
    const tm = (e) => move(e.touches[0].clientX, e.touches[0].clientY, e);
    const md = (e) => { if (e.button === 0 && now.current !== 'full') begin(e.clientX, e.clientY, e.target); };
    const mm = (e) => { if (s) move(e.clientX, e.clientY, e); };
    const click = (e) => { if (performance.now() - dragged < 80) { e.preventDefault(); e.stopPropagation(); } }; // (a drag isn't a tap)
    const drop = (e) => e.preventDefault(); // (a mouse on a card would start to carry its picture)
    let rolled = 0;
    const wheel = (e) => { if (now.current === 'full' || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return; e.preventDefault(); if (performance.now() - rolled < 500 || Math.abs(e.deltaY) < 8) return; rolled = performance.now(); onAt(e.deltaY > 0 ? (now.current === 'mini' ? 'half' : 'full') : 'mini'); };
    el.addEventListener('touchstart', ts, { passive: true }); el.addEventListener('touchmove', tm, { passive: false }); el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
    el.addEventListener('mousedown', md); window.addEventListener('mousemove', mm); window.addEventListener('mouseup', end); el.addEventListener('click', click, true); el.addEventListener('dragstart', drop); el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('touchstart', ts); el.removeEventListener('touchmove', tm); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end);
      el.removeEventListener('mousedown', md); window.removeEventListener('mousemove', mm); window.removeEventListener('mouseup', end); el.removeEventListener('click', click, true); el.removeEventListener('dragstart', drop); el.removeEventListener('wheel', wheel);
    };
  }, [page, hands, onAt, still]);
  return places;
}
