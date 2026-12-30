// The little pictures on Home's map, drawn on a canvas once and handed to the map: a shop's pin, a group
// of shops, an MRT station. The icons are lucide's, as everywhere in Sellio.
import { __iconNode as coffee } from 'lucide-react/icons/coffee';
import { __iconNode as store } from 'lucide-react/icons/store';
import { __iconNode as bag } from 'lucide-react/icons/shopping-bag';
import { __iconNode as gift } from 'lucide-react/icons/gift';
import { __iconNode as cake } from 'lucide-react/icons/cake-slice';
import { __iconNode as cookie } from 'lucide-react/icons/cookie';
import { __iconNode as soup } from 'lucide-react/icons/soup';
import { __iconNode as salad } from 'lucide-react/icons/salad';
import { __iconNode as wheat } from 'lucide-react/icons/wheat';
import { __iconNode as flame } from 'lucide-react/icons/flame';
import { __iconNode as leaf } from 'lucide-react/icons/leaf';
import { __iconNode as fish } from 'lucide-react/icons/fish';
import { __iconNode as utensils } from 'lucide-react/icons/utensils';
import { __iconNode as pot } from 'lucide-react/icons/cooking-pot';
import { __iconNode as pill } from 'lucide-react/icons/pill';
import { __iconNode as croissant } from 'lucide-react/icons/croissant';
import { __iconNode as trees } from 'lucide-react/icons/trees';
import { __iconNode as train } from 'lucide-react/icons/train-front';
import { __iconNode as sparkles } from 'lucide-react/icons/sparkles';
import { __iconNode as shirt } from 'lucide-react/icons/shirt';

const ICONS = { coffee, store, bag, gift, cake, cookie, soup, salad, wheat, flame, leaf, fish, utensils, pot, pill, croissant, trees, train, sparkles, shirt };
const RATIO = 3;

function strokeIcon(c, name, x, y, size, width = 2) {
  c.save(); c.translate(x - size / 2, y - size / 2); c.scale(size / 24, size / 24);
  c.lineWidth = width; c.lineCap = 'round'; c.lineJoin = 'round';
  for (const [tag, a] of ICONS[name] || ICONS.store) {
    let p;
    if (tag === 'path') p = new Path2D(a.d);
    else { p = new Path2D(); const n = (k) => Number(a[k] || 0); if (tag === 'circle') p.arc(n('cx'), n('cy'), n('r'), 0, 7); else if (tag === 'rect') p.roundRect(n('x'), n('y'), n('width'), n('height'), n('rx')); else if (tag === 'line') { p.moveTo(n('x1'), n('y1')); p.lineTo(n('x2'), n('y2')); } }
    c.stroke(p);
  }
  c.restore();
}
function canvas(w, h) { const el = document.createElement('canvas'); el.width = w * RATIO; el.height = h * RATIO; const c = el.getContext('2d'); c.scale(RATIO, RATIO); return [el, c]; }
const picture = (el) => ({ image: el.getContext('2d').getImageData(0, 0, el.width, el.height), ratio: RATIO });

