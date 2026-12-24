import * as THREE from 'three';
import { offsetClosed } from './geo';
import { rng } from '../engine/kit';

// The island's ground: every lawn, path, square and pond from layout.shapes,
// painted in order into one mesh, in Sellio's two palettes (bright day and a
// warm evening). Its colours are exactly the palette's; only shadows darken
// it. A little texture (mown grass, paving joints, moving water) keeps it
// from looking flat now that the camera is down at street level.

export const PALETTES = {
  day: {
    land: '#b4dc94', park: '#a0d383',
    district: { fnb: '#bfe09f', popup: '#ead6cd', retail: '#c3dfb0', services: '#bce3ae' },
    water: '#74c6e4', waterEdge: '#f0e6da', plaza: '#ecd8cb', stone: '#f5eee6', square: '#f1dccb', street: '#e4c4b4', pad: '#f7e6f1',
    lot: '#e7dccb', lotOpen: '#e9dfee',
    avenue: '#f7efe4', avenueEdge: '#dccfbf', boulevard: '#f7ecdf', promenade: '#fbf4ea',
    shade: '#8f9fc4', minimapSea: '#9cd2ea',
  },
  dusk: {
    land: '#86a174', park: '#75975f',
    district: { fnb: '#8fa87a', popup: '#c9a294', retail: '#8ea47f', services: '#88a67c' },
    water: '#5a6cb0', waterEdge: '#d9bfae', plaza: '#cda293', stone: '#dcc3b6', square: '#d6ac98', street: '#c08e7f', pad: '#e8c3dc',
    lot: '#c4a898', lotOpen: '#c2aecb',
    avenue: '#e3cdc0', avenueEdge: '#b99a8c', boulevard: '#dfc2b1', promenade: '#ead5c8',
    shade: '#9583b4', minimapSea: '#4b4f91',
  },
};

// what each kind of ground is made of: [grass, paving, water]
const GRASS = [1, 0, 0], PAVED = [0, 1, 0], WATER = [0, 0, 1], SMOOTH = [0, 0, 0];
const colourOf = (P, s) => {
  switch (s.kind) {
    case 'land': return P.land;
    case 'park': return P.park;
    case 'district': return P.district[s.key] || P.land;
    case 'path': return P[s.tone] || P.avenue;
    case 'path-edge': return P.avenueEdge;
    case 'plaza': return P[s.tone] || P.plaza;
    case 'lot': return s.taken ? P.lot : P.lotOpen;
    case 'water-edge': return P.waterEdge;
    case 'water': return P.water;
    default: return P.land;
  }
};
const stuffOf = (s) => {
  if (s.kind === 'land' || s.kind === 'park') return GRASS;
  if (s.kind === 'district') return s.key === 'popup' ? PAVED : GRASS;
  if (s.kind === 'path' || s.kind === 'plaza') return s.tone === 'pad' ? SMOOTH : PAVED;
  if (s.kind === 'water') return WATER;
  return SMOOTH;
};

const LAYERS = ['land', 'district', 'park', 'path-edge', 'path', 'plaza', 'lot', 'water-edge', 'water'];
/** Every shape in the order it is painted, with the edges of paths and ponds added. */
export function paintList(shapes) {
  const list = [];
  for (const s of shapes) {
    if (s.kind === 'path') list.push({ ...s, kind: 'path-edge', width: s.width + 0.9 });
    if (s.kind === 'water') list.push({ ...s, kind: 'water-edge', pts: offsetClosed(s.pts, -0.55) });
    list.push(s);
  }
  return list.map((s, i) => [s, LAYERS.indexOf(s.kind), i]).filter((e) => e[1] >= 0).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((e) => e[0]);
}

