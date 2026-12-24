import React, { useEffect, useRef } from 'react';
import { CircleHelp, Coins, DoorOpen, Gift, KeyRound, Lock, LogIn, RotateCcw, Sparkles, Store, Zap } from 'lucide-react';

const TRAVEL = 44; // px the thumb moves from the middle to full speed

// The thumbstick, bottom left on touch screens. It appears where the thumb
// lands, so there is no need to look for it; a quick tap there still counts
// as a tap on the ground.
export function Joystick({ onMove, onTap, nudge = false }) {
  const zone = useRef(null), base = useRef(null), knob = useRef(null);
  const move = useRef(onMove), tap = useRef(onTap);
  move.current = onMove; tap.current = onTap;
  useEffect(() => {
    const el = zone.current; if (!el) return undefined;
    let id = null, ox = 0, oy = 0, t0 = 0, far = 0;
    const show = (dx, dy) => { knob.current.style.transform = `translate(${dx}px,${dy}px)`; };
    const down = (e) => {
      if (id !== null) return;
      e.preventDefault(); e.stopPropagation();
      id = e.pointerId; try { el.setPointerCapture(id); } catch { /* the finger has already gone */ }
      const r = el.getBoundingClientRect(), half = base.current.offsetWidth / 2;
      ox = Math.max(r.left + half + 6, Math.min(r.right - half, e.clientX)); oy = Math.max(r.top + half, Math.min(r.bottom - half - 6, e.clientY));
      base.current.style.left = `${ox - r.left}px`; base.current.style.top = `${oy - r.top}px`; base.current.style.bottom = 'auto';
      el.classList.add('held'); t0 = performance.now(); far = 0;
      track(e);
    };
    const track = (e) => {
      if (e.pointerId !== id) return;
      let dx = e.clientX - ox, dy = e.clientY - oy; const l = Math.hypot(dx, dy); far = Math.max(far, l);
      if (l > TRAVEL) { dx *= TRAVEL / l; dy *= TRAVEL / l; }
      show(dx, dy); move.current(dx / TRAVEL, -dy / TRAVEL);
    };
    const up = (e) => {
      if (e.pointerId !== id) return;
      id = null; el.classList.remove('held'); base.current.style.left = base.current.style.top = base.current.style.bottom = ''; show(0, 0); move.current(0, 0);
      if (e.type === 'pointerup' && far < 12 && performance.now() - t0 < 220) tap.current?.(e.clientX, e.clientY);
    };
    const stop = (e) => e.preventDefault();
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', track); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
    el.addEventListener('touchstart', stop, { passive: false }); el.addEventListener('contextmenu', stop);
    return () => {
      if (id !== null) move.current(0, 0);
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', track); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('lostpointercapture', up);
      el.removeEventListener('touchstart', stop); el.removeEventListener('contextmenu', stop);
    };
  }, []);
  return (
    <div ref={zone} className={`pw-stick${nudge ? ' nudge' : ''}`} aria-hidden="true">
      <div ref={base} className="pw-stick-base">
        <i className="u" /><i className="d" /><i className="l" /><i className="r" />
        <div ref={knob} className="pw-stick-knob" />
      </div>
    </div>
  );
}

// What the big button says when something is in front of the hero.
export function promptLabel(p) {
  if (!p) return null;
  const short = p.name.length > 18 ? `${p.name.slice(0, 17).trim()}…` : p.name;
  switch (p.kind) {
    case 'stall': return p.mine ? { icon: Store, label: 'My stall' } : { icon: DoorOpen, label: `Visit ${short}` };
    case 'storefront': return { icon: DoorOpen, label: `Visit ${short}` };
    case 'lease': return p.reserved ? { icon: Lock, label: `Lot ${p.lot} · Reserved` } : { icon: KeyRound, label: `Lot ${p.lot} · For lease` };
    case 'plot': return p.reserved ? { icon: Lock, label: `Lot ${p.lot} · Reserved` } : { icon: Sparkles, label: p.plotKind === 'soon' ? 'Opening soon' : `Lot ${p.lot} · Free` };
    case 'pad': return { icon: Zap, label: 'Sellio Hop' };
    default: return null;
  }
}

// One main button for the right thumb: whatever is in front of you, or this
// player's own next step when nothing is.
export function ActionBar({ prompt, primary, onPrompt, onRecentre, onHelp }) {
  const near = promptLabel(prompt);
  const Icon = near ? near.icon : { style: Store, daily: Gift, signin: LogIn, shop: Sparkles }[primary?.icon] || Coins;
  return (
    <nav className="pw-acts" aria-label="World actions">
      <button type="button" className="pw-round" onClick={onRecentre} aria-label="Look straight ahead of your hero"><RotateCcw size={20} aria-hidden="true" /></button>
      <button type="button" className="pw-round" onClick={onHelp} aria-label="How Sellio World works, and settings"><CircleHelp size={22} aria-hidden="true" /></button>
      {(near || primary) && (
        <button type="button" key={near ? prompt.id : 'main'} className={`pw-primary pw-main${near ? ' near' : ''}`} onClick={near ? onPrompt : primary.onClick}>
          <Icon size={20} aria-hidden="true" /><span>{near ? near.label : primary.label}</span>{near && <kbd aria-hidden="true">E</kbd>}
        </button>
      )}
    </nav>
  );
}

export function KeyHints() {
  return (
    <p className="pw-keys" aria-hidden="true">
      <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk</span><span>drag to look</span><span>scroll to zoom</span><span><kbd>E</kbd> open</span>
    </p>
  );
}