// A shop: its colour, a white ring and what it sells. The chosen one is bigger, on a point.
export function shopPin(icon, [from, to], chosen = false) {
  const r = chosen ? 23 : 15.5, pad = 4, w = (r + pad) * 2, h = w + (chosen ? 9 : 0), x = w / 2, y = r + pad;
  const [el, c] = canvas(w, h);
  c.shadowColor = 'rgba(30,18,56,.34)'; c.shadowBlur = 5 * RATIO; c.shadowOffsetY = 1.6 * RATIO;
  c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, r, 0, 7); if (chosen) { c.moveTo(x - 8, y + r - 3); c.lineTo(x, y + r + 8.5); c.lineTo(x + 8, y + r - 3); } c.fill();
  c.shadowColor = 'transparent';
  const g = c.createLinearGradient(0, y - r, 0, y + r); g.addColorStop(0, from); g.addColorStop(1, to);
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r - 2.4, 0, 7); c.fill();
  c.strokeStyle = '#fff'; strokeIcon(c, icon, x, y, chosen ? 24 : 16.5, 2.1);
  return picture(el);
}
/** The chosen pin as a picture for the page: { src, width, height }. */
export function pinPicture(icon, colours) {
  const { image } = shopPin(icon, colours, true), el = document.createElement('canvas');
  el.width = image.width; el.height = image.height; el.getContext('2d').putImageData(image, 0, 0);
  return { src: el.toDataURL(), width: el.width / RATIO, height: el.height / RATIO };
}
export function groupPin([from, to]) {
  const [el, c] = canvas(52, 52); c.shadowColor = 'rgba(30,18,56,.3)'; c.shadowBlur = 5 * RATIO; c.shadowOffsetY = 1.5 * RATIO;
  c.fillStyle = '#fff'; c.beginPath(); c.arc(26, 26, 20, 0, 7); c.fill(); c.shadowColor = 'transparent';
  const g = c.createLinearGradient(8, 8, 44, 44); g.addColorStop(0, from); g.addColorStop(1, to); c.fillStyle = g; c.beginPath(); c.arc(26, 26, 17.4, 0, 7); c.fill();
  return picture(el);
}
export const LINE = { NS: '#d42e12', EW: '#009645', CG: '#009645', NE: '#9900aa', CC: '#fa9e0d', CE: '#fa9e0d', DT: '#005ec4', TE: '#9d5b25' };
export function stationPin(codes) {
  const list = codes.slice(0, 3), one = 27, [el, c] = canvas(list.length * one + 8, 24);
  c.shadowColor = 'rgba(30,18,56,.28)'; c.shadowBlur = 3 * RATIO; c.shadowOffsetY = RATIO; c.fillStyle = '#fff'; c.beginPath(); c.roundRect(3, 3, list.length * one + 2, 17, 5); c.fill(); c.shadowColor = 'transparent';
  list.forEach((code, i) => { c.fillStyle = LINE[code.slice(0, 2)] || '#748477'; c.beginPath(); c.roundRect(4.5 + i * one, 4.5, one - 1, 14, 3.6); c.fill(); c.fillStyle = '#fff'; c.font = '700 9px Inter,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(code, 4 + i * one + one / 2, 11.9); });
  return picture(el);
}
export function parkPin() {
  const [el, c] = canvas(26, 26); c.shadowColor = 'rgba(30,18,56,.26)'; c.shadowBlur = 3 * RATIO; c.shadowOffsetY = RATIO; c.fillStyle = '#fff'; c.beginPath(); c.arc(13, 13, 10, 0, 7); c.fill(); c.shadowColor = 'transparent';
  c.fillStyle = '#3f9b3a'; c.beginPath(); c.arc(13, 13, 8.4, 0, 7); c.fill(); c.strokeStyle = '#fff'; strokeIcon(c, 'trees', 13, 13, 11.5, 2.3);
  return picture(el);
}
// A station outside Singapore: a train.
export function trainPin() {
  const [el, c] = canvas(26, 26); c.shadowColor = 'rgba(30,18,56,.26)'; c.shadowBlur = 3 * RATIO; c.shadowOffsetY = RATIO; c.fillStyle = '#fff'; c.beginPath(); c.arc(13, 13, 10, 0, 7); c.fill(); c.shadowColor = 'transparent';
  c.fillStyle = '#4b4a7a'; c.beginPath(); c.arc(13, 13, 8.4, 0, 7); c.fill(); c.strokeStyle = '#fff'; strokeIcon(c, 'train', 13, 13, 11, 2.4);
  return picture(el);
}

/** The picture the map asks for by this name (mapStyle.js), or null when it has none. tint: TINT there. */
export function mapPicture(id, tint) {
  const [, type, icon, up] = id.match(/^pin-(merchant|home)-([a-z]+)(-on)?$/) || [];
  if (type) return shopPin(icon, tint[type], !!up);
  if (id.startsWith('mrt-')) return stationPin(id.slice(4).split('-'));
  if (id === 'room') return { image: { width: 48, height: 48, data: new Uint8Array(48 * 48 * 4) }, ratio: 1 };
  return { park: parkPin, train: trainPin, group: () => groupPin(['#3b82f6', '#9333ea']) }[id]?.() || null;
}
