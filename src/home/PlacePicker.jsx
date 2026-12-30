import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, LocateFixed, MapPin, X } from 'lucide-react';
import { ShopAvatar } from '@/components/explore/shared';
import { useAppText } from '@/lib/appText';
import { TINT } from './mapStyle';
import { createPickMap } from './pickMap';
import { pinPicture } from './pins';
import './home.css';
import './place.css';

// "Where is your shop?": the seller moves the map under a pin, or has their phone find it, and saves (Alvin, 30 Dec
// 2026: "for now sellers move the pin by hand or tap I'm here now"; there is no search by postal code). A merchant
// puts it on the door. A home seller sees the square shoppers will see, and only the middle of that square is sent
// and kept. Nothing can be saved until the map is close enough to tell.
const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** "No. 102, near Woodlands Street 13" (a block's number or a house's: the map doesn't say which) */
export function spotWords({ number, road }, t) {
  if (number && road) return t('No. {number}, near {road}', { number, road });
  if (road) return t('Near {road}', { road });
  return number ? t('No. {number}', { number }) : null;
}

/**
 * shop: { name, logo, icon, type: 'merchant' | 'home' }. start: { at, zoom } where the map opens. locate(): where the
 * phone is ({ at, within }; it rejects with a code of 1 when that isn't allowed); left out, it isn't offered. onSave({ at,
 * area }) may take a while, and throw an Error whose message is shown. (The phone's Back is the page's, which is there
 * from the tap on: components/home/ShopPlacePicker.jsx.)
 */
export default function PlacePicker({ shop, start, locate = null, onSave, onClose, createMap = createPickMap }) {
  const { t, language } = useAppText('explore');
  const home = shop.type === 'home', title = home ? t('Which area do you sell from?') : t('Where is your shop?');
  const root = useRef(null), host = useRef(null), card = useRef(null), head = useRef(null), map = useRef(null);
  const [pinAt, setPinAt] = useState(null); // px
  const [moving, setMoving] = useState(false);
  const [spot, setSpot] = useState(null); // { at, area, number, road, near }
  const [busy, setBusy] = useState(null); // 'locate' | 'save'
  const [note, setNote] = useState(null);
  const [tall, setTall] = useState(210); // the card

  // the page behind rests, and the keyboard stays here
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const before = document.activeElement, app = document.getElementById('root'), html = document.documentElement;
    const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close.current(); } };
    root.current?.focus({ preventScroll: true });
    app?.setAttribute('inert', ''); html.classList.add('pp-open'); window.addEventListener('keydown', onKey);
    return () => { app?.removeAttribute('inert'); html.classList.remove('pp-open'); window.removeEventListener('keydown', onKey); before?.focus?.({ preventScroll: true }); };
  }, []);

  // what the page covers: the map's middle is in the middle of the rest, and so is the pin
  const room = useCallback(() => {
    const at = (el) => el?.getBoundingClientRect(), bar = at(head.current), box = at(card.current), W = window.innerWidth, H = window.innerHeight;
    if (!bar || !box) return { top: 60, bottom: 220, left: 0, right: 0 };
    const beside = Math.abs(box.left + box.right - W) > W * 0.1; // (a computer, and a phone on its side: the card is at an edge, not at the foot)
    if (!beside) return { top: bar.bottom, bottom: H - box.top + 8, left: 0, right: 0 };
    return box.left < W / 2 ? { top: 10, bottom: 10, left: box.right, right: 0 } : { top: 10, bottom: 10, left: 0, right: W - box.left };
  }, []);
  const settle = useCallback(() => {
    const r = room(); map.current?.setPadding(r); setTall(card.current?.offsetHeight || 210);
    setPinAt({ x: r.left + (window.innerWidth - r.left - r.right) / 2, y: r.top + (window.innerHeight - r.top - r.bottom) / 2 });
  }, [room]);
  useLayoutEffect(() => {
    settle(); window.addEventListener('resize', settle);
    const seen = typeof ResizeObserver === 'function' ? new ResizeObserver(settle) : null; if (card.current) seen?.observe(card.current);
    return () => { window.removeEventListener('resize', settle); seen?.disconnect(); };
  }, [settle]);

  useEffect(() => {
    let made = null;
    try {
      made = createMap(host.current, {
        start, area: home, shop: { name: shop.name, icon: shop.icon }, padding: room(), language, reduceMotion: calm(), words: { map: t('Map: move it to where your shop is') },
        onMoving: () => { setMoving(true); setNote(null); }, onPlace: (s) => { setMoving(false); setSpot(s); },
        onFail: () => setNote(t('The map can’t load right now. Check your connection and try again.')),
      });
    } catch (e) { console.warn('No map to pick a place on:', e); setNote(t('This device can’t show the map.')); }
    map.current = made; if (navigator.webdriver) window.__pick = made; // (for verification/map-home.browser.mjs)
    return () => { map.current = null; made?.destroy(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const near = !!spot?.near;
  const here = async () => {
    setBusy('locate'); setNote(null);
    try { const { at, within } = await locate(); map.current?.go(at, within); } catch (e) {
      setNote(e?.code === 1 ? t('Sellio can’t see where you are. Allow it for Sellio in your phone’s or browser’s settings.') : t('Your place couldn’t be found just now. Try again in a moment.'));
    } finally { setBusy(null); }
  };
  const save = async () => {
    setBusy('save'); setNote(null);
    try { await onSave({ at: spot.at, area: home ? spot.area : spot.road || spot.area }); } catch (e) { setNote(e.message); setBusy(null); }
  };

  const pin = useMemo(() => pinPicture(shop.icon, TINT[shop.type]), [shop.icon, shop.type]);
  const where = !home && near && spotWords(spot, t);
  const line = near ? (home ? t('Shoppers see your pin in the middle of this area, never your address. You tell buyers where to collect.') : t('Move the map until the pin is on your door.'))
    : home ? t('Tap your neighbourhood on the map to get closer.') : t('Tap where your shop is to get closer.');
  const out = { target: '_blank', rel: 'noreferrer' };
  return createPortal(
    <div ref={root} className={`hm pp${home ? ' home' : ''}${moving ? ' moving' : ''}${near ? '' : ' far'}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} data-testid="place-picker">
      <div className="hm-map" ref={host} data-no-edge-swipe />
      <header className="pp-head" ref={head}>
        <button type="button" className="pp-round" onClick={onClose} aria-label={t('Close')}><X size={21} aria-hidden="true" /></button>
        <h1>{title}</h1>
      </header>
      {!home && pinAt && <div className="pp-pin" style={{ left: pinAt.x, top: pinAt.y }} aria-hidden="true"><i /><img src={pin.src} width={pin.width} height={pin.height} alt="" draggable="false" /></div>}
      <span className="hm-credit pp-credit" style={{ bottom: tall + 6 }}><a href="https://www.openmaptiles.org/" {...out}>© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" {...out}>© OpenStreetMap</a></span>
      <section className="hm-shop pp-card" ref={card}>
        <div className="hm-shop-top">
          <ShopAvatar name={shop.name} logo={shop.logo} size={50} />
          <div>
            <h2>{shop.name}</h2>
            <p><span className={home ? 'tag home' : 'tag'}>{home ? t('Home seller') : t('Shop')}</span>{near && spot.area && <span data-testid="place-area">{spot.area}</span>}</p>
          </div>
        </div>
        {where && <p className="pp-where" data-testid="place-words"><MapPin size={16} aria-hidden="true" />{where}</p>}
        <p className={note ? 'pp-note' : 'quiet pp-line'} role={note ? 'alert' : undefined} data-testid="place-line">{note || line}</p>
        <div className="hm-shop-go">
          <button type="button" className="hm-main" onClick={save} disabled={!near || moving || busy === 'save'} data-testid="place-save">{busy === 'save' && <Loader2 size={17} className="pp-spin" aria-hidden="true" />}{home ? t('Show this area') : t('Save this place')}</button>
          {locate && <button type="button" onClick={here} disabled={busy === 'locate'} data-testid="place-here">{busy === 'locate' ? <Loader2 size={17} className="pp-spin" aria-hidden="true" /> : <LocateFixed size={17} aria-hidden="true" />}{t('I’m here now')}</button>}
        </div>
      </section>
    </div>,
    document.body,
  );
}
