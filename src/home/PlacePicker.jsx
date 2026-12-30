import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, LocateFixed, MapPin, Search, X } from 'lucide-react';
import { ShopAvatar } from '@/components/explore/shared';
import { useAppText } from '@/lib/appText';
import { TINT } from './mapStyle';
import { createPickMap } from './pickMap';
import { pinPicture } from './pins';
import './home.css';
import './place.css';

// "Where is your shop?": it opens on the shop's address or where the phone is, the seller types an address, a postal code
// or a building's name, or moves the map under the pin, and saves (Alvin, 30 Dec 2026: "automatically use user's precise
// location or the feature for users to key in address that their shop is"). The pin is the exact spot, a home seller's as
// a shop's door ("Their exact spot", the same day): everyone can see it, so a home seller is told that before they save,
// and that the pin may stand nearby instead. Nothing can be saved until the map is close enough to tell.
const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const ASK_AFTER = 380; // ms after the last letter
const OFF_BY = { door: 0, street: 200, area: 900 }; // how far a found place may be from the shop, in metres

/** "No. 102, near Woodlands Street 13" (a block's number or a house's: the map doesn't say which) */
export function spotWords({ number, road }, t) {
  if (number && road) return t('No. {number}, near {road}', { number, road });
  if (road) return t('Near {road}', { road });
  return number ? t('No. {number}', { number }) : null;
}

/**
 * shop: { name, logo, icon, type: 'merchant' | 'home' }. start: { at, zoom } where the map opens. placed: the shop has a
 * place already, so the map stays there. address: the shop's own, which the map goes to by itself; with none it goes to
 * where the phone is. find(words, near): places for what was typed (lib/addressSearch.js); locate(): where the phone is
 * ({ at, within }; it rejects with a code of 1 when that isn't allowed); left out, neither is offered. onSave({ at, area })
 * may take a while, and throw an Error whose message is shown. (The phone's Back is the page's, which is there from the
 * tap on: components/home/ShopPlacePicker.jsx.)
 */
