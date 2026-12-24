import { polygon, line, rect, circle, smoothClosed, smoothOpen, offsetClosed, polygonArea, pointInPolygon } from './geo';
import { rng } from '../engine/kit';
import { streetGeometry } from '../engine/constants';

// The island of Sellio World, laid out in metres around Sellio Plaza (0, 0).
// North-west: Retail Avenue. North-east: Services Garden. South-west: F&B
// District. South-east: Pop-up Street. Everything the world draws, everything
// the player can walk on and every wall the camera has to respect comes from
// here. Streets, and the island with them, are sized to the shops there are,
// so the walk between places stays short; they grow as shops join.

// (heading: which way the hero faces on arrival, as a three.js y rotation: 0 is south)
export const DISTRICTS = [
  { key: 'fnb', name: 'F&B District', status: 'live', blurb: 'Cafés, restaurants and bakeries in full storefronts', center: [-86, -80], pad: [-28, -80], heading: -Math.PI / 2 },
  { key: 'popup', name: 'Pop-up Street', status: 'live', blurb: 'Home sellers’ stalls, coins and daily rewards', center: [84, -62], pad: [84, -27], heading: 0 },
  { key: 'retail', name: 'Retail Avenue', status: 'live', blurb: 'Boutiques and product-led shops', center: [-108, 124], pad: [-64, 118], heading: -Math.PI / 2 },
  { key: 'services', name: 'Services Garden', status: 'live', blurb: 'Studios, wellness and appointment-led services', center: [108, 124], pad: [64, 118], heading: Math.PI / 2 },
];
export const PLAZA = { key: 'plaza', name: 'Sellio Plaza', center: [0, 0], radius: 34, pad: [0, 23], heading: 0 };
export const STREET_X = 84;            // Pop-up Street's centre line, metres east
export const STREET_ENTRANCE_Y = -40;  // where the street meets the avenue from the plaza
export const FNB_BOULEVARD_Y = -80;
export const PAD_RADIUS = 3.6;
export const BOULEVARD_HALF = 8.5; // storefront fronts stand this far either side of the boulevard's centre
const OPEN_PLOTS = 5;                  // "Open for lease!" units after the last café
const MIN_PER_SIDE = 3;                // a street is never shorter than this
const FNB_FIRST = -56;
const MAKAN_RADIUS = 20;
// Retail Avenue and Services Garden, laid out like the F&B District: a Sellio
// Hop pad on a forecourt, a gateway arch, then a boulevard of shop units that
// ends in a small square. `dir` is the way the boulevard runs from its gate
// (-1 west, 1 east). Until merchants move in, every unit is "Open for lease!".
export const BUSINESS_STREETS = [
  { key: 'retail', name: 'Retail Avenue', pad: -64, gate: -82, y: 118, dir: -1 },
  { key: 'services', name: 'Services Garden', pad: 64, gate: 82, y: 118, dir: 1 },
];
const PLAZA_TO_STREET_PAD = -27;       // the Hop pad in front of the street
const UNIT_GAP = 14.5;                 // unit centres along a boulevard
const SQUARE_RADIUS = 13;

const ISLAND_CTRL = [
  [-257, 31], [-251, 117], [-204, 168], [-94, 189], [-16, 193], [47, 186], [133, 190], [228, 161], [264, 94],
  [261, 8], [239, -64], [209, -117], [190, -186], [125, -215], [31, -201], [-47, -187], [-133, -195], [-220, -159], [-261, -86],
];

const PASTELS = ['#f6c9a8', '#bfe3d0', '#f7e3a1', '#c9d3f5', '#f4b8c8', '#d7c4ef', '#fbd9b9', '#cfe8f0'];

/**
 * Who has which lot: an array by lot (lot 1 first) of shops and of lots kept
 * for a shop that isn't there now ({ reserved: true, name }; no name: a shop
 * that is closed for the moment). A shop without a lot number takes the next
 * free one.
 */