/* ------------------------------------------------- surfaces: colour + shadow */
const SURFACE_VERT = `
attribute vec3 aStuff;
varying vec3 vCol; varying vec3 vStuff; varying vec3 vWorld; varying vec2 vMapUv;
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
void main() {
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <project_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
  #include <fog_vertex>
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  #ifdef GROUND
    vCol = color; vStuff = aStuff; vMapUv = vec2(0.0);
  #else
    vCol = vec3(1.0); vStuff = vec3(0.0); vMapUv = uv;
  #endif
}`;
const SURFACE_FRAG = `
uniform sampler2D uDetail; uniform sampler2D uMap; uniform vec3 uTint; uniform vec3 uShade; uniform float uTime; uniform vec2 uRepeat;
varying vec3 vCol; varying vec3 vStuff; varying vec3 vWorld; varying vec2 vMapUv;
#include <common>
#include <packing>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
// The sun's shadow, smooth between texels, for four look-ups: these surfaces fill most of the screen.
float sunlit() {
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow s = directionalLightShadows[0];
    vec3 at = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w; at.z += s.shadowBias;
    if (s.shadowIntensity <= 0.0 || at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0 || at.z > 1.0) return 1.0;
    vec2 t = 1.0 / s.shadowMapSize, uv = at.xy * s.shadowMapSize - 0.5, f = fract(uv); uv = (floor(uv) + 0.5) * t;
    float lit = mix(mix(texture2DCompare(directionalShadowMap[0], uv, at.z), texture2DCompare(directionalShadowMap[0], uv + vec2(t.x, 0.0), at.z), f.x),
      mix(texture2DCompare(directionalShadowMap[0], uv + vec2(0.0, t.y), at.z), texture2DCompare(directionalShadowMap[0], uv + t, at.z), f.x), f.y);
    return mix(1.0, lit, s.shadowIntensity);
  #else
    return 1.0;
  #endif
}
void main() {
  vec3 c = vCol;
  vec2 p = vWorld.xz;
  #ifdef GROUND
    if (vStuff.x > 0.5) { float fine = texture2D(uDetail, p / 7.0).r - 0.5, broad = texture2D(uDetail, p / 41.0 + 0.37).r - 0.5; c *= 1.0 + fine * 0.20 + broad * 0.34; }
    else if (vStuff.y > 0.5) c *= 1.0 - (1.0 - texture2D(uDetail, p / 2.4).g) * 0.42;
    else if (vStuff.z > 0.5) { float w1 = texture2D(uDetail, p / 9.0 + vec2(uTime * 0.013, uTime * 0.008)).b, w2 = texture2D(uDetail, p / 14.0 - vec2(uTime * 0.007, uTime * 0.011)).b; c += smoothstep(0.52, 0.78, w1 * 0.5 + w2 * 0.5) * 0.30 - 0.05; }
  #else
    c = texture2D(uMap, vMapUv * uRepeat).rgb;
  #endif
  c *= uTint * mix(uShade, vec3(1.0), sunlit());
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// Shared by every flat surface: the colour of shadows and the time of day.
export function createSurfaces(kit) {
  const shade = { value: new THREE.Color('#8f9fc4') }, time = { value: 0 };
  const r = rng(515);
  // red: soft noise for grass; green: paving joints; blue: soft noise for water
  const S = 256, noise = (cells) => {
    const g = Array.from({ length: cells * cells }, () => r());
    return (x, y) => {
      const u = x / S * cells, v = y / S * cells, x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), at = (i, j) => g[((j + cells) % cells) * cells + ((i + cells) % cells)];
      return (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy;
    };
  };
  const a = noise(6), b = noise(17), c = noise(43), d = noise(9), e = noise(23);
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    data[i] = 255 * (a(x, y) * 0.45 + b(x, y) * 0.33 + c(x, y) * 0.22);
    const row = Math.floor(y / 32), off = (row % 2) * 32, jx = (x + off) % 64, jy = y % 32;
    const joint = jx < 2 || jy < 2;
    const stone = ((Math.floor((x + off) / 64) * 7 + row * 13) % 5) / 5;
    data[i + 1] = joint ? 150 : 232 + stone * 23;
    data[i + 2] = 255 * (d(x, y) * 0.6 + e(x, y) * 0.4);
    data[i + 3] = 255;
  }
  const detail = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping; detail.generateMipmaps = true;
  detail.minFilter = THREE.LinearMipmapLinearFilter; detail.magFilter = THREE.LinearFilter; detail.anisotropy = Math.min(4, kit.maxAniso); detail.needsUpdate = true;
  kit.track(detail);
  const white = kit.track(new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)); white.needsUpdate = true;

  function material({ map = null, ground = false, repeat = [1, 1] } = {}) {
    const m = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog, { uDetail: { value: null }, uMap: { value: null }, uTint: { value: new THREE.Color('#fff') }, uShade: { value: null }, uTime: { value: 0 }, uRepeat: { value: new THREE.Vector2(...repeat) } }]),
      vertexShader: SURFACE_VERT, fragmentShader: SURFACE_FRAG, lights: true, fog: true, vertexColors: ground, defines: ground ? { GROUND: '' } : {},
    });
    m.uniforms.uDetail.value = detail; m.uniforms.uMap.value = map || white; m.uniforms.uShade = shade; m.uniforms.uTime = time;
    return m;
  }
  return { material, shade, time };
}

/* ---------------------------------------------------------- the ground mesh */
export function createGround(kit, scene, layout, surfaces) {
  const list = paintList(layout.shapes);
  const pos = [], owner = [];
  const tri = (a, b, c, k) => { for (const p of [a, b, c]) { pos.push(p[0], 0, -p[1]); owner.push(k); } };
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const up = (a, b, c, k) => { if (area(a, b, c) >= 0) tri(a, b, c, k); else tri(a, c, b, k); }; // facing the sky
  const fan = (cx, cy, r, k, n = 12) => {
    for (let i = 0; i < n; i++) { const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2; up([cx, cy], [cx + Math.cos(a0) * r, cy + Math.sin(a0) * r], [cx + Math.cos(a1) * r, cy + Math.sin(a1) * r], k); }
  };
  for (let k = list.length - 1; k >= 0; k--) { // the topmost shape first
    const s = list[k];
    if (s.line) {
      const h = s.width / 2;
      for (let i = 0; i < s.line.length; i++) {
        const [x0, y0] = s.line[i];
        fan(x0, y0, h, k, h > 4 ? 20 : 12);
        if (i + 1 === s.line.length) break;
        const [x1, y1] = s.line[i + 1], l = Math.hypot(x1 - x0, y1 - y0); if (l < 1e-6) continue;
        const nx = -(y1 - y0) / l * h, ny = (x1 - x0) / l * h;
        up([x0 + nx, y0 + ny], [x0 - nx, y0 - ny], [x1 - nx, y1 - ny], k); up([x0 + nx, y0 + ny], [x1 - nx, y1 - ny], [x1 + nx, y1 + ny], k);
      }
      continue;
    }
    const contour = s.pts.map(([x, y]) => new THREE.Vector2(x, y));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, [])) up(s.pts[a], s.pts[b], s.pts[c], k);
  }
  const n = owner.length;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  const normal = new Int8Array(n * 3), stuff = new Uint8Array(n * 3);
  const stuffs = list.map(stuffOf);
  for (let i = 0; i < n; i++) { normal[i * 3 + 1] = 127; const w = stuffs[owner[i]]; stuff[i * 3] = w[0] * 255; stuff[i * 3 + 1] = w[1] * 255; stuff[i * 3 + 2] = w[2] * 255; }
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3, true));
  geo.setAttribute('aStuff', new THREE.BufferAttribute(stuff, 3, true));
  const col = new Float32Array(n * 3); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  const mat = surfaces.material({ ground: true });
  // All shapes lie in one plane, so depth can't tell which is on top. They are
  // drawn from the top one down and each marks its pixels (stencil): what is
  // underneath is never painted. The ground comes after everything standing on
  // it, for the same reason. This is most of the screen, so it matters.
  Object.assign(mat, { depthFunc: THREE.LessEqualDepth, stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 0, stencilZPass: THREE.IncrementStencilOp });
  const mesh = new THREE.Mesh(geo, mat); mesh.name = 'ground'; mesh.renderOrder = 50; mesh.receiveShadow = true; mesh.frustumCulled = false;
  scene.add(mesh);
  const c = new THREE.Color();
  function setTheme(name) {
    const P = PALETTES[name] || PALETTES.day;
    const cols = list.map((s) => { c.set(colourOf(P, s)); return [c.r, c.g, c.b]; });
    for (let i = 0; i < n; i++) { const v = cols[owner[i]]; col[i * 3] = v[0]; col[i * 3 + 1] = v[1]; col[i * 3 + 2] = v[2]; }
    geo.attributes.color.needsUpdate = true;
    surfaces.shade.value.set(P.shade);
  }
  setTheme('day');
  return { mesh, setTheme, triangles: n / 3, dispose() { mesh.removeFromParent(); geo.dispose(); mat.dispose(); } };
}

/* -------------------------------------------- the same ground on a 2D canvas */
// Used by the mini-map: `pxPerM` pixels per metre, north up.
export function drawGround2D(layout, theme, pxPerM = 2, margin = 26) {
  const P = PALETTES[theme] || PALETTES.day, b = layout.bounds;
  const x0 = b.minX - margin, y1 = b.maxY + margin, w = Math.ceil((b.maxX - b.minX + margin * 2) * pxPerM), h = Math.ceil((b.maxY - b.minY + margin * 2) * pxPerM);
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d');
  g.fillStyle = P.minimapSea; g.fillRect(0, 0, w, h);
  const X = (x) => (x - x0) * pxPerM, Y = (y) => (y1 - y) * pxPerM;
  const trace = (pts, close) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); if (close) g.closePath(); };
  g.lineJoin = g.lineCap = 'round';
  for (const s of paintList(layout.shapes)) {
    const colour = colourOf(P, s);
    if (s.line) { trace(s.line, false); g.strokeStyle = colour; g.lineWidth = s.width * pxPerM; g.stroke(); }
    else { trace(s.pts, true); g.fillStyle = colour; g.fill(); }
  }
  return { canvas, X, Y, pxPerM, g };
}

/* ----------------------------------------------- what is underfoot, by metre */
export function createGroundGrid(layout) {
  const b = layout.bounds, x0 = Math.floor(b.minX) - 1, y0 = Math.floor(b.minY) - 1, w = Math.ceil(b.maxX) - x0 + 2, h = Math.ceil(b.maxY) - y0 + 2;
  const grid = new Uint8Array(w * h); // 0 nothing, 1 grass, 2 paved, 3 water
  const fill = (pts, v) => {
    let lo = Infinity, hi = -Infinity; for (const p of pts) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); }
    for (let r = Math.max(0, Math.floor(lo - y0)); r <= Math.min(h - 1, Math.ceil(hi - y0)); r++) {
      const yc = y0 + r + 0.5, xs = [];
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > yc) !== (yj > yc)) xs.push(xi + (yc - yi) * (xj - xi) / (yj - yi)); }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let c = Math.max(0, Math.ceil(xs[k] - x0 - 0.5)); c <= Math.min(w - 1, Math.floor(xs[k + 1] - x0 - 0.5)); c++) grid[r * w + c] = v;
    }
  };
  for (const s of paintList(layout.shapes)) {
    const t = stuffOf(s), v = t[0] ? 1 : t[2] ? 3 : 2;
    if (!s.line) { fill(s.pts, v); continue; }
    const hw = s.width / 2;
    for (let i = 0; i + 1 < s.line.length; i++) {
      const [ax, ay] = s.line[i], [bx, by] = s.line[i + 1], l = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / l, uy = (by - ay) / l;
      const px = -uy * hw, py = ux * hw, ex = ux * hw * 0.6, ey = uy * hw * 0.6;
      fill([[ax + px - ex, ay + py - ey], [ax - px - ex, ay - py - ey], [bx - px + ex, by - py + ey], [bx + px + ex, by + py + ey]], v);
    }
  }
  return { at(x, y) { const c = Math.floor(x - x0), r = Math.floor(y - y0); return c < 0 || r < 0 || c >= w || r >= h ? 0 : grid[r * w + c]; } };
}
