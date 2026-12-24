// Fingers, mouse and wheel on the picture. One finger (or a mouse drag) looks
// around, two fingers zoom and turn, a short tap is a tap. The joystick is a
// separate element with its own finger, so both thumbs work at once.

const TAP_MS = 420, TAP_PX = { mouse: 5, touch: 11, pen: 8 };

export function createInput(el, { tap, look, lookEnd, zoom, hover, touched }) {
  const fingers = new Map();
  let trail = [];
  const now = () => performance.now();
  // a full swipe across a phone turns the view about 170 degrees
  const perPx = (type) => (type === 'mouse' ? 0.0062 : 3.0 / Math.max(340, Math.min(el.clientWidth, el.clientHeight, 560)));

  function down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
    try { el.setPointerCapture(e.pointerId); } catch { /* the pointer has already gone */ }
    touched?.();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: now(), type: e.pointerType || 'touch', button: e.button, moved: fingers.size > 0 });
    if (fingers.size > 1) for (const f of fingers.values()) f.moved = true; // two fingers are never a tap
    trail = [];
    e.preventDefault();
  }
  function move(e) {
    const f = fingers.get(e.pointerId);
    if (!f) { if (e.pointerType === 'mouse') hover?.(e.clientX, e.clientY); return; }
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    if (fingers.size === 1) {
      if (!f.moved && Math.hypot(e.clientX - f.x0, e.clientY - f.y0) < (TAP_PX[f.type] || 9)) return;
      if (!f.moved) { f.moved = true; f.x = e.clientX; f.y = e.clientY; return; } // start from here: no jump
      f.x = e.clientX; f.y = e.clientY;
      const k = perPx(f.type);
      look(dx * k, dy * k * 0.8);
      trail.push([now(), dx * k]); if (trail.length > 12) trail.shift();
      return;
    }
    const [a, b] = [...fingers.values()];
    const d0 = Math.hypot(a.x - b.x, a.y - b.y) || 1, g0 = Math.atan2(a.y - b.y, a.x - b.x), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    f.x = e.clientX; f.y = e.clientY;
    const d1 = Math.hypot(a.x - b.x, a.y - b.y) || 1; let turn = Math.atan2(a.y - b.y, a.x - b.x) - g0;
    if (turn > Math.PI) turn -= Math.PI * 2; if (turn < -Math.PI) turn += Math.PI * 2;
    zoom(d0 / d1);
    const k = perPx(f.type);
    look(((a.x + b.x) / 2 - mx) * k + turn, ((a.y + b.y) / 2 - my) * k * 0.8);
  }
  function up(e) {
    const f = fingers.get(e.pointerId); if (!f) return;
    fingers.delete(e.pointerId);
    if (fingers.size) { trail = []; return; }
    if (!f.moved) { if (e.type === 'pointerup' && now() - f.t0 < TAP_MS && f.button !== 2) tap(e.clientX, e.clientY, f.type); return; }
    // a flick keeps the view turning for a moment
    const t = now(), recent = trail.filter(([at]) => t - at < 90);
    const speed = recent.length > 2 ? recent.reduce((s, [, v]) => s + v, 0) / Math.max(0.03, (t - recent[0][0]) / 1000) : 0;
    lookEnd(Math.abs(speed) > 0.6 ? speed * 0.6 : 0);
  }
  const wheel = (e) => { e.preventDefault(); touched?.(); const u = e.deltaMode === 1 ? 30 : 1; zoom(Math.exp(Math.max(-120, Math.min(120, e.deltaY * u)) * (e.ctrlKey ? 0.012 : 0.0016))); };
  const stop = (e) => e.preventDefault();
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', wheel, { passive: false });
  el.addEventListener('contextmenu', stop);
  el.addEventListener('touchstart', stop, { passive: false }); // no double-tap zoom or selection on phones
  el.addEventListener('gesturestart', stop);
  return {
    get busy() { return fingers.size > 0; },
    dispose() {
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel); el.removeEventListener('contextmenu', stop); el.removeEventListener('touchstart', stop); el.removeEventListener('gesturestart', stop);
      fingers.clear();
    },
  };
}
