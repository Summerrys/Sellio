import * as THREE from 'three';
import { rr, fitFont, rng, matte } from '../engine/kit';
import { FONT_DISPLAY } from '../engine/constants';
import { PAD_RADIUS, FNB_BOULEVARD_Y, BOULEVARD_HALF } from './layout';
import { createGlowPoints } from './glow';

const TAU = Math.PI * 2;
const GRAD = ['#fb923c', '#e0449a', '#8b2fc9'];
const LEAVES = ['#5aa55a', '#4c9a55', '#6cb35b', '#3f8f4f', '#79bd5f'];
const FLOWERS = ['#e0449a', '#ffc23d', '#b77cff', '#fb923c', '#ffffff', '#ff7aa8'];
const UMBRELLAS = ['#e0449a', '#fb923c', '#8b2fc9', '#fff4ea', '#1f9e78'];

// Everything on the island that is not a shop, stall or the hero: the
// floating rock underneath, clouds, trees, lamps, benches, flower beds, café
// tables, signposts, the plaza fountain with its giant Sellio coin, Sellio
// Hop pads, the gateways and the canal bridge. Static pieces are merged into
// one mesh per patch of ground, so only the patches in view are drawn.
const PATCH = 52; // metres

export function buildProps(kit, scene, layout, surfaces, { motion = 1 } = {}) {
  const { G, T, S, RY, RX, RZ, mm, mergeParts, canvasTex, std } = kit;
  const root = new THREE.Group(); root.name = 'props'; scene.add(root);
  const own = [];
  const keep = (o) => { own.push(o); return o; };
  const tex = (...a) => keep(kit.untrack(canvasTex(...a)));
  const R = rng(4242);
  const at = (x, y, alt = 0) => T(x, alt, -y); // map metres -> three
  const flat = [], smooth = [], glowSpots = [], shadows = [], canopies = [];
  // (a part belongs to the patch its middle stands on)
  const patches = [];
  function addPatches(parts, mat, { withUV = false, cast = false, receive = false, order = 0, name = '' } = {}) {
    const cells = new Map();
    for (const p of parts) {
      const e = p[1].elements, k = `${Math.floor(e[12] / PATCH)},${Math.floor(e[14] / PATCH)}`;
      if (!cells.has(k)) cells.set(k, []); cells.get(k).push(p);
    }
    for (const list of cells.values()) {
      const m = new THREE.Mesh(keep(mergeParts(list, withUV)), mat);
      m.castShadow = cast; m.receiveShadow = receive; m.renderOrder = order; m.name = name;
      patches.push(m); root.add(m);
    }
  }
  const trunk = keep(new THREE.CylinderGeometry(1, 1, 1, 7));
  const cone7 = keep(new THREE.ConeGeometry(1, 1, 7));
  const cone10 = keep(new THREE.ConeGeometry(1, 1, 10));
  const ball = keep(new THREE.SphereGeometry(1, 10, 7)); // small round things
  const TREE = 1.45;
  const pick = (list) => list[Math.floor(R() * list.length)];
  const jitter = (hex, k) => { const c = new THREE.Color(hex); const hsl = {}; c.getHSL(hsl); c.setHSL(hsl.h, hsl.s, Math.min(1, hsl.l * k)); return c; };

  /* ---------------------------------------------------------------- rock */
  // The island floats: a rocky underside tapering to a point, with a grassy lip.
  {
    const outline = resample(layout.island, 220);
    let cx = 0, cy = 0; for (const [x, y] of outline) { cx += x; cy += y; } cx /= outline.length; cy /= outline.length;
    const rings = [
      { f: 1.0, d: 0.0, y: 0.0, n: 0 },
      { f: 1.0, d: -0.4, y: -0.9, n: 0.2 },
      { f: 0.998, d: -1.0, y: -2.8, n: 0.5 },
      { f: 0.995, d: -1.5, y: -12, n: 2.8 },
      { f: 0.97, d: -2, y: -24, n: 4.5 },
      { f: 0.9, d: 0, y: -36, n: 6 },
      { f: 0.76, d: 0, y: -48, n: 7 },
      { f: 0.52, d: 0, y: -60, n: 7 },
      { f: 0.24, d: 0, y: -70, n: 5 },
    ];
    const rr2 = rng(77);
    const ringPts = rings.map((ring) => outline.map(([x, y], i) => {
      const nx = x - cx, ny = y - cy, l = Math.hypot(nx, ny) || 1;
      const wob = Math.sin(i * 0.37) * 0.5 + Math.sin(i * 1.13 + ring.y) * 0.35 + (rr2() - 0.5) * 0.6;
      const k = ring.f, push = ring.d + wob * ring.n;
      return [cx + nx * k + nx / l * push, ring.y + (ring.n ? (rr2() - 0.5) * ring.n * 0.6 : 0), cy + ny * k + ny / l * push];
    }));
    const tip = [cx, -80, cy];
    const pos = [], col = [];
    const grass = new THREE.Color('#7cbd57'), grassDark = new THREE.Color('#5d9f45');
    const rockTop = new THREE.Color('#d9c9b5'), rockMid = new THREE.Color('#b7a8a0'), rockLow = new THREE.Color('#8e86a0');
    const colourAt = (y, band) => {
      if (band < 2) return band === 0 ? grass : grassDark;
      const t = Math.min(1, -y / 70);
      const c = t < 0.4 ? rockTop.clone().lerp(rockMid, t / 0.4) : rockMid.clone().lerp(rockLow, (t - 0.4) / 0.6);
      return c.multiplyScalar(0.9 + rr2() * 0.18);
    };
    const tri = (pa, pb, pc, colour) => {
      // points are [map x, altitude, map y]; into three's axes first
      const [a, b, c] = [pa, pb, pc].map((v) => [v[0], v[1], -v[2]]);
      // then keep every face pointing out of the rock
      const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
      const mid = [(a[0] + b[0] + c[0]) / 3 - cx, (a[1] + b[1] + c[1]) / 3 + 36, (a[2] + b[2] + c[2]) / 3 + cy];
      const out = n[0] * mid[0] + n[1] * mid[1] * 0.2 + n[2] * mid[2] > 0;
      for (const v of (out ? [a, b, c] : [a, c, b])) { pos.push(v[0], v[1], v[2]); col.push(colour.r, colour.g, colour.b); }
    };
    for (let r = 0; r + 1 < ringPts.length; r++) {
      const A = ringPts[r], B = ringPts[r + 1];
      for (let i = 0; i < A.length; i++) {
        const j = (i + 1) % A.length;
        const c = colourAt((A[i][1] + B[i][1]) / 2, r);
        tri(A[i], A[j], B[i], c); tri(A[j], B[j], B[i], c.clone().multiplyScalar(0.97));
      }
    }
    const last = ringPts[ringPts.length - 1];
    for (let i = 0; i < last.length; i++) tri(last[i], last[(i + 1) % last.length], tip, colourAt(-60, 9));
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const rock = new THREE.Mesh(g, kit.vcFlatMat); rock.name = 'rock'; root.add(rock);

  }

  /* -------------------------------------------------------------- clouds */
  const cloudTex = tex(256, 128, (c) => {
    const blob = (x, y, r, a = 0.95) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(0.6, `rgba(255,255,255,${a * 0.55})`); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 256, 128); };
    blob(66, 78, 44); blob(122, 58, 56); blob(186, 78, 44); blob(100, 82, 44); blob(150, 82, 44, 0.8);
  });
  const cloudMats = [];
  const clouds = new THREE.Group(); root.add(clouds);
  {
    const b = layout.bounds, cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2, rx = (b.maxX - b.minX) / 2, ry = (b.maxY - b.minY) / 2;
    for (let i = 0; i < 26; i++) {
      const a = i / 26 * TAU + R() * 0.2, k = 1.05 + R() * 0.55;
      const m = keep(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, opacity: 0.75 + R() * 0.2 }));
      cloudMats.push(m);
      const s = new THREE.Sprite(m);
      const w = 80 + R() * 95;
      s.scale.set(w, w * 0.45, 1);
      s.position.set(cx + Math.cos(a) * rx * k, -18 - R() * 40, -(cy + Math.sin(a) * ry * k));
      s.userData.drift = (R() - 0.5) * 0.6;
      clouds.add(s);
    }
  }

  /* -------------------------------------------------------------- paving */
  // Real paving where people walk most, in metres, so it holds up close.
  const pavingMats = [];
  const planarUV = (g, metresPerRepeat) => {
    const p = g.attributes.position, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / metresPerRepeat; uv[i * 2 + 1] = p.getY(i) / metresPerRepeat; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return g;
  };
  const paverTex = (base, tiles, w = 64, h = 32) => {
    const t = tex(256, 256, (c) => {
      const r = rng(9);
      c.fillStyle = base; c.fillRect(0, 0, 256, 256);
      for (let row = 0; row < 256 / h; row++) for (let col = -1; col <= 256 / w; col++) {
        c.fillStyle = tiles[Math.floor(r() * tiles.length)];
        rr(c, col * w + (row % 2) * w / 2 + 2, row * h + 2, w - 4, h - 4, 3); c.fill();
      }
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  const paveMat = new Map();
  const pave = (geo, map, y = 0.012) => {
    if (!paveMat.has(map)) { const m = keep(surfaces.material({ map })); paveMat.set(map, m); pavingMats.push(m); }
    const mesh = new THREE.Mesh(geo, paveMat.get(map)); mesh.position.y = y; mesh.receiveShadow = true; mesh.renderOrder = 40; root.add(mesh);
    return mesh;
  };
  const stoneTex = paverTex('#e3d3c4', ['#f6eee5', '#f2e7dc', '#efe2d5', '#f8f2ea']);
  const warmTex = paverTex('#dcc3b0', ['#f3e3d4', '#efdac8', '#f6e8dc', '#ead3c0']);
  const terracotta = paverTex('#d9b39c', ['#f0cfba', '#ebc4ad', '#f3d8c6', '#e7bea5'], 48, 48);
  {
    // Sellio Plaza: a mosaic in the middle, pavers round the edge
    const R0 = 27.5, R1 = 33.6;
    const mosaic = tex(1024, 1024, (c, w) => {
      const cx = w / 2, k = w / 2 / R0;
      c.fillStyle = '#f6efe7'; c.fillRect(0, 0, w, w);
      for (let i = 0; i < 24; i++) {
        const a0 = i / 24 * TAU, a1 = (i + 1) / 24 * TAU;
        c.fillStyle = i % 2 ? '#f9e4ea' : '#fdf1e4';
        c.beginPath(); c.arc(cx, cx, 25.5 * k, a0, a1); c.arc(cx, cx, 9.5 * k, a1, a0, true); c.closePath(); c.fill();
      }
      c.strokeStyle = '#e9c9b5'; c.lineWidth = 0.35 * k;
      for (const r of [9.5, 14, 19.5, 25.5]) { c.beginPath(); c.arc(cx, cx, r * k, 0, TAU); c.stroke(); }
      c.strokeStyle = 'rgba(224,68,154,.35)'; c.lineWidth = 0.5 * k;
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; c.beginPath(); c.moveTo(cx + Math.cos(a) * 14 * k, cx + Math.sin(a) * 14 * k); c.lineTo(cx + Math.cos(a) * 25.5 * k, cx + Math.sin(a) * 25.5 * k); c.stroke(); }
      const g = c.createLinearGradient(0, 0, w, w); g.addColorStop(0, GRAD[0]); g.addColorStop(0.55, GRAD[1]); g.addColorStop(1, GRAD[2]);
      c.strokeStyle = g; c.lineWidth = 0.9 * k; c.beginPath(); c.arc(cx, cx, 26.6 * k, 0, TAU); c.stroke();
    });
    const inner = keep(new THREE.CircleGeometry(R0, 96)); inner.rotateX(-Math.PI / 2);
    pave(inner, mosaic).position.set(0, 0.012, 0);
    const ring = keep(planarUV(new THREE.RingGeometry(R0 - 0.02, R1, 96, 1), 2.3)); ring.rotateX(-Math.PI / 2);
    pave(ring, stoneTex);
    // the F&B boulevard and Makan Square
    const mk = layout.makan, blv = keep(planarUV(new THREE.PlaneGeometry(Math.abs(mk.x) - 32, BOULEVARD_HALF * 2 - 0.2), 2.3)); blv.rotateX(-Math.PI / 2);
    pave(blv, warmTex).position.set((mk.x - 32) / 2, 0.012, -FNB_BOULEVARD_Y);
    const sq = keep(planarUV(new THREE.RingGeometry(4.4, mk.r - 0.2, 72, 1), 2.4)); sq.rotateX(-Math.PI / 2);
    pave(sq, terracotta, 0.016).position.set(mk.x, 0.016, -mk.y);
    const fore = keep(planarUV(new THREE.CircleGeometry(9.9, 48), 2.4)); fore.rotateX(-Math.PI / 2);
    pave(fore, terracotta, 0.016).position.set(-28, 0.016, -FNB_BOULEVARD_Y);
    // Retail Avenue and Services Garden: the same paving, forecourt to end square
    for (const st of layout.streets) {
      const from = st.pad + st.dir * 4, len = Math.abs(st.end - from);
      const road = keep(planarUV(new THREE.PlaneGeometry(len, BOULEVARD_HALF * 2 - 0.2), 2.3)); road.rotateX(-Math.PI / 2);
      pave(road, st.key === 'services' ? stoneTex : warmTex).position.set((from + st.end) / 2, 0.012, -st.y);
      const round = keep(planarUV(new THREE.RingGeometry(st.key === 'services' ? 4.7 : 4.4, st.radius - 0.2, 64, 1), 2.4)); round.rotateX(-Math.PI / 2);
      pave(round, terracotta, 0.016).position.set(st.end, 0.016, -st.y);
      pave(fore, terracotta, 0.016).position.set(st.pad, 0.016, -st.y);
    }
  }

  /* --------------------------------------------------------------- trees */
  const shadowTex = tex(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 8, 64, 64, 64); g.addColorStop(0, 'rgba(30,40,30,.34)'); g.addColorStop(1, 'rgba(30,40,30,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); });
  for (const t of layout.trees) {
    const s = t.s * TREE * (0.9 + R() * 0.25), base = mm(at(t.x, t.y), RY(R() * TAU), S(s));
    const l1 = jitter(pick(LEAVES), 0.92 + R() * 0.16), l2 = jitter(pick(LEAVES), 0.9 + R() * 0.2);
    if (t.v === 1) {
      // palm: a leaning trunk and drooping fronds
      const lean = 0.12 + R() * 0.1;
      for (let k = 0; k < 5; k++) flat.push([trunk, mm(base.clone(), RZ(lean * k * 0.2), T(lean * k * 0.9, 0.55 + k * 1.02, 0), S(0.17 - k * 0.012, 1.06, 0.17 - k * 0.012)), k % 2 ? '#8a6446' : '#9c7352']);
      const top = mm(base.clone(), T(lean * 4.6, 5.2, 0));
      for (let k = 0; k < 7; k++) flat.push([G.box, mm(top.clone(), RY(k / 7 * TAU), RX(0.42), T(0, 0, 1.25), S(0.62, 0.07, 2.6)), k % 2 ? l1 : l2]);
      for (let k = 0; k < 3; k++) flat.push([G.ico, mm(top.clone(), RY(k * 2.1), T(0.28, -0.25, 0), S(0.17)), '#6b4a2a']);
      shadows.push([t.x, t.y, 4.2 * s]);
    } else if (t.v === 2) {
      // cypress
      flat.push([trunk, mm(base.clone(), T(0, 0.6, 0), S(0.16, 1.2, 0.16)), '#6e4a33']);
      flat.push([cone7, mm(base.clone(), T(0, 2.3, 0), S(1.25, 3.0, 1.25)), jitter('#2f7d4f', 0.9 + R() * 0.2)]);
      flat.push([cone7, mm(base.clone(), T(0, 3.9, 0), S(0.9, 2.2, 0.9)), jitter('#3a8b57', 0.9 + R() * 0.2)]);
      shadows.push([t.x, t.y, 3.0 * s]);
    } else {
      // round leafy tree
      flat.push([trunk, mm(base.clone(), T(0, 0.95, 0), S(0.17, 1.9, 0.17)), '#7a5238']);
      flat.push([G.ico, mm(base.clone(), T(0, 2.75, 0), S(1.45)), l1]);
      flat.push([G.ico, mm(base.clone(), T(0.62, 3.25, 0.3), S(1.05)), l2]);
      flat.push([G.ico, mm(base.clone(), T(-0.55, 3.05, -0.35), S(1.0)), jitter(l1, 1.08)]);
      shadows.push([t.x, t.y, 4.6 * s]);
    }
  }

  for (const b of layout.bushes) {
    const o = mm(at(b.x, b.y), RY(R() * TAU), S(b.s * 1.2));
    const leaf = jitter(pick(LEAVES), 0.85 + R() * 0.2);
    flat.push([G.ico, mm(o.clone(), T(0, 0.45, 0), S(0.75, 0.6, 0.75)), leaf]);
    flat.push([G.ico, mm(o.clone(), T(0.5, 0.35, 0.2), S(0.5, 0.42, 0.5)), jitter(leaf, 1.08)]);
    if (b.f) for (let k = 0; k < 4; k++) flat.push([G.ico, mm(o.clone(), T(Math.cos(k * 1.7) * 0.45, 0.8 + (k % 2) * 0.12, Math.sin(k * 1.7) * 0.45), S(0.13)), pick(FLOWERS)]);
  }

  /* --------------------------------------------- lamps, benches and beds */
  const lampHeads = [];
  for (const [x, y] of layout.lamps) {
    smooth.push([trunk, mm(at(x, y), T(0, 0.15, 0), S(0.16, 0.3, 0.16)), '#3b2a45']);
    smooth.push([trunk, mm(at(x, y), T(0, 1.9, 0), S(0.065, 3.6, 0.065)), '#3b2a45']);
    smooth.push([trunk, mm(at(x, y), T(0, 3.72, 0), S(0.2, 0.08, 0.2)), '#3b2a45']);
    lampHeads.push([ball, mm(at(x, y), T(0, 3.95, 0), S(0.2, 0.24, 0.2))]);
    smooth.push([cone10, mm(at(x, y), T(0, 4.26, 0), S(0.26, 0.2, 0.26)), '#3b2a45']);
    glowSpots.push(new THREE.Vector3(x, 3.95, -y));
  }
  for (const b of layout.benches) {
    const o = mm(at(b.x, b.y), RY(b.rot));
    smooth.push([G.box, mm(o.clone(), T(0, 0.46, 0), S(1.8, 0.08, 0.48)), '#b07a52']);
    smooth.push([G.box, mm(o.clone(), T(0, 0.78, -0.22), RX(-0.12), S(1.8, 0.42, 0.06)), '#b07a52']);
    for (const s of [-1, 1]) smooth.push([G.box, mm(o.clone(), T(s * 0.75, 0.23, -0.02), S(0.08, 0.46, 0.44)), '#3b2a45']);
  }
  for (const b of layout.beds) {
    const o = mm(at(b.x, b.y), RY(b.rot || 0));
    smooth.push([G.box, mm(o.clone(), T(0, 0.22, 0), S(b.w, 0.44, b.d)), '#eadfd1']);
    smooth.push([G.box, mm(o.clone(), T(0, 0.45, 0), S(b.w - 0.24, 0.04, b.d - 0.24)), '#6b4a3a']);
    const n = Math.max(6, Math.round(b.w * b.d * 2.2));
    for (let k = 0; k < n; k++) {
      const px = (R() - 0.5) * (b.w - 0.5), pz = (R() - 0.5) * (b.d - 0.5);
      if (R() < 0.3) flat.push([G.ico, mm(o.clone(), T(px, 0.62, pz), S(0.32)), jitter('#4f9e5a', 0.9 + R() * 0.25)]);
      else flat.push([G.ico, mm(o.clone(), T(px, 0.6 + R() * 0.12, pz), S(0.15 + R() * 0.08)), pick(FLOWERS)]);
    }
  }

  /* --------------------------------------------- café tables, Makan Square */
  layout.umbrellas.forEach(([x, y], i) => {
    smooth.push([G.cyl, mm(at(x, y), T(0, 1.25, 0), S(0.05, 2.5, 0.05)), '#efe6dc']);
    smooth.push([G.cyl, mm(at(x, y), T(0, 0.74, 0), S(0.62, 0.06, 0.62)), '#f8f1e8']);
    smooth.push([G.cyl, mm(at(x, y), T(0, 0.37, 0), S(0.06, 0.74, 0.06)), '#3b2a45']);
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * TAU + i;
      smooth.push([G.box, mm(at(x, y), RY(a), T(0, 0.42, 0.95), S(0.42, 0.06, 0.42)), '#c98a5c']);
      smooth.push([G.box, mm(at(x, y), RY(a), T(0, 0.66, 1.14), S(0.42, 0.44, 0.05)), '#c98a5c']);
    }
    canopies.push([cone10, mm(at(x, y), T(0, 2.62, 0), S(1.75, 0.6, 1.75)), UMBRELLAS[i % UMBRELLAS.length]]);
    shadows.push([x, y, 4.4]);
  });
  // café terraces in front of the storefronts
  for (const c of layout.terraces) {
    smooth.push([G.cyl, mm(at(c.x, c.y), T(0, 0.74, 0), S(0.5, 0.05, 0.5)), '#fbf6ef']);
    smooth.push([G.cyl, mm(at(c.x, c.y), T(0, 0.37, 0), S(0.05, 0.74, 0.05)), '#3b2a45']);
    smooth.push([G.cyl, mm(at(c.x, c.y), T(0, 1.15, 0), S(0.035, 2.3, 0.035)), '#efe6dc']);
    canopies.push([cone10, mm(at(c.x, c.y), T(0, 2.35, 0), S(1.3, 0.42, 1.3)), UMBRELLAS[(c.i + 1) % UMBRELLAS.length]]);
    for (const a of [0.6, 2.6, 4.6]) {
      smooth.push([G.box, mm(at(c.x, c.y), RY(a), T(0, 0.42, 0.78), S(0.38, 0.05, 0.38)), '#2f2a3d']);
      smooth.push([G.box, mm(at(c.x, c.y), RY(a), T(0, 0.65, 0.96), S(0.38, 0.42, 0.04)), '#2f2a3d']);
    }
    shadows.push([c.x, c.y, 3.2]);
  }

  // a planted island in the middle of the square, with a big shade tree
  flat.push([G.cyl, mm(at(layout.makan.x, layout.makan.y), T(0, 0.25, 0), S(4.4, 0.5, 4.4)), '#e9dccd']);
  flat.push([G.cyl, mm(at(layout.makan.x, layout.makan.y), T(0, 1.6, 0), S(0.3, 2.6, 0.3)), '#7a5238']);
  for (const [dx, dy, dz, s] of [[0, 4.2, 0, 2.6], [1.6, 4.9, 0.6, 1.8], [-1.5, 4.6, -0.8, 1.9], [0.3, 5.6, -0.4, 1.6]]) flat.push([G.ico, mm(at(layout.makan.x, layout.makan.y), T(dx, dy, dz), S(s)), jitter(pick(LEAVES), 0.95 + R() * 0.15)]);
  for (let k = 0; k < 26; k++) { const a = k / 26 * TAU; flat.push([G.ico, mm(at(layout.makan.x + Math.cos(a) * 3.9, layout.makan.y + Math.sin(a) * 3.9), T(0, 0.62, 0), S(0.22)), FLOWERS[k % FLOWERS.length]]); }
  shadows.push([layout.makan.x, layout.makan.y, 9]);
  for (const st of layout.streets) {
    if (st.key === 'services') {
      // a stone rim round the garden pond
      for (let k = 0; k < 28; k++) { const a = k / 28 * TAU; flat.push([G.box, mm(at(st.end + Math.cos(a) * 4.75, st.y + Math.sin(a) * 4.75), RY(a), T(0, 0.16, 0), S(0.5, 0.32, 1.12)), k % 2 ? '#efe6dc' : '#e6dacd']); }
      for (let k = 0; k < 5; k++) { const a = k * 1.3 + 0.4, r = 1.2 + (k % 3) * 0.9; flat.push([G.cyl, mm(at(st.end + Math.cos(a) * r, st.y + Math.sin(a) * r), T(0, 0.05, 0), S(0.5, 0.03, 0.5)), k % 2 ? '#57b77f' : '#3f9d6b']); }
      continue;
    }
    flat.push([G.cyl, mm(at(st.end, st.y), T(0, 0.25, 0), S(4.4, 0.5, 4.4)), '#e9dccd']);
    flat.push([G.cyl, mm(at(st.end, st.y), T(0, 1.6, 0), S(0.3, 2.6, 0.3)), '#7a5238']);
    for (const [dx, dy, dz, s] of [[0, 4.2, 0, 2.6], [1.6, 4.9, 0.6, 1.8], [-1.5, 4.6, -0.8, 1.9], [0.3, 5.6, -0.4, 1.6]]) flat.push([G.ico, mm(at(st.end, st.y), T(dx, dy, dz), S(s)), jitter(pick(LEAVES), 0.95 + R() * 0.15)]);
    for (let k = 0; k < 26; k++) { const a = k / 26 * TAU; flat.push([G.ico, mm(at(st.end + Math.cos(a) * 3.9, st.y + Math.sin(a) * 3.9), T(0, 0.62, 0), S(0.22)), FLOWERS[k % FLOWERS.length]]); }
    shadows.push([st.end, st.y, 9]);
  }

  /* --------------------------------------------------- the canal bridge */
  {
    const { x, y, length, width } = layout.bridge;
    const segs = 14;
    for (let k = 0; k < segs; k++) {
      const u0 = k / segs - 0.5, u1 = (k + 1) / segs - 0.5;
      const h0 = Math.cos(u0 * Math.PI) * 1.4, h1 = Math.cos(u1 * Math.PI) * 1.4;
      const xm = x + (u0 + u1) / 2 * length, hm = (h0 + h1) / 2, ang = Math.atan2(h1 - h0, length / segs);
      smooth.push([G.box, mm(at(xm, y), T(0, hm, 0), RZ(ang), S(length / segs + 0.05, 0.3, width)), '#f2e6d8']);
      for (const s of [-1, 1]) smooth.push([G.box, mm(at(xm, y), T(0, hm + 0.55, s * (width / 2 - 0.1)), RZ(ang), S(length / segs + 0.05, 0.08, 0.12)), '#8b2fc9']);
      if (k % 2 === 0) for (const s of [-1, 1]) smooth.push([G.box, mm(at(xm, y), T(0, hm + 0.3, s * (width / 2 - 0.1)), S(0.1, 0.55, 0.1)), '#efe2d0']);
    }
    for (const s of [-1, 1]) smooth.push([G.box, mm(at(x + s * (length / 2 + 0.6), y), T(0, 0.1, 0), S(1.6, 0.2, width + 0.6)), '#e2d4c3']);
  }

  /* ------------------------ signposts where the avenues leave the plaza */
  const signBoard = (text) => {
    const t = tex(512, 128, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, GRAD[0]); g.addColorStop(0.55, GRAD[1]); g.addColorStop(1, GRAD[2]);
      c.fillStyle = g; rr(c, 4, 4, w - 8, h - 8, 30); c.fill();
      c.strokeStyle = 'rgba(255,255,255,.65)'; c.lineWidth = 5; rr(c, 12, 12, w - 24, h - 24, 23); c.stroke();
      c.strokeStyle = c.fillStyle = '#fff'; c.lineWidth = 11; c.lineCap = c.lineJoin = 'round';
      c.beginPath(); c.moveTo(62, 92); c.lineTo(62, 38); c.moveTo(40, 58); c.lineTo(62, 36); c.lineTo(84, 58); c.stroke();
      c.textAlign = 'center'; c.textBaseline = 'middle'; fitFont(c, text, 700, FONT_DISPLAY, 56, w - 150); c.fillText(text, w / 2 + 40, h / 2 + 3);
    });
    return keep(matte({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.22, transparent: true, alphaTest: 0.5 }));
  };
  const homeBoard = signBoard('Sellio Plaza'), boards = layout.signs.map((sg) => signBoard(sg.name));
  for (const [si, sg] of layout.signs.entries()) {
    // facing the plaza: straight on for the district; the back says the way home
    const [ux, uy] = sg.dir, facing = Math.atan2(-ux, uy);
    smooth.push([trunk, mm(at(sg.x, sg.y), T(0, 1.45, 0), S(0.07, 2.9, 0.07)), '#3b2a45']);
    smooth.push([trunk, mm(at(sg.x, sg.y), T(0, 0.12, 0), S(0.22, 0.24, 0.22)), '#f3c14b']);
    for (const [mat, turn] of [[boards[si], 0], [homeBoard, Math.PI]]) {
      const m = new THREE.Mesh(G.plane, mat); m.scale.set(3.1, 0.78, 1); m.position.set(sg.x, 2.6, -sg.y); m.rotation.y = facing + turn; m.translateZ(0.085); m.castShadow = true; root.add(m);
    }
  }

  /* ------------------------------ the quieter buildings behind the shops */
  const litWindows = [];
  for (const b of layout.blocks) {
    const o = at(b.x, b.y), wall = new THREE.Color(b.color), trim = wall.clone().lerp(new THREE.Color('#ffffff'), 0.55);
    smooth.push([G.box, mm(o.clone(), T(0, b.h / 2, 0), S(b.w, b.h, b.d)), wall]);
    smooth.push([G.box, mm(o.clone(), T(0, b.h + 0.25, 0), S(b.w + 0.6, 0.5, b.d + 0.6)), trim]);
    smooth.push([G.box, mm(o.clone(), T(0, 0.35, 0), S(b.w + 0.3, 0.7, b.d + 0.3)), trim]);
    smooth.push([G.box, mm(o.clone(), T(b.w * 0.22, b.h + 1.1, 0), S(2.6, 1.4, 2.4)), wall.clone().multiplyScalar(0.9)]);
    for (let y = 2.1; y < b.h - 1; y += 3) {
      for (const [side, len] of [[0, b.w], [1, b.d], [2, b.w], [3, b.d]]) {
        const n = Math.floor((len - 1.2) / 2.2);
        for (let k = 0; k < n; k++) {
          const u = (k - (n - 1) / 2) * 2.2, off = (side % 2 ? b.w : b.d) / 2;
          const w = mm(o.clone(), RY(side * Math.PI / 2), T(u, y, off + 0.03), S(1.15, 1.5, 0.08));
          smooth.push([G.box, mm(o.clone(), RY(side * Math.PI / 2), T(u, y, off), S(1.45, 1.8, 0.08)), trim]);
          if (R() < 0.4) litWindows.push([G.box, w]); else smooth.push([G.box, w, '#8db4c8']);
        }
      }
    }
  }
  const windowMat = keep(new THREE.MeshStandardMaterial({ color: '#a9cbdc', emissive: '#ffcf86', emissiveIntensity: 0, roughness: 0.35 }));

  /* --------------------------- the gateway arch at each business street */
  const gates = [];
  for (const gw of layout.gateways) {
    const archTex = tex(1024, 160, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, GRAD[0]); g.addColorStop(0.55, GRAD[1]); g.addColorStop(1, GRAD[2]);
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 4; rr(c, 10, 10, w - 20, h - 20, 16); c.stroke();
      c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = `600 24px ${FONT_DISPLAY}`; try { c.letterSpacing = '8px'; } catch { /* older browsers */ }
      c.fillText('SELLIO WORLD', w / 2, 40);
      try { c.letterSpacing = '0px'; } catch { /* older browsers */ }
      c.font = `700 70px ${FONT_DISPLAY}`; c.fillText(gw.name, w / 2, 104);
    });
    const ax = gw.x, ay = gw.y, span = BOULEVARD_HALF * 2 - 0.6, parts = [];
    for (const s of [-1, 1]) {
      parts.push([G.box, mm(at(ax, ay + s * span / 2), T(0, 2.8, 0), S(0.9, 5.6, 0.9)), '#5b2a86']);
      parts.push([G.box, mm(at(ax, ay + s * span / 2), T(0, 0.2, 0), S(1.2, 0.4, 1.2)), '#f3c14b']);
      parts.push([G.box, mm(at(ax, ay + s * span / 2), T(0, 5.7, 0), S(1.15, 0.28, 1.15)), '#f3c14b']);
    }
    parts.push([G.box, mm(at(ax, ay), T(0, 6.4, 0), S(0.5, 1.6, span + 1)), '#5b2a86']);
    const frameMat = keep(matte({ vertexColors: true, transparent: true }));
    const faceMat = keep(matte({ map: archTex, emissive: 0xffffff, emissiveMap: archTex, emissiveIntensity: 0.22, transparent: true }));
    const frame = new THREE.Mesh(keep(mergeParts(parts)), frameMat); frame.castShadow = true;
    const f1 = new THREE.Mesh(G.plane, faceMat); f1.scale.set(span + 1, 1.6, 1); f1.position.set(ax + 0.26, 6.4, -ay); f1.rotation.y = Math.PI / 2;
    const f2 = f1.clone(); f2.position.x = ax - 0.26; f2.rotation.y = -Math.PI / 2;
    root.add(frame, f1, f2);
    gates.push({ x: ax, y: ay, mats: [frameMat, faceMat], meshes: [frame, f1, f2], a: 1 });
    // bulbs under the beam, on the side people walk in from
    for (let k = 0; k <= 16; k += 2) glowSpots.push(new THREE.Vector3(ax + gw.face * 0.3, 5.45, -(ay - span / 2 + k * span / 16)));
  }

  /* ------------------------------------------------------- merged meshes */
  addPatches(flat, kit.vcFlatMat, { cast: true, receive: true, name: 'plants' });
  addPatches(smooth, kit.vcMat, { cast: true, receive: true, name: 'furniture' });
  const canopyMat = keep(matte({ vertexColors: true, flatShading: true }));
  addPatches(canopies, canopyMat, { cast: true, name: 'umbrellas' });
  if (litWindows.length) { const g = keep(mergeParts(litWindows)); g.deleteAttribute('color'); root.add(new THREE.Mesh(g, windowMat)); }
  const lampMat = keep(new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#ffcf86', emissiveIntensity: 0.1, roughness: 0.45 }));
  { const g = keep(mergeParts(lampHeads)); g.deleteAttribute('color'); root.add(new THREE.Mesh(g, lampMat)); }
  // soft patches of shade under trees and tables (real shadows fall on top of them near the hero)
  const shadowMat = keep(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  addPatches(shadows.map(([x, y, s]) => [G.plane, mm(at(x, y, 0.03), RX(-Math.PI / 2), S(s, s, 1))]), shadowMat, { withUV: true, order: 1, name: 'shade' });
  // a hint of light round each lamp in the evening, none by day
  const lampGlow = createGlowPoints(kit, glowSpots, { size: 0.95, opacity: 0, color: '#ffcf86' });
  root.add(lampGlow.object);

  /* --------------------------------------------------------- Sellio Hop pads */
  const padTex = tex(256, 256, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, GRAD[0]); g.addColorStop(0.55, GRAD[1]); g.addColorStop(1, GRAD[2]);
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 6;
    for (let k = 0; k < 6; k++) { c.beginPath(); c.arc(w / 2, h / 2, 34 + k * 14, k * 0.9, k * 0.9 + 2.2); c.stroke(); }
    c.fillStyle = '#fff'; c.font = `700 96px ${FONT_DISPLAY}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('S', w / 2, h / 2 + 6);
  });
  const padSoonTex = tex(256, 256, (c, w, h) => {
    c.fillStyle = '#cfc6da'; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 6; c.setLineDash([14, 12]); c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 20, 0, TAU); c.stroke();
    c.fillStyle = '#fff'; c.font = `700 96px ${FONT_DISPLAY}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('S', w / 2, h / 2 + 6);
  });
  const beamTex = tex(32, 128, (c, w, h) => { const g = c.createLinearGradient(0, h, 0, 0); g.addColorStop(0, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); });
  const ringGeo = keep(new THREE.TorusGeometry(PAD_RADIUS, 0.16, 8, 64)); ringGeo.rotateX(Math.PI / 2);
  const discGeo = keep(new THREE.CircleGeometry(PAD_RADIUS - 0.2, 48)); discGeo.rotateX(-Math.PI / 2);
  const beamGeo = keep(new THREE.CylinderGeometry(PAD_RADIUS - 0.4, PAD_RADIUS - 0.2, 14, 32, 1, true)); beamGeo.translate(0, 7, 0);
  const padBaseGeo = keep(new THREE.CylinderGeometry(PAD_RADIUS + 0.5, PAD_RADIUS + 0.7, 0.24, 48)); padBaseGeo.translate(0, 0.12, 0);
  const padLiveMat = keep(matte({ map: padTex, emissive: 0xffffff, emissiveMap: padTex, emissiveIntensity: 0.35 }));
  const padSoonMat = keep(matte({ map: padSoonTex }));
  const ringLiveMat = keep(new THREE.MeshStandardMaterial({ color: '#ff9ad5', emissive: '#e0449a', emissiveIntensity: 1.1, roughness: 0.4 }));
  const ringSoonMat = keep(matte({ color: '#d8cfe3' }));
  const baseMat = std('#f6efe8');
  const pads = layout.pads.map((p) => {
    const g = new THREE.Group(); g.position.set(p.x, 0, -p.y); root.add(g);
    g.add(new THREE.Mesh(padBaseGeo, baseMat));
    const disc = new THREE.Mesh(discGeo, p.live ? padLiveMat : padSoonMat); disc.position.y = 0.25; g.add(disc);
    const ring = new THREE.Mesh(ringGeo, p.live ? ringLiveMat : ringSoonMat); ring.position.y = 0.3; g.add(ring);
    let beam = null;
    if (p.live) {
      beam = new THREE.Mesh(beamGeo, keep(new THREE.MeshBasicMaterial({ map: beamTex, color: '#e0449a', transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })));
      beam.renderOrder = 5; beam.position.y = 0.3; g.add(beam);
    }
    const hit = new THREE.Mesh(G.cyl, kit.hitMat); hit.scale.set(PAD_RADIUS + 0.6, 1.2, PAD_RADIUS + 0.6); hit.position.y = 0.6; g.add(hit);
    hit.userData.pad = p;
    return { ...p, group: g, disc, ring, beam, hit };
  });

  /* ------------------------------- Sellio Plaza: fountain and the giant coin */
  const plaza = new THREE.Group(); plaza.position.set(layout.fountain.x, 0, -layout.fountain.y); root.add(plaza);
  const coinFace = tex(256, 256, (c, w, h) => {
    const g = c.createRadialGradient(96, 88, 10, w / 2, h / 2, w / 2); g.addColorStop(0, '#fff1a8'); g.addColorStop(0.45, '#ffc23d'); g.addColorStop(1, '#e09a12');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(120,70,0,.45)'; c.lineWidth = 10; c.beginPath(); c.arc(w / 2, h / 2, 104, 0, TAU); c.stroke();
    c.fillStyle = '#8a5200'; c.font = `700 150px ${FONT_DISPLAY}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('S', w / 2, h / 2 + 10);
  });
  {
    const r = layout.fountain.r;
    const rim = keep(new THREE.TorusGeometry(1, 0.06, 8, 64)); rim.rotateX(Math.PI / 2);
    const basin = keep(mergeParts([
      [G.cyl, mm(T(0, 0.25, 0), S(r, 0.5, r)), '#efe4d8'],
      [rim, mm(T(0, 0.62, 0), S(r, 2.2, r)), '#f8f1e9'],
      [G.cyl, mm(T(0, 1.6, 0), S(1.3, 3.2, 1.3)), '#efe4d8'],
      [G.cyl, mm(T(0, 3.25, 0), S(2.4, 0.3, 2.4)), '#f8f1e9'],
      [G.cyl, mm(T(0, 3.6, 0), S(0.6, 0.6, 0.6)), '#f3c14b'],
    ]));
    plaza.add(new THREE.Mesh(basin, kit.vcMat));
    const water = new THREE.Mesh(G.cyl, keep(new THREE.MeshStandardMaterial({ color: '#86d3ec', emissive: '#3aa6cc', emissiveIntensity: 0.25, roughness: 0.15, metalness: 0.1 })));
    water.scale.set(r - 0.1, 0.12, r - 0.1); water.position.y = 0.52; plaza.add(water);
  }
  const jetMat = keep(new THREE.MeshBasicMaterial({ color: '#e9fbff', transparent: true, opacity: 0.55, depthWrite: false }));
  const jets = [];
  for (let k = 0; k < 8; k++) {
    const a = k / 8 * TAU, j = new THREE.Mesh(cone7, jetMat);
    j.position.set(Math.cos(a) * 4.4, 1.6, Math.sin(a) * 4.4); j.rotation.z = Math.cos(a) * 0.35; j.rotation.x = -Math.sin(a) * 0.35; j.scale.set(0.18, 1.8, 0.18);
    plaza.add(j); jets.push(j);
  }
  const coin = new THREE.Group(); coin.position.y = 8.2; plaza.add(coin);
  let coinGlow = null;
  {
    const coinSide = keep(new THREE.MeshStandardMaterial({ color: '#f5b91f', metalness: 0.55, roughness: 0.3, emissive: '#5a3500', emissiveIntensity: 0.35 }));
    const coinFaceMat = keep(new THREE.MeshStandardMaterial({ map: coinFace, metalness: 0.3, roughness: 0.35, emissive: 0xffffff, emissiveMap: coinFace, emissiveIntensity: 0.25 }));
    const m = new THREE.Mesh(keep(new THREE.CylinderGeometry(2.6, 2.6, 0.5, 48)), [coinSide, coinFaceMat, coinFaceMat]);
    m.rotation.x = Math.PI / 2; coin.add(m);
    coinGlow = kit.glowSprite('#ffd36b', 7, 0); own.push(coinGlow.material); coin.add(coinGlow);
  }

  /* ----------------------------------------------------------- animation */
  let theme = 'day';
  function update(dt, t, camera, hero) {
    coin.rotation.y += dt * 0.9 * (motion || 0.3);
    coin.position.y = 8.2 + Math.sin(t * 1.3) * 0.35 * motion;
    jets.forEach((j, k) => { j.scale.y = 1.8 + Math.sin(t * 3 + k) * 0.25 * motion; });
    for (const p of pads) {
      if (!p.live) continue;
      p.disc.rotation.y += dt * 0.6 * (motion || 0.2);
      p.ring.scale.setScalar(1 + Math.sin(t * 2.6 + p.x) * 0.025 * motion);
      // the light beams help find pads from afar; up close they would wash out the view
      const far = camera ? Math.max(0, Math.min(1, (camera.position.distanceTo(p.group.position) - 30) / 60)) : 1;
      p.beam.material.opacity = ((theme === 'dusk' ? 0.26 : 0.2) + Math.sin(t * 2 + p.y) * 0.04 * motion) * far;
      p.beam.visible = far > 0.01;
    }
    for (const c of clouds.children) c.position.x += c.userData.drift * dt * motion;
    // a gateway you have just walked under would hang in front of the view
    for (const g of gates) {
      const between = hero && camera.position.y < 14 && Math.abs(hero.y - g.y) < 18 && (camera.position.x - g.x) * (hero.x - g.x) < 0;
      g.a += ((between ? 0 : 1) - g.a) * Math.min(1, dt * 7);
      for (const m of g.mats) { m.opacity = g.a; m.depthWrite = g.a > 0.95; }
      for (const m of g.meshes) m.visible = g.a > 0.02;
      g.meshes[0].castShadow = g.a > 0.5;
    }
  }
  function setTheme(name) {
    theme = name;
    const dusk = name === 'dusk';
    coinGlow.material.opacity = dusk ? 0.2 : 0; coinGlow.visible = dusk;
    lampMat.emissiveIntensity = dusk ? 0.95 : 0.1;
    lampGlow.opacity = dusk ? 0.32 : 0; lampGlow.object.visible = dusk;
    windowMat.emissiveIntensity = dusk ? 0.75 : 0.05;
    ringLiveMat.emissiveIntensity = dusk ? 1.0 : 0.75;
    padLiveMat.emissiveIntensity = dusk ? 0.45 : 0.3;
    for (const m of cloudMats) m.color.set(dusk ? '#ffc2d6' : '#ffffff');
    for (const m of pavingMats) m.uniforms.uTint.value.set(dusk ? '#d3b6ac' : '#f3ebe4');
  }
  setTheme('day');

  return {
    root, pads, plaza, update, setTheme, patches, seeThrough: [kit.vcFlatMat, kit.vcMat, canopyMat, lampMat, windowMat, homeBoard, ...boards],
    pickables: pads.map((p) => p.hit),
    dispose() {
      root.removeFromParent(); lampGlow.dispose();
      for (const o of own) o.dispose?.();
    },
  };
}

// Points spaced evenly along a closed outline.
function resample(pts, n) {
  const seg = [], total = pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; const l = Math.hypot(q[0] - p[0], q[1] - p[1]); seg.push(l); return s + l; }, 0);
  const out = []; let i = 0, acc = 0;
  for (let k = 0; k < n; k++) {
    const d = k / n * total;
    while (acc + seg[i] < d) { acc += seg[i]; i++; }
    const p = pts[i], q = pts[(i + 1) % pts.length], t = (d - acc) / (seg[i] || 1);
    out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
  }
  return out;
}
