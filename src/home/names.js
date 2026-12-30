import { metres } from './geo';

// What the map calls a place: its neighbourhood, its block and its road, read from the streets that are drawn.
const shapes = (map, layer, filter) => map.querySourceFeatures('streets', { sourceLayer: layer, ...(filter && { filter }) });
const nameOf = (p, language) => p[`name:${language === 'zh' ? 'zh-Hans' : language}`] || p[`name:${language}`] || p['name:en'] || p.name;
const pointOf = (g) => (g.type === 'MultiPoint' ? g.coordinates[0] : g.coordinates);
const RANK = [{ quarter: 1, suburb: 1.6, village: 1, town: 1.8 }, { neighbourhood: 1, hamlet: 1, isolated_dwelling: 1 }, { borough: 1, city: 1 }], REACH = [4500, 3000, 40000];

// (Close in, the map holds little more than the screen shows, and the point a neighbourhood's name hangs on may lie
// outside that: the ones seen from higher up are remembered.)
const seen = new WeakMap(); // map -> Map

/** The quarter or town a place is in; failing that, whatever small place is near, then the city. */
export function areaName(map, at, language) {
  if (!seen.has(map)) seen.set(map, new Map());
  const known = seen.get(map);
  for (const f of shapes(map, 'place', ['match', ['get', 'class'], RANK.flatMap((r) => Object.keys(r)), true, false])) {
    const name = nameOf(f.properties, language), spot = pointOf(f.geometry);
    if (name) known.set(`${f.properties.class}|${name}|${spot.map((v) => v.toFixed(3))}`, { name, kind: f.properties.class, spot });
  }
  const around = [...known.values()].map((p) => ({ ...p, away: metres(at, p.spot) }));
  return RANK.map((r, i) => around.filter((p) => r[p.kind] && p.away * r[p.kind] < REACH[i]).sort((a, b) => a.away * r[a.kind] - b.away * r[b.kind])[0]).find(Boolean)?.name || null;
}

/** The number of the building and the road beside a place, where the map has them: { number, road }. */
export function spotName(map, at, language) {
  const kx = 111320 * Math.cos((at[1] * Math.PI) / 180), to = ([x, y]) => [(x - at[0]) * kx, (y - at[1]) * 110574];
  const beside = (line) => { let best = Infinity; for (let i = 1; i < line.length; i += 1) { const [ax, ay] = to(line[i - 1]), [bx, by] = to(line[i]), dx = bx - ax, dy = by - ay, k = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))); best = Math.min(best, Math.hypot(ax + dx * k, ay + dy * k)); } return best; };
  const nearest = (list, reach) => list.filter((x) => x.name && x.away < reach).sort((a, b) => a.away - b.away)[0]?.name || null;
  return {
    number: nearest(shapes(map, 'housenumber').map((f) => ({ name: f.properties.housenumber, away: Math.hypot(...to(pointOf(f.geometry))) })), 38),
    road: nearest(shapes(map, 'transportation_name').filter((f) => /LineString/.test(f.geometry.type) && !/motorway|trunk/.test(f.properties.class)).map((f) => ({ name: nameOf(f.properties, language), away: Math.min(...(f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates).map(beside)) })), 90),
  };
}