export default function PlacePicker({ shop, start, placed = false, address = '', find = null, locate = null, onSave, onClose, createMap = createPickMap }) {
  const { t, language } = useAppText('explore');
  const home = shop.type === 'home', title = home ? t('Where do you sell from?') : t('Where is your shop?');
  const root = useRef(null), host = useRef(null), card = useRef(null), head = useRef(null), map = useRef(null), field = useRef(null);
  const [pinAt, setPinAt] = useState(null); // px
  const [moving, setMoving] = useState(false);
  const [spot, setSpot] = useState(null); // { at, area, number, road, near }
  const [busy, setBusy] = useState(null); // 'look' (the address) | 'locate' | 'save'
  const [note, setNote] = useState(null);
  const [tall, setTall] = useState(210); // the card
  const touched = useRef(false); // they have moved the map or typed: nothing moves it by itself any more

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
    if (!bar || !box) return { top: 110, bottom: 220, left: 0, right: 0 };
    const beside = Math.abs(box.left + box.right - W) > W * 0.1; // (a computer, and a phone on its side: the card is at an edge, not at the foot)
    if (!beside) return { top: bar.bottom, bottom: H - box.top + 8, left: 0, right: 0 };
    return box.left < W / 2 ? { top: 10, bottom: 10, left: box.right, right: 0 } : { top: 10, bottom: 10, left: 0, right: W - box.left };
  }, []);
  const typing = useRef(false), full = useRef([0, 0]), then = useRef(null); // (while a phone's keyboard is up)
  const settle = useCallback(() => {
    if (typing.current) return;
    const r = room(); map.current?.setPadding(r); setTall(card.current?.offsetHeight || 210);
    setPinAt({ x: r.left + (window.innerWidth - r.left - r.right) / 2, y: r.top + (window.innerHeight - r.top - r.bottom) / 2 });
  }, [room]);
  // The keyboard takes half the screen: the card and the pin make way for what is found, and the map waits for it to go.
  // (Android's Back puts the keyboard away and leaves the cursor in the field, so the screen's height tells, not the cursor.)
  const keyboard = useCallback(() => {
    const W = window.innerWidth, H = Math.min(window.visualViewport?.height || Infinity, window.innerHeight);
    full.current = full.current[0] === W ? [W, Math.max(full.current[1], H)] : [W, H];
    const up = document.activeElement === field.current && full.current[1] - H > 120;
    if (up !== typing.current) { typing.current = up; root.current?.classList.toggle('typing', up); }
    if (!up) { settle(); then.current?.(); then.current = null; }
  }, [settle]);
  useLayoutEffect(() => {
    keyboard(); window.addEventListener('resize', keyboard); window.visualViewport?.addEventListener('resize', keyboard);
    const seen = typeof ResizeObserver === 'function' ? new ResizeObserver(settle) : null; if (card.current) seen?.observe(card.current); if (head.current) seen?.observe(head.current.firstElementChild);
    return () => { window.removeEventListener('resize', keyboard); window.visualViewport?.removeEventListener('resize', keyboard); seen?.disconnect(); };
  }, [keyboard, settle]);

  useEffect(() => {
    let made = null;
    try {
      made = createMap(host.current, {
        start, padding: room(), language, reduceMotion: calm(), words: { map: t('Map: move it to where your shop is') },
        onMoving: (byHand) => { if (byHand) { touched.current = true; setNote(null); } setMoving(true); }, onPlace: (s) => { setMoving(false); setSpot(s); },
        onFail: () => setNote(t('The map can’t load right now. Check your connection and try again.')),
      });
    } catch (e) { console.warn('No map to pick a place on:', e); setNote(t('This device can’t show the map.')); }
    map.current = made; if (navigator.webdriver) window.__pick = made; // (for verification/map-home.browser.mjs)
    return () => { map.current = null; made?.destroy(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* where the phone is. byItself: as the page opens, when a "no" is nothing to complain about */
  const here = async (byItself = false) => {
    setBusy('locate'); setNote(null);
    try { const { at, within } = await locate(); if (!byItself || !touched.current) await map.current?.go(at, within); } catch (e) {
      if (!byItself) setNote(e?.code === 1 ? t('Sellio can’t see where you are. Allow it for Sellio in your phone’s or browser’s settings.') : e?.off ? t('Location is turned off on this phone. Turn it on, then try again.') : t('Your place couldn’t be found just now. Try again in a moment.'));
    } finally { setBusy((b) => (b === 'locate' ? null : b)); }
  };
  useEffect(() => {
    if (placed) return;
    (async () => {
      if (address && find) {
        setBusy('look');
        const [first] = await find(address).catch(() => []), found = first?.kind === 'door' && !touched.current;
        if (found) await map.current?.go(first.at);
        setBusy((b) => (b === 'look' ? null : b));
        if (found || touched.current) return;
      }
      if (locate && !touched.current) here(true);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* an address, typed */
  const [words, setWords] = useState(''), [list, setList] = useState(null); // list: null, or what was found
  const [active, setActive] = useState(-1), [asking, setAsking] = useState(false), listId = useId(), turn = useRef(0);
  const look = useCallback(async (typed, done) => {
    const mine = ++turn.current; setAsking(true);
    try { const found = await find(typed, map.current?.centre() || null); if (mine === turn.current) done(found); } catch (e) {
      console.warn('The address search failed:', e?.message || e);
      if (mine === turn.current) { setList(null); setNote(t('The address search isn’t answering just now. Move the map by hand instead.')); }
    } finally { if (mine === turn.current) setAsking(false); }
  }, [find, t]);
  const wait = useRef(0);
  const type = (value) => {
    touched.current = true; setWords(value); setActive(-1); setNote(null); clearTimeout(wait.current);
    if (value.trim().length < 3) { turn.current += 1; setAsking(false); setList(null); return; }
    wait.current = setTimeout(() => look(value, setList), ASK_AFTER);
  };
  useEffect(() => () => { clearTimeout(wait.current); turn.current = -1e9; }, []);
  const pick = (place) => {
    clearTimeout(wait.current); turn.current += 1; setAsking(false); setList(null); setActive(-1); setNote(null); setWords(place.name);
    const go = () => map.current?.go(place.at, OFF_BY[place.kind]);
    field.current?.blur();
    if (!typing.current) { go(); return; }
    then.current = go; setTimeout(() => { if (then.current === go) { then.current = null; go(); } }, 700); // (once the keyboard has gone)
  };
  const enter = (event) => {
    event.preventDefault(); clearTimeout(wait.current);
    if (list?.length) { pick(list[Math.max(0, active)]); return; }
    if (words.trim().length < 3) { field.current?.focus(); return; }
    field.current?.focus(); look(words, (found) => { if (found.length === 1) pick(found[0]); else setList(found); });
  };
  const keys = (event) => {
    if (event.key === 'Escape' && list) { event.preventDefault(); setList(null); return; }
    if (!list?.length || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault(); setActive((a) => (event.key === 'ArrowDown' ? (a + 1) % list.length : (a <= 0 ? list.length : a) - 1));
  };

  const near = !!spot?.near;
  const save = async () => {
    setBusy('save'); setNote(null);
    try { await onSave({ at: spot.at, area: home ? spot.area || spot.road : spot.road || spot.area }); } catch (e) { setNote(e.message); setBusy(null); }
  };

  const pin = useMemo(() => pinPicture(shop.icon, TINT[shop.type]), [shop.icon, shop.type]);
  const where = near && spotWords(spot, t);
  const line = busy === 'look' ? t('Looking up your address…') : busy === 'locate' ? t('Finding where you are…')
    : near ? (home ? t('Everyone on Sellio sees this exact spot. If you’d rather not show your home, put the pin nearby.') : t('Move the map until the pin is on your door.'))
    : find ? (home ? t('Type your address, or tap your neighbourhood on the map.') : t('Type your shop’s address, or tap where it is on the map.')) : home ? t('Tap your neighbourhood on the map to get closer.') : t('Tap where your shop is to get closer.');
  const out = { target: '_blank', rel: 'noreferrer' };
  return createPortal(
    <div ref={root} className={`hm pp${moving ? ' moving' : ''}${near ? '' : ' far'}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} data-testid="place-picker">
      <div className="hm-map" ref={host} data-no-edge-swipe />
      <header className="pp-head" ref={head}>
        <div className="pp-row">
          <button type="button" className="pp-round" onClick={onClose} aria-label={t('Close')}><X size={21} aria-hidden="true" /></button>
          <h1>{title}</h1>
        </div>
        {find && (
          <form className="pp-find" onSubmit={enter} role="search">
            <input ref={field} value={words} onChange={(e) => type(e.target.value)} onKeyDown={keys} onFocus={keyboard} onBlur={() => { setList(null); setTimeout(keyboard, 50); }}
              placeholder={home ? t('Your address or postal code') : t('Your shop’s address or postal code')} aria-label={t('Address or postal code')} enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={120}
              role="combobox" aria-expanded={!!list} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined} data-testid="place-words-field" />
            {words && !asking && <button type="button" className="pp-clear" onClick={() => { type(''); field.current?.focus(); }} aria-label={t('Clear')}><X size={17} aria-hidden="true" /></button>}
            <button type="submit" className="pp-go" aria-label={t('Search')} data-testid="place-find">{asking ? <Loader2 size={19} className="pp-spin" aria-hidden="true" /> : <Search size={19} strokeWidth={2.3} aria-hidden="true" />}</button>
          </form>
        )}
        {list && (
          <ul className="pp-list" id={listId} role="listbox" aria-label={t('Addresses found')} data-testid="place-found">
            {list.map((p, i) => (
              // (pressed before the field loses the keyboard, which would take the list away)
              <li key={`${p.name}|${p.line}`} id={`${listId}-${i}`} role="option" aria-selected={i === active} onPointerDown={(e) => e.preventDefault()} onClick={() => pick(p)}>
                <MapPin size={18} aria-hidden="true" /><span><b>{p.name}</b>{p.line && <small>{p.line}</small>}</span>
              </li>
            ))}
            {!list.length && <li className="none" role="status">{t('Nothing found by those words. Try the postal code, or move the map.')}</li>}
          </ul>
        )}
      </header>
      {pinAt && (
        <div className="pp-pin" style={{ left: pinAt.x, top: pinAt.y }} aria-hidden="true">
          <i /><img src={pin.src} width={pin.width} height={pin.height} alt="" draggable="false" />
        </div>
      )}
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
        <p className={note ? 'pp-note' : 'quiet pp-line'} role={note ? 'alert' : undefined} data-testid="place-line">{!note && ['look', 'locate'].includes(busy) && <Loader2 size={15} className="pp-spin" aria-hidden="true" />}{note || line}</p>
        <div className="hm-shop-go">
          <button type="button" className="hm-main" onClick={save} disabled={!near || moving || busy === 'save'} data-testid="place-save">{busy === 'save' && <Loader2 size={17} className="pp-spin" aria-hidden="true" />}{t('Save this place')}</button>
          {locate && <button type="button" onClick={() => here()} disabled={busy === 'locate'} data-testid="place-here">{busy === 'locate' ? <Loader2 size={17} className="pp-spin" aria-hidden="true" /> : <LocateFixed size={17} aria-hidden="true" />}{t('I’m here now')}</button>}
        </div>
      </section>
    </div>,
    document.body,
  );
}