export function toLots(shops = [], reserved = []) {
  const lots = [];
  for (const r of reserved) lots[r.lot - 1] = { reserved: true, name: r.name || '' };
  for (const s of shops) if (s.lot && !lots[s.lot - 1]) lots[s.lot - 1] = s;
  for (const s of shops) if (!lots.includes(s)) { let i = 0; while (lots[i]) i++; lots[i] = s; }
  return Array.from(lots, (l) => l || null);
}

/**
 * Builds the island for this many Pop-up Street shops (the street grows with
 * them) and this many F&B storefronts.
 */
export function buildLayout({ popupLayout = null, popupShops = 0, fnbCount = 0 } = {}) {
  const geo = streetGeometry(popupLayout, popupShops);
  const R = rng(20261014);
  const F = [];        // ground shapes, drawn in this order
  const blockers = []; // polygons the hero cannot walk through
  const walkways = []; // drawn after the blockers: bridges
  const solids = [];   // shops, stalls and blocks that fade when they hide the hero: { x0, x1, y0, y1, h0, h1, ... }
  const rows = [];     // rows of houses, which open up where they hide the hero
  const trees = [], lamps = [], benches = [], beds = [], signs = [], blocks = [];
  const box = (x, y, w, d, h1) => ({ x, y, x0: x - w / 2, x1: x + w / 2, y0: y - d / 2, y1: y + d / 2, h0: 0, h1, k: 0 });
  const solid = (x, y, w, d, h1, half, slot = null) => solids.push({ ...box(x, y, w, d, h1), half, slot });

  /* how long the two growing streets are, and an island big enough for them */
  const toMapY = (z) => STREET_ENTRANCE_Y - (geo.walkZMax - z); // street-local z to map y
  const streetTo = toMapY(geo.farZ);
  const fnbPerSide = Math.max(MIN_PER_SIDE, Math.ceil((fnbCount + OPEN_PLOTS) / 2));
  const fnbLast = FNB_FIRST - (fnbPerSide - 1) * UNIT_GAP;
  const makan = { x: fnbLast - 6.25 - 3 - MAKAN_RADIUS, y: FNB_BOULEVARD_Y, r: MAKAN_RADIUS };
  const west = Math.max(1, (Math.abs(makan.x) + makan.r + 24) / 258), south = Math.max(1, (Math.abs(streetTo) + 24) / 206);

  /* island and its rim */
  let island = smoothClosed(ISLAND_CTRL.map(([x, y]) => [x < 0 ? x * west : x, y < 0 ? y * south : y]), 8);
  if (polygonArea(island) < 0) island = island.reverse();
  const inner = offsetClosed(island, 3);
  F.push(polygon(island, { kind: 'land' }));
  const promenade = offsetClosed(island, 12);
  F.push(line([...promenade, promenade[0]], { kind: 'path', width: 5, tone: 'promenade' }));
  const treeZone = offsetClosed(island, 7);

  /* districts (tinted ground) */
  const district = (key, pts) => F.push(polygon(pts, { kind: 'district', key }));
  district('retail', [[-206, 86], [-30, 74], [-26, 170], [-168, 164], [-214, 120]]);
  district('services', [[30, 74], [206, 86], [214, 120], [168, 164], [34, 170]]);
  district('fnb', [[makan.x - makan.r - 10, -50], [-16, -50], [-16, -110], [makan.x - makan.r - 10, -110]]);
  district('popup', [[STREET_X - 14.2, STREET_ENTRANCE_Y + 2], [STREET_X + 14.2, STREET_ENTRANCE_Y + 2], [STREET_X + 14.2, streetTo + 1], [STREET_X - 14.2, streetTo + 1]]);

  /* parks: lawns between the districts */
  const park = (pts) => F.push(polygon(pts, { kind: 'park' }));
  park([[-226, -114], [-44, -114], [-54, -164], [-125, -178], [-204, -148]]);
  park([[STREET_X + 24, -44], [222, -52], [206, -110], [178, -172], [STREET_X + 24, -190 * south]]);
  park([[-32, 40], [32, 40], [26, 54], [-26, 54]]);
  park(smoothClosed([[-62, -16], [-50, -36], [-30, -44], [-36, -24]], 4));
  park(smoothClosed([[14, -96], [54, -98], [58, -146], [34, -168], [4, -130]], 4));

  /* water: the canal from the north shore into the plaza pond, Services pools */
  const canal = smoothOpen([[6, 190], [-6, 160], [7, 126], [-4, 98], [0, 76]], 8);
  const canalPoly = [...canal.map(([x, y]) => [x - 7, y]), ...canal.slice().reverse().map(([x, y]) => [x + 7, y])];
  F.push(polygon(canalPoly, { kind: 'water' })); blockers.push(canalPoly);
  const pond = circle(0, 70, 16, 40); F.push(polygon(pond, { kind: 'water' })); blockers.push(pond);
  for (const [cx, cy, r] of [[112, 74, 10], [158, 80, 9]]) { const p = circle(cx, cy, r, 36); F.push(polygon(p, { kind: 'water' })); blockers.push(p); }
  // A footbridge over the canal joins Retail Avenue and Services Garden.
  const bridge = { x: 1.5, y: 104, length: 26, width: 4.6 };
  walkways.push(rect(bridge.x, bridge.y, bridge.length, bridge.width));

  /* Sellio Plaza */
  F.push(polygon(circle(0, 0, PLAZA.radius, 64), { kind: 'plaza', tone: 'plaza' }));
  F.push(polygon(circle(0, 0, PLAZA.radius - 6, 64), { kind: 'plaza', tone: 'stone' }));
  blockers.push(circle(0, -2, 7.2, 32));      // the fountain

  /* avenues from the plaza */
  const paths = [[[...promenade, promenade[0]], 5]];
  const path = (pts, width, tone = 'avenue') => { F.push(line(pts, { kind: 'path', width, tone })); paths.push([pts, width]); };
  const avenues = [
    { key: 'fnb', pts: smoothOpen([[-24, -24], [-31, -46], [-28, FNB_BOULEVARD_Y + 8]], 6) },
    { key: 'popup', pts: smoothOpen([[24, -24], [48, -34], [STREET_X, STREET_ENTRANCE_Y + 3]], 6) },
    { key: 'retail', pts: smoothOpen([[-20, 28], [-38, 60], [-54, 90], [-62, 110]], 6) },
    { key: 'services', pts: smoothOpen([[20, 28], [38, 60], [54, 90], [62, 110]], 6) },
  ];
  for (const a of avenues) path(a.pts, 8);
  path([[0, 34], [0, 50]], 6);
  path([[-57, bridge.y], [57, bridge.y]], 5);
  // round the pond, so the bench path is a loop
  path([...circle(0, 70, 21, 40), [21, 70]], 3.4);

  /* F&B District: a boulevard of storefronts that ends at Makan Square */
  path([[-32, FNB_BOULEVARD_Y], [makan.x, FNB_BOULEVARD_Y]], BOULEVARD_HALF * 2 - 0.4, 'boulevard');
  F.push(polygon(circle(makan.x, makan.y, makan.r, 48), { kind: 'plaza', tone: 'square' }));
  F.push(polygon(circle(-28, FNB_BOULEVARD_Y, 10, 40), { kind: 'plaza', tone: 'square' })); // the entrance forecourt
  for (const s of [-1, 1]) beds.push({ x: -39, y: FNB_BOULEVARD_Y + s * 10.8, w: 6, d: 2.2, rot: 0 });
  F.push(polygon(circle(makan.x, makan.y, 4.5, 24), { kind: 'park' }));
  blockers.push(circle(makan.x, makan.y, 4.2, 16));
  const fnbPlots = [], terraces = [];
  for (let k = 0; k < fnbPerSide; k++) for (const side of [1, -1]) { // nearest the plaza first
    const front = FNB_BOULEVARD_Y + side * BOULEVARD_HALF, depth = 11.5;
    fnbPlots.push({ x: FNB_FIRST - k * UNIT_GAP, y: front + side * depth / 2, w: 12.5, d: depth, side, facing: side > 0 ? 0 : Math.PI, front });
  }
  fnbPlots.forEach((p, i) => {
    p.index = i;
    p.kind = i < fnbCount ? 'shop' : i < fnbCount + OPEN_PLOTS ? 'open' : 'garden';
    p.door = [p.x - 2.9 * (p.side > 0 ? 1 : -1), p.front - p.side * 1.6]; // just outside the door
    if (p.kind === 'garden') {
      F.push(polygon(rect(p.x, p.y, p.w - 0.6, p.d - 0.6), { kind: 'park' }));
      beds.push({ x: p.x, y: p.front + p.side * 1.2, w: p.w - 3, d: 1.2 });
      benches.push({ x: p.x - 2.5, y: p.front + p.side * 2.6, rot: p.facing });
      benches.push({ x: p.x + 2.5, y: p.front + p.side * 2.6, rot: p.facing });
      return;
    }
    F.push(polygon(rect(p.x, p.y, p.w, p.d), { kind: 'lot', taken: p.kind === 'shop' }));
    solid(p.x, p.y, p.w + 0.4, p.d + 0.4, 10.6, 7.2);
    if (p.kind === 'shop') {
      // a café table on the terrace in front of the display window
      const tx = p.x + 2.6 * (p.side > 0 ? 1 : -1), ty = p.front - p.side * 2.1;
      terraces.push({ x: tx, y: ty, i: p.index }); blockers.push(circle(tx, ty, 1.35, 10));
    }
    // a unit's steps, planters and topiaries stand just in front of it
    blockers.push(rect(p.x, p.y - p.side * 0.6, p.w, p.d + 1.2));
  });
  // Café tables round Makan Square
  const umbrellas = [];
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2 + 0.35, r = 13;
    const ux = makan.x + Math.cos(a) * r, uy = makan.y + Math.sin(a) * r;
    if (Math.abs(uy - makan.y) < BOULEVARD_HALF - 1.5 && ux > makan.x) continue; // keep the way in clear
    umbrellas.push([ux, uy]); blockers.push(circle(ux, uy, 1.5, 10));
  }

  /* Pop-up Street: paving, stall pitches and shophouses either side */
  const streetFrom = STREET_ENTRANCE_Y + 2;
  F.push(polygon(rect(STREET_X, STREET_ENTRANCE_Y + 3.6, 27.6, 7.2), { kind: 'plaza', tone: 'square' }));
  F.push(polygon(circle(STREET_X, PLAZA_TO_STREET_PAD, 10, 40), { kind: 'plaza', tone: 'square' }));
  F.push(polygon(rect(STREET_X, (streetFrom + streetTo) / 2, 18, streetFrom - streetTo), { kind: 'plaza', tone: 'street' }));
  for (let row = 0; row < geo.rows; row++) {
    const y = toMapY(geo.rowZ(row));
    for (const s of [-1, 1]) { blockers.push(rect(STREET_X + s * 5.4, y, 3.4, 3.3)); solid(STREET_X + s * 5.4, y, 3.4, 3.6, 3.7, 2.5, row * 2 + (s > 0 ? 1 : 0)); }
  }
  for (const s of [-1, 1]) {
    let first = null, last = null;
    for (let z = 21; z > geo.farZ; z -= 4.2) { const y = toMapY(z); blockers.push(rect(STREET_X + s * 11.6, y, 6.3, 4.2)); if (first === null) first = y; last = y; }
    rows.push(box(STREET_X + s * 11.6, (first + last) / 2, 5, first - last + 4.16, 9));
  }
  blockers.push(rect(STREET_X, toMapY(geo.endZ), 4.2, 1.2)); // the board at the end
  for (const z of geo.gapZs) if (z >= geo.lastRowZ - 4) for (const s of [-1, 1]) blockers.push(circle(STREET_X + s * 4.35, toMapY(z), 0.75, 12)); // the string lights' posts

  /* Retail Avenue and Services Garden: forecourt, gateway, boulevard of units, end square */
  const block = (x, y, w, d, h, color, area) => { blocks.push({ x, y, w, d, h, color, area, box: box(x, y, w + 0.6, d + 0.6, h + 1.8) }); blockers.push(rect(x, y, w + 1.4, d + 1.4)); };
  const leasePlots = [];
  const gateways = [{ key: 'fnb', name: 'F&B District', x: -46, y: FNB_BOULEVARD_Y, face: 1 }];
  const streets = BUSINESS_STREETS.map((st) => {
    const first = st.gate + st.dir * 10, last = first + st.dir * (MIN_PER_SIDE - 1) * UNIT_GAP;
    return { ...st, first, last, end: last + st.dir * (6.25 + SQUARE_RADIUS + 3), radius: SQUARE_RADIUS }; // `end`: the square at the far end
  });
  for (const st of streets) {
    const { dir, y, first, last, end } = st;
    path([[st.pad + dir * 4, y], [end, y]], BOULEVARD_HALF * 2 - 0.4, 'boulevard');
    F.push(polygon(circle(st.pad, y, 10, 40), { kind: 'plaza', tone: 'square' })); // the entrance forecourt
    F.push(polygon(circle(end, y, SQUARE_RADIUS, 48), { kind: 'plaza', tone: 'square' }));
    if (st.key === 'services') { const p = circle(end, y, 4.6, 28); F.push(polygon(p, { kind: 'water' })); blockers.push(circle(end, y, 5, 28)); }
    else { F.push(polygon(circle(end, y, 4.5, 24), { kind: 'park' })); blockers.push(circle(end, y, 4.2, 16)); } // a planted island with a shade tree
    for (const s of [-1, 1]) beds.push({ x: st.pad + dir * 11, y: y + s * 10.8, w: 6, d: 2.2, rot: 0 });
    gateways.push({ key: st.key, name: st.name, x: st.gate, y, face: -dir });
    const plots = [];
    for (let k = 0; k < MIN_PER_SIDE; k++) {
      for (const side of [1, -1]) {
        const front = y + side * BOULEVARD_HALF, depth = 11.5;
        plots.push({ district: st.key, kind: 'open', x: first + dir * k * UNIT_GAP, y: front + side * depth / 2, w: 12.5, d: depth, side, facing: side > 0 ? 0 : Math.PI, front });
      }
    }
    plots.forEach((p, i) => { // nearest the gate first
      p.index = i;
      p.door = [p.x - 2.9 * (p.side > 0 ? 1 : -1), p.front - p.side * 1.6];
      F.push(polygon(rect(p.x, p.y, p.w, p.d), { kind: 'lot', taken: false }));
      blockers.push(rect(p.x, p.y - p.side * 0.6, p.w, p.d + 1.2));
      solid(p.x, p.y, p.w + 0.4, p.d + 0.4, 10.6, 7.2);
      leasePlots.push(p);
    });
    // a quieter back row, to give the street a skyline
    const tones = st.key === 'retail' ? PASTELS : ['#e8f2ea', '#dcebdf', '#eef3e6', '#d9e9e4'];
    for (let k = 0; k < 2; k++) block(first + dir * (5 + k * 20), y + 31, 13 + R() * 3, 9 + R() * 2, 11 + Math.floor(R() * 3) * 3, tones[Math.floor(R() * tones.length)], st.key);
    for (let x = first - dir * 2; dir * (last + dir * 8 - x) > 0; x += dir * 18) { lamps.push([x, y + 5.9]); lamps.push([x + dir * 9, y - 5.9]); }
    for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + Math.PI / 4; lamps.push([end + Math.cos(a) * (SQUARE_RADIUS - 0.6), y + Math.sin(a) * (SQUARE_RADIUS - 0.6)]); }
    benches.push({ x: end + dir * 9.5, y: y + 4.5, rot: dir > 0 ? -Math.PI / 2 : Math.PI / 2 }, { x: end + dir * 9.5, y: y - 4.5, rot: dir > 0 ? -Math.PI / 2 : Math.PI / 2 });
  }

  /* Sellio Hop pads */
  const pads = [{ key: 'plaza', x: PLAZA.pad[0], y: PLAZA.pad[1], live: true }, ...DISTRICTS.map((d) => ({ key: d.key, x: d.pad[0], y: d.pad[1], live: d.status === 'live' }))];
  for (const p of pads) F.push(polygon(circle(p.x, p.y, PAD_RADIUS + 0.8, 40), { kind: 'plaza', tone: 'pad' }));

  /* signposts where each avenue leaves the plaza */
  for (const a of avenues) {
    const [p, q] = [a.pts[0], a.pts[3]], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const ux = (q[0] - p[0]) / l, uy = (q[1] - p[1]) / l;
    const x = p[0] + ux * 1.5 + uy * 5.4, y = p[1] + uy * 1.5 - ux * 5.4; // on the right as you leave
    signs.push({ key: a.key, name: DISTRICTS.find((d) => d.key === a.key).name, x, y, dir: [ux, uy] });
    blockers.push(circle(x, y, 0.45, 8));
  }

  /* lamps along the boulevard, the plaza ring, the squares and the avenues */
  for (let x = -52; x > fnbLast - 8; x -= 18) { lamps.push([x, FNB_BOULEVARD_Y + 5.9]); lamps.push([x - 9, FNB_BOULEVARD_Y - 5.9]); }
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + 0.26; lamps.push([Math.cos(a) * 33.5, Math.sin(a) * 33.5]); }
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + 0.31; lamps.push([makan.x + Math.cos(a) * (makan.r - 0.6), makan.y + Math.sin(a) * (makan.r - 0.6)]); }
  for (const a of avenues) {
    let run = 0, side = 1;
    for (let i = 0; i + 1 < a.pts.length; i++) {
      const [x0, y0] = a.pts[i], [x1, y1] = a.pts[i + 1], l = Math.hypot(x1 - x0, y1 - y0); run += l;
      if (run < 15 || i < 3) continue;
      run = 0; side = -side;
      const nx = -(y1 - y0) / l * side, ny = (x1 - x0) / l * side;
      if (Math.hypot(x1 - pads[0].x, y1 - pads[0].y) > 14) lamps.push([x1 + nx * 5, y1 + ny * 5]);
    }
  }
  for (const l of lamps) blockers.push(circle(l[0], l[1], 0.74, 12));

  /* benches and flower beds round the plaza and the pond */
  // (rotations are three.js y rotations, which turn anticlockwise on the map)
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; benches.push({ x: Math.cos(a) * 23.5, y: Math.sin(a) * 23.5, rot: a - Math.PI / 2 }); }
  for (const a of [0.35, Math.PI - 0.35]) benches.push({ x: Math.cos(a) * 24, y: 70 + Math.sin(a) * 24, rot: a - Math.PI / 2 });
  for (const b of benches) blockers.push(rect(b.x, b.y, 2, 0.8, b.rot));
  for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + Math.PI / 4; beds.push({ x: Math.cos(a) * 15, y: Math.sin(a) * 15, w: 5, d: 2.2, rot: a + Math.PI / 2 }); }
  for (const b of beds) blockers.push(rect(b.x, b.y, b.w, b.d, b.rot || 0));

  /* trees: avenues, parks and round the plaza */
  const clearOf = (x, y, r) => pads.every((p) => Math.hypot(x - p.x, y - p.y) > PAD_RADIUS + 3 + r);
  const onPath = (x, y) => (Math.abs(y - FNB_BOULEVARD_Y) < BOULEVARD_HALF + 1.5 && x < -12 && x > makan.x) || Math.hypot(x - makan.x, y - makan.y) < makan.r + 1.5
    || streets.some((st) => Math.abs(y - st.y) < BOULEVARD_HALF + 4 && st.dir * (x - st.pad) > -26 && st.dir * (x - st.end) < SQUARE_RADIUS + 2)
    // keep the view clear behind the camera's first look at each district
    || (Math.abs(x - STREET_X) < 12 && y > -40 && y < -6) || (x > -30 && x < 0 && y > -90 && y < -70)
    || signs.some((s) => Math.hypot(x - s.x, y - s.y) < 4);
  const nearPath = (x, y, r) => paths.some(([pts, w]) => {
    for (let i = 0; i + 1 < pts.length; i++) if (segDist(x, y, pts[i], pts[i + 1]) < w / 2 + r) return true;
    return false;
  });
  const onStreet = (x, y) => Math.abs(x - STREET_X) < 16 && y < STREET_ENTRANCE_Y + 6 && y > streetTo - 4;
  const tryTree = (x, y, s = 1, v = 0) => {
    if (!pointInPolygon(x, y, treeZone)) return;
    if (blockers.some((b) => pointInPolygon(x, y, b)) || !clearOf(x, y, s) || onPath(x, y) || nearPath(x, y, 0.9 * s + 0.4)) return;
    if (onStreet(x, y) || Math.hypot(x, y) < PLAZA.radius - 1) return;
    trees.push({ x, y, s, v }); blockers.push(circle(x, y, (v === 2 ? 1.6 : 0.7) * s, 8)); // (a fir's branches hang low: nobody walks in under them)
  };
  for (let x = makan.x - 30; x <= -46; x += 15) { tryTree(x, FNB_BOULEVARD_Y + 24.5, 1.1, 1); tryTree(x + 7, FNB_BOULEVARD_Y - 24.5, 1.1, 1); }
  for (let i = 0; i < 9; i++) { const a = Math.PI * (0.56 + i / 8 * 0.88); tryTree(makan.x + Math.cos(a) * (makan.r + 4), makan.y + Math.sin(a) * (makan.r + 4), 1.05, i % 3 === 1 ? 1 : 0); }
  for (const s of [-1, 1]) { tryTree(-33, FNB_BOULEVARD_Y + s * 14.5, 1.15, 1); tryTree(-45, FNB_BOULEVARD_Y + s * 14, 1.05, 1); }
  for (const st of streets) {
    for (const s of [-1, 1]) { tryTree(st.pad + st.dir * 5, st.y + s * 14.5, 1.15, 1); tryTree(st.pad + st.dir * 17, st.y + s * 14, 1.05, 1); }
    for (let k = 0; k < 4; k++) { tryTree(st.first + st.dir * (k * 14 - 4), st.y + 23.8, 1.0, k % 3); tryTree(st.first + st.dir * (k * 14 + 3), st.y - 23.8, 1.0, (k + 1) % 3); }
    for (let i = 0; i < 7; i++) { const a = (st.dir > 0 ? 0 : Math.PI) + (i - 3) * 0.42; tryTree(st.end + Math.cos(a) * (SQUARE_RADIUS + 4), st.y + Math.sin(a) * (SQUARE_RADIUS + 4), 1.05, i % 2); }
  }
  for (const p of fnbPlots) if (p.kind === 'garden') { tryTree(p.x - 3.5, p.y + p.side * 2.5, 1.0, 0); tryTree(p.x + 3.5, p.y + p.side * 2.2, 0.9, 2); }
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2 + 0.1; tryTree(Math.cos(a) * 37, Math.sin(a) * 37, 0.95, 1); }
  for (let y = STREET_ENTRANCE_Y - 2; y > streetTo; y -= 9) { tryTree(STREET_X - 17.5, y, 1, 0); tryTree(STREET_X + 17.5, y - 4, 1, 2); }
  for (let i = 0; i < 9; i++) tryTree(STREET_X - 16 + i * 4, streetTo - 5 - (i % 2) * 3, 1.05, i % 3 === 2 ? 2 : 0);
  // along both sides of the avenues, so a walk between districts has a rhythm
  for (const a of avenues) for (let i = 3; i < a.pts.length - 1; i += 2) {
    const [x0, y0] = a.pts[i], [x1, y1] = a.pts[i + 1], l = Math.hypot(x1 - x0, y1 - y0) || 1;
    for (const s of [-1, 1]) tryTree(x0 - (y1 - y0) / l * s * 7.4, y0 + (x1 - x0) / l * s * 7.4, 0.95, (i + (s > 0 ? 1 : 0)) % 4 === 0 ? 1 : 0);
  }
  const parkSpots = [[-226, -114, -44, -178], [STREET_X + 24, -44, 222, -190 * south], [4, -96, 58, -168]];
  const inPark = (x, y) => parkSpots.some(([x0, y0, x1, y1]) => x > x0 && x < x1 && y < y0 && y > y1);
  const span = { x0: -260 * west, x1: 266, y0: -216 * south, y1: 194 };
  const spot = () => [span.x0 + R() * (span.x1 - span.x0), span.y0 + R() * (span.y1 - span.y0)];
  for (let i = 0; i < 620; i++) {
    const [x, y] = spot();
    if (!inPark(x, y) && R() < 0.55) continue;
    if (Math.abs(x) < 44 && Math.abs(y) < 48) continue;
    tryTree(x, y, 0.8 + R() * 0.7, R() < 0.18 ? 1 : R() < 0.35 ? 2 : 0);
  }
  // low shrubs and flowering bushes between the trees
  const bushes = [];
  for (let i = 0; i < 900; i++) {
    const [x, y] = spot();
    if (!inPark(x, y) && R() < 0.45) continue;
    if (Math.hypot(x, y) < PLAZA.radius + 4 || !pointInPolygon(x, y, treeZone)) continue;
    if (blockers.some((b) => pointInPolygon(x, y, b)) || !clearOf(x, y, 1) || onPath(x, y) || nearPath(x, y, 0.8) || onStreet(x, y)) continue;
    bushes.push({ x, y, s: 0.6 + R() * 0.7, f: R() < 0.35 });
  }

  const xs = island.map((p) => p[0]), ys = island.map((p) => p[1]);
  const bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };

  return {
    island, inner, bounds, shapes: F, solids, rows,
    blockers, walkways, trees, bushes, lamps, terraces, pads, umbrellas, fnbPlots, leasePlots, gateways, streets, benches, beds, signs, blocks, bridge, makan,
    avenues, fountain: { x: 0, y: -2, r: 7.2 },
    street: { x: STREET_X, entranceY: STREET_ENTRANCE_Y, geo, toMapY, fromY: streetFrom, toY: streetTo },
  };
}

// The district a point (metres) is in, or null.
export function districtAt(x, y, layout) {
  if (Math.hypot(x, y) < PLAZA.radius + 4) return 'plaza';
  const s = layout.street;
  if (Math.abs(x - s.x) < 18 && y < s.fromY + 18 && y > s.toY - 2) return 'popup';
  if (y < -50 && y > -112 && x < -14 && x > layout.makan.x - layout.makan.r - 12) return 'fnb';
  if (y > 88 && y < 160 && x < -50 && x > -216) return 'retail';
  if (y > 88 && y < 160 && x > 50 && x < 216) return 'services';
  return null;
}

function segDist(x, y, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}
