import { countryAt, metres } from './geo';

// What the map calls a place: its neighbourhood, its block and its road, read from the streets that are drawn.
const shapes = (map, layer, filter) => map.querySourceFeatures('streets', { sourceLayer: layer, ...(filter && { filter }) });
const nameOf = (p, language) => p[`name:${language === 'zh' ? 'zh-Hans' : language}`] || p[`name:${language}`] || p['name:en'] || p.name;
const pointOf = (g) => (g.type === 'MultiPoint' ? g.coordinates[0] : g.coordinates);
const onFoot = (p) => /^(path|track)/.test(p.class) && p.subclass !== 'pedestrian'; // (a shopping street without cars is a street)
const NOT_HOMES = /\b(checkpoint|constituency)\b/i; // (a border crossing and an election district are on the map as a quarter and a suburb)
const RANK = [{ quarter: 1, suburb: 1.6, village: 1, town: 1.8 }, { neighbourhood: 1, hamlet: 1, isolated_dwelling: 1 }, { borough: 1, city: 1 }], REACH = [4500, 3000, 40000];

// (Close in, the map holds little more than the screen shows, and the point a neighbourhood's name hangs on may lie
// outside that: the ones seen from higher up are remembered.)
const seen = new WeakMap(); // map -> Map

/** The quarter or town a place is in; failing that, whatever small place is near, then the city. Never one across the
 *  border (Johor Bahru is nearer to Woodlands than the middle of Singapore is), and not just "Singapore" in Singapore:
 *  then there is no name, and the page says the road. */
export function areaName(map, at, language) {
  if (!seen.has(map)) seen.set(map, new Map());
  const known = seen.get(map);
  for (const f of shapes(map, 'place', ['match', ['get', 'class'], RANK.flatMap((r) => Object.keys(r)), true, false])) {
    const name = nameOf(f.properties, language), spot = pointOf(f.geometry);
    if (name && !NOT_HOMES.test(f.properties['name:en'] || f.properties.name || '')) known.set(`${f.properties.class}|${name}|${spot.map((v) => v.toFixed(3))}`, { name, kind: f.properties.class, spot });
  }
  const land = countryAt(at), ours = (p) => { const other = land && countryAt(p.spot); return !other || other === land; };
  const around = [...known.values()].filter(ours).map((p) => ({ ...p, away: metres(at, p.spot) }));
  return (land === 'Singapore' ? RANK.slice(0, 2) : RANK).map((r, i) => around.filter((p) => r[p.kind] && p.away * r[p.kind] < REACH[i]).sort((a, b) => a.away * r[a.kind] - b.away * r[b.kind])[0]).find(Boolean)?.name || null;
}

/** The number of the building and the road beside a place, where the map has them: { number, road }. (A footpath with a
 *  name, a park connector say, only where there is no road.) */
export function spotName(map, at, language) {
  const kx = 111320 * Math.cos((at[1] * Math.PI) / 180), to = ([x, y]) => [(x - at[0]) * kx, (y - at[1]) * 110574];
  // how far a line is, in metres, and whether that is where it ends
  const beside = (line) => {
    let away = Infinity, end = false;
    for (let i = 1; i < line.length; i += 1) {
      const [ax, ay] = to(line[i - 1]), [bx, by] = to(line[i]), dx = bx - ax, dy = by - ay, k = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + dx * k, ay + dy * k);
      if (d < away) { away = d; end = (k === 0 && i === 1) || (k === 1 && i === line.length - 1); }
    }
    return { away, end };
  };
  const roads = {};
  for (const f of shapes(map, 'transportation_name')) {
    if (!/LineString/.test(f.geometry.type) || /motorway|trunk/.test(f.properties.class)) continue;
    const name = nameOf(f.properties, language); if (!name) continue;
    for (const line of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates) (roads[name] ||= []).push({ ...beside(line), foot: onFoot(f.properties) });
  }
  // (at a junction the side street is as near as the road it comes out on: the one that goes on past counts as nearer)
  const nearest = Object.entries(roads).map(([name, parts]) => {
    const away = Math.min(...parts.map((p) => p.away)), here = parts.filter((p) => p.away < away + 1);
    return { name, away, sort: away + (here.some((p) => !p.end) || here.length > 1 ? 0 : 15) + (parts.every((p) => p.foot) ? 100 : 0) };
  }).filter((r) => r.away < 90).sort((a, b) => a.sort - b.sort)[0];
  const house = shapes(map, 'housenumber').map((f) => ({ name: f.properties.housenumber, away: Math.hypot(...to(pointOf(f.geometry))) })).filter((h) => h.name && h.away < 38).sort((a, b) => a.away - b.away)[0];
  return { number: house?.name || null, road: nearest?.name || null };
}
