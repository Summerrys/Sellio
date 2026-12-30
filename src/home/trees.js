// Trees for Home's map. OpenStreetMap knows few of a city's trees, so these are made up: scattered over the
// parks and the grass that are there, and in a row along the streets, never on a road or in a building. The
// same patch of ground always gets the same trees, whichever way the map comes to it.
const REACH = 640; // metres from the middle of the view, each way
const GRAIN = 2; // metres a dot of the working picture stands for
const MOST = 900;
const rad = Math.PI / 180;
const dice = (a, b) => { let h = Math.imul(a, 374761393) + Math.imul(b, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const parts = (g) => (g.type.startsWith('Multi') ? g.coordinates : [g.coordinates]);

/** greens, streets, buildings: the map's own shapes round `at` ([lng, lat]). Gives the trees as GeoJSON. */
export function plant({ greens, streets, buildings, at }) {
  const KY = 110574, KX = 111320 * Math.cos(at[1] * rad), side = Math.round((REACH * 2) / GRAIN);
  const px = (p) => [((p[0] - at[0]) * KX + REACH) / GRAIN, (REACH - (p[1] - at[1]) * KY) / GRAIN];
  const canvas = document.createElement('canvas'); canvas.width = side; canvas.height = side;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  const trace = (points) => points.forEach((p, i) => { const [x, y] = px(p); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
  // the ground, painted: green where trees may stand, then red over what is taken
  for (const f of greens) { c.fillStyle = f.dense ? '#00ff00' : '#008000'; for (const polygon of parts(f.geometry)) { c.beginPath(); polygon.forEach(trace); c.fill('evenodd'); } }
  c.fillStyle = c.strokeStyle = '#ff0000'; c.lineCap = c.lineJoin = 'round';
  c.lineWidth = 8 / GRAIN; for (const f of buildings) for (const polygon of parts(f.geometry)) { c.beginPath(); polygon.forEach(trace); c.fill('evenodd'); c.stroke(); }
  for (const f of streets) { c.lineWidth = (f.half * 2) / GRAIN; for (const l of parts(f.geometry)) { c.beginPath(); trace(l); c.stroke(); } }
  const dots = c.getImageData(0, 0, side, side).data;
  const ground = (x, y) => { const i = Math.round((REACH - y) / GRAIN) * side + Math.round((x + REACH) / GRAIN); return i < 0 || i >= side * side || Math.abs(x) >= REACH || Math.abs(y) >= REACH ? null : dots.subarray(i * 4, i * 4 + 3); };

  const spots = [];
  const stand = (x, y, r) => spots.push({ x, y, size: 0.85 + r * 0.5, shade: Math.floor(r * 997) % 3, turn: r * 6.28 });
  // in the green: a grid laid over the whole world, so that it stays where it is as the view moves
  const step = 17, x0 = Math.floor((at[0] * KX - REACH) / step), y0 = Math.floor((at[1] * KY - REACH) / step), n = Math.ceil((REACH * 2) / step);
  for (let i = 0; i <= n; i += 1) for (let j = 0; j <= n; j += 1) {
    const a = x0 + i, b = y0 + j, r = dice(a, b), x = (a + 0.15 + dice(b, a + 7) * 0.7) * step - at[0] * KX, y = (b + 0.15 + dice(a + 3, b) * 0.7) * step - at[1] * KY, g = ground(x, y);
    if (g && g[0] < 90 && g[1] > 60 && r < (g[1] > 200 ? 0.62 : 0.3)) stand(x, y, dice(b + 1, a));
  }
  // along the streets: one every so often, now on this side, now on the other
  for (const f of streets) {
    if (!f.row) continue;
    for (const l of parts(f.geometry)) {
      const line = l.map((p) => [(p[0] - at[0]) * KX, (p[1] - at[1]) * KY]); let along = 6;
      for (let i = 1, gone = 0; i < line.length; i += 1) {
        const [ax, ay] = line[i - 1], dx = line[i][0] - ax, dy = line[i][1] - ay, long = Math.hypot(dx, dy); if (!long) continue;
        while (along <= gone + long) {
          const t = (along - gone) / long, k = Math.round(along), r = dice(Math.round(l[0][0] * 1e5) + k, Math.round(l[0][1] * 1e5) - k), s = r < 0.5 ? -1 : 1, off = f.half + 4.5, x = ax + dx * t - (dy / long) * off * s, y = ay + dy * t + (dx / long) * off * s, g = ground(x, y);
          if (g && g[0] < 90) stand(x, y, dice(k, Math.round(r * 1e6)));
          along += 22 + r * 20;
        }
        gone += long;
      }
    }
  }
  spots.sort((a, b) => a.x * a.x + a.y * a.y - b.x * b.x - b.y * b.y);
  const features = [];
  for (const t of spots.slice(0, MOST)) for (const [r, low, high] of [[3.5, 1.8, 6.2], [2.3, 6.2, 8.8]]) {
    const ring = []; for (let i = 0; i <= 7; i += 1) { const a = t.turn + ((i % 7) * Math.PI * 2) / 7; ring.push([at[0] + (t.x + Math.cos(a) * r * t.size) / KX, at[1] + (t.y + Math.sin(a) * r * t.size) / KY]); }
    features.push({ type: 'Feature', properties: { s: t.shade, b: low * t.size, h: high * t.size }, geometry: { type: 'Polygon', coordinates: [ring] } });
  }
  return { type: 'FeatureCollection', features };
}
