import { drawGround2D } from './ground';

// The round map in the corner, turned the way you are looking: the island
// drawn once, then the shops, pads and coins on top of a turning cut-out.
const DISTRICT_TINT = { fnb: '#e0449a', popup: '#8b2fc9', retail: '#8b72b8', services: '#3f9d6b' };

export function createMiniMap(layout) {
  let base = null, theme = 'day', canvas = null, g = null, last = 0;
  function paint() {
    base = drawGround2D(layout, theme, 2);
    const { g: c, X, Y, pxPerM: k } = base;
    const box = (p, colour) => { c.fillStyle = colour; c.fillRect(X(p.x - p.w / 2), Y(p.y + p.d / 2), p.w * k, p.d * k); };
    for (const t of layout.trees) { c.fillStyle = theme === 'dusk' ? 'rgba(52,92,62,.55)' : 'rgba(76,146,82,.5)'; c.beginPath(); c.arc(X(t.x), Y(t.y), 2 * t.s * k * 0.8, 0, 7); c.fill(); }
    for (const b of layout.blocks) box(b, '#b8aecb');
    for (const p of layout.fnbPlots) if (p.kind !== 'garden') box(p, p.kind === 'shop' ? DISTRICT_TINT.fnb : '#d9c9e4');
    for (const p of layout.leasePlots) box(p, '#d9c9e4');
    const s = layout.street;
    for (const side of [-1, 1]) { c.fillStyle = '#c9825f'; c.fillRect(X(s.x + side * 11.6 - 2.5), Y(s.toMapY(21) + 2), 5 * k, (s.toMapY(21) - s.toMapY(s.geo.farZ)) * k); }
    c.fillStyle = '#86d3ec'; c.beginPath(); c.arc(X(layout.fountain.x), Y(layout.fountain.y), 7 * k, 0, 7); c.fill();
    c.fillStyle = '#ffc23d'; c.beginPath(); c.arc(X(layout.fountain.x), Y(layout.fountain.y), 2.6 * k, 0, 7); c.fill();
  }
  return {
    attach(el) { canvas = el; g = el ? el.getContext('2d') : null; last = 0; },
    setTheme(name) { if (name === theme && base) return; theme = name; base = null; last = 0; },
    /** `state`: { x, y, heading, yaw, coins: [{x,y,night}], stalls: [{x,y,mine}], pads } in map metres */
    draw(now, state) {
      if (!g || now - last < 60) return; // about 16 times a second is plenty
      last = now;
      if (!base) paint();
      const css = canvas.clientWidth || 92, dpr = Math.min(3, window.devicePixelRatio || 1), size = Math.round(css * dpr);
      if (canvas.width !== size) { canvas.width = size; canvas.height = size; }
      const radius = 46, k = size / 2 / radius, c = size / 2; // metres shown from the middle, pixels per metre
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, size, size);
      g.save(); g.beginPath(); g.arc(c, c, c, 0, 7); g.clip();
      g.fillStyle = theme === 'dusk' ? '#4b4f91' : '#9cd2ea'; g.fillRect(0, 0, size, size);
      g.translate(c, c); g.rotate(state.yaw); // the way you look is up
      g.imageSmoothingEnabled = true;
      g.scale(k / base.pxPerM, k / base.pxPerM); g.drawImage(base.canvas, -base.X(state.x), -base.Y(state.y));
      g.setTransform(1, 0, 0, 1, 0, 0);
      const cos = Math.cos(state.yaw), sin = Math.sin(state.yaw);
      const at = (x, y) => { const dx = (x - state.x) * k, dy = -(y - state.y) * k; return [c + dx * cos - dy * sin, c + dx * sin + dy * cos]; };
      const dot = (x, y, r, fill, ring) => { const [px, py] = at(x, y); if (Math.hypot(px - c, py - c) > c + r) return; g.beginPath(); g.arc(px, py, r * dpr, 0, 7); g.fillStyle = fill; g.fill(); if (ring) { g.lineWidth = 1.4 * dpr; g.strokeStyle = ring; g.stroke(); } };
      for (const s of state.stalls) dot(s.x, s.y, s.mine ? 4 : 3, s.mine ? '#e0449a' : '#8b2fc9', '#fff');
      for (const p of state.pads) dot(p.x, p.y, 3.6, '#ff7ac8', '#fff');
      for (const m of state.coins) dot(m.x, m.y, 2.3, m.night ? '#c79bff' : '#ffc23d', '#a86a00');
      // north
      const nx = c - Math.sin(-state.yaw) * (c - 9 * dpr), ny = c - Math.cos(-state.yaw) * (c - 9 * dpr);
      g.fillStyle = 'rgba(42,24,56,.78)'; g.beginPath(); g.arc(nx, ny, 7 * dpr, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.font = `700 ${9 * dpr}px Fredoka, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', nx, ny + 0.5 * dpr);
      // you
      g.translate(c, c); g.rotate(state.yaw + Math.PI - state.heading);
      g.beginPath(); g.moveTo(0, -9 * dpr); g.lineTo(6.4 * dpr, 7 * dpr); g.lineTo(0, 3.6 * dpr); g.lineTo(-6.4 * dpr, 7 * dpr); g.closePath();
      g.fillStyle = '#fff'; g.shadowColor = 'rgba(30,10,50,.5)'; g.shadowBlur = 4 * dpr; g.fill(); g.shadowBlur = 0;
      g.lineWidth = 1.6 * dpr; g.strokeStyle = '#2a1838'; g.stroke();
      g.restore();
    },
  };
}
