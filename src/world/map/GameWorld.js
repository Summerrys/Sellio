import * as THREE from 'three';
import { createKit } from '../engine/kit';
import { createFx } from '../engine/fx';
import { createSfx } from '../engine/sfx';
import { createCoinField } from '../engine/coins';
import { REACH, streetGeometry } from '../engine/constants';
import { buildLayout, districtAt, toLots, DISTRICTS, PLAZA, PAD_RADIUS, STREET_X } from './layout';
import { createNavGrid } from './navgrid';
import { createSurfaces, createGround, createGroundGrid } from './ground';
import { createSky } from './sky';
import { createCameraRig, wrap, PITCH } from './camera';
import { createInput } from './input';
import { createSeeThrough, crosses } from './seeThrough';
import { createTufts } from './tufts';
import { createMiniMap } from './minimap';
import { createNeighbours } from './neighbours';
import { glowPointsForMap, setGlowNear, setViewportHeight } from './glow';
import { buildProps } from './props';
import { createPopupStreet } from './popup';
import { createStorefrontFactory } from './storefront';
import { createAvatar } from './avatar';
import { createLineup } from './lineup';

const DOOR_REACH = 7;     // close enough to a shop's door to go in
const TAP_FAR = 75;       // a tap further away than this walks that way
const QUALITY = [{ name: 'high', dpr: 2, shadow: 1 }, { name: 'medium', dpr: 1.5, shadow: 1 }, { name: 'low', dpr: 1, shadow: 0 }];
const LIGHTS = {
  day: { hemi: ['#eef6ff', '#c9d6b4', 1.65], sun: ['#fff2e0', 2.1], dir: [58, 140, 74], fill: ['#eaf2ff', 0.85] },
  dusk: { hemi: ['#ffd9ea', '#6a4a78', 1.75], sun: ['#ffbe8f', 1.7], dir: [-92, 66, -34], fill: ['#ffd0dc', 0.8] },
};

/**
 * Sellio World, played from behind your hero. Draws the island and everything
 * on it, moves the hero and the camera, and reports what happens through
 * `events`. The rules (what a coin is worth, who may collect it) live on the
 * server; the screens around the game talk to it through the returned object.
 *
 * `layoutInput` ({ popupLayout, popupShops, fnbCount }) sets the size of the
 * streets; create a new world when it changes. `host` is the element to draw in.
 */
export function createGameWorld(host, {
  layoutInput = {}, events = {}, theme = 'day', reduceMotion = false, coarse = false, debug = false, quality = 'auto', character,
} = {}) {
  const motion = reduceMotion ? 0 : 1;
  const layout = buildLayout(layoutInput);
  const streetGeo = streetGeometry(layoutInput.popupLayout, layoutInput.popupShops || 0);
  const nav = createNavGrid(layout.bounds, 1);
  nav.fill(layout.inner, 1);
  for (const b of layout.blockers) nav.fill(b, 0);
  for (const w of layout.walkways) nav.fill(w, 1);
  const under = createGroundGrid(layout);

  /* ------------------------------------------------------------ drawing */
  let themeName = theme === 'dusk' ? 'dusk' : 'day';
  let level = (navigator.deviceMemory && navigator.deviceMemory <= 3) || (coarse && window.devicePixelRatio > 3) ? 1 : 0;
  let qualityMode = quality;
  const grade = () => QUALITY[qualityMode === 'saver' ? 2 : level];
  // (a picture with nothing behind it, so that what is half see-through in it never shows the page)
  const picture = document.createElement('canvas'), context = picture.getContext('webgl2', { alpha: false, depth: true, stencil: true, antialias: true, powerPreference: 'high-performance' });
  const renderer = new THREE.WebGLRenderer({ canvas: picture, ...(context && { context }), antialias: true, stencil: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  // The picture and the name tags over it, in one element of their own: it can leave the page and
  // come back to another one (detach, attach), so that Home opens where you left it.
  const container = document.createElement('div');
  container.className = 'pw-view'; host.appendChild(container);
  const canvas = renderer.domElement;
  canvas.className = 'pw-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Sellio World, a 3D island of shops. Tap where you want to go, drag to look around.');
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const rig = createCameraRig({ reduceMotion });
  const camera = rig.camera;
  const hemi = new THREE.HemisphereLight(); scene.add(hemi);
  const sun = new THREE.DirectionalLight(); scene.add(sun, sun.target);
  // a soft light from over the camera's shoulder, so what you look at is never a silhouette
  const fill = new THREE.DirectionalLight(); scene.add(fill, fill.target);
  const SHADOW_HALF = coarse ? 24 : 32;
  sun.castShadow = true;
  sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: 220 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05;

  const kit = createKit(renderer);
  kit.glowPoints = glowPointsForMap(kit);
  const see = createSeeThrough({ smooth: (context?.getParameter(context.SAMPLES) || 0) >= 2 });
  kit.onBuilt = see.patchTree;
  const surfaces = createSurfaces(kit);
  const sky = createSky(kit, scene);
  const ground = createGround(kit, scene, layout, surfaces);
  const props = buildProps(kit, scene, layout, surfaces, { motion });
  for (const m of props.seeThrough) see.patch(m);
  see.patchTree(props.plaza);
  const popup = createPopupStreet(kit, scene, surfaces, { motion, coarse });
  popup.setStreet({ shops: [], mode: 'closed', liveCount: 0 }, streetGeo);
  const factory = createStorefrontFactory(kit);
  const fx = createFx(kit, scene, { motion });
  const tufts = createTufts(kit, scene, { groundAt: under.at, clear: nav.walkable, motion });
  const minimap = createMiniMap(layout);
  const sfx = createSfx();
  const avatar = createAvatar(kit, scene, { motion, nav, character, isStreet: (x, y) => districtAt(x, y, layout) === 'popup' });
  const neighbours = createNeighbours(kit, scene, { nav, layout, see, motion });
  avatar.place(PLAZA.pad[0], PLAZA.pad[1], 0);
  avatar.setHidden(true);

  /* --------------------------------------------- the size of the screen */
  let ovPad = { top: 0, bottom: 0 };
  function resize() {
    if (gone) return; // (measured again when it is back on a page)
    const w = container.clientWidth || window.innerWidth, h = container.clientHeight || window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, grade().dpr));
    renderer.setSize(w, h);
    rig.setSize(w, h); rig.fitIsland(layout.bounds, ovPad);
    setViewportHeight(renderer.domElement.height);
  }
  const watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
  watcher?.observe(container); window.addEventListener('resize', resize);
  const tall = () => (container.clientWidth || 1) / (container.clientHeight || 1) < 0.87;
  rig.want.dist = tall() ? 10.6 : 9.6;

  /* ----------------------------------------------------- district labels */
  // With the whole island in view each district has a name tag you can tap.
  const labels = new Map(), labelLayer = document.createElement('div');
  labelLayer.className = 'pw-labels'; container.appendChild(labelLayer);
  for (const d of DISTRICTS) {
    const el = document.createElement('button');
    el.type = 'button'; el.className = `pw-dl hub ${d.status === 'live' ? 'live' : 'soon'}`; el.dataset.key = d.key;
    el.innerHTML = '<span class="pw-dl-name"></span><span class="pw-dl-sub"></span>';
    el.querySelector('.pw-dl-name').textContent = d.name;
    el.addEventListener('click', (e) => { e.stopPropagation(); sfx.tap(); events.onDistrictTap?.(d.key); });
    labelLayer.appendChild(el); labels.set(d.key, { el, at: new THREE.Vector3(d.center[0], 9, -d.center[1]) });
  }
  function setDistrictInfo(key, { sub, status } = {}) {
    const l = labels.get(key); if (!l) return;
    l.el.querySelector('.pw-dl-sub').textContent = sub || '';
    if (status) { l.el.classList.toggle('live', status === 'live'); l.el.classList.toggle('soon', status !== 'live'); }
  }
  const v3 = new THREE.Vector3();
  let labelsOn = null, islandView = false;
  function updateLabels() {
    const on = islandView && rig.climb > 0.55;
    if (on !== labelsOn) { labelsOn = on; labelLayer.classList.toggle('on', on); for (const l of labels.values()) l.el.tabIndex = on ? 0 : -1; }
    if (!on) return;
    const w = container.clientWidth, h = container.clientHeight, put = [];
    for (const l of labels.values()) {
      v3.copy(l.at).project(camera);
      const half = (l.w ||= l.el.offsetWidth || 120) / 2 + 6;
      put.push({ l, half, x: Math.max(half, Math.min(w - half, (v3.x + 1) / 2 * w)), y: (1 - v3.y) / 2 * h });
    }
    // keep neighbours from covering each other
    put.sort((a, b) => a.y - b.y);
    for (let i = 1; i < put.length; i++) for (let j = 0; j < i; j++) { const a = put[j], b = put[i]; if (Math.abs(a.x - b.x) < a.half + b.half - 8 && b.y - a.y < 42) b.y = a.y + 42; }
    for (const p of put) p.l.el.style.transform = `translate(-50%,-100%) translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
  }

  /* --------------------------------------------------------------- shops */
  const storefronts = new Map(); // tenant_id -> storefront
  const fnbLeaseUnits = [], leaseUnits = [];
  function placeUnit(p) {
    const obj = factory.buildLeaseUnit(p.district, p.index, p.reserved);
    obj.root.position.set(p.x, 0, -p.y); obj.root.rotation.y = p.facing; obj.plot = p; scene.add(obj.root); see.patchTree(obj.root);
    return obj;
  }
  // `reserved` lots ({ lot, name }) wait for their shop: nobody else gets them.
  function setFnbShops(shops, reserved = []) {
    for (const s of storefronts.values()) s.dispose();
    storefronts.clear();
    for (const o of fnbLeaseUnits) o.dispose();
    fnbLeaseUnits.length = 0;
    const lots = toLots(shops, reserved);
    for (const p of layout.fnbPlots) {
      if (p.kind === 'garden') continue;
      const lot = lots[p.index], shop = lot && !lot.reserved ? lot : null;
      if (!shop) { fnbLeaseUnits.push(placeUnit({ ...p, district: 'fnb', reserved: lot?.reserved ? lot : null })); continue; }
      const obj = factory.buildStorefront(shop);
      obj.root.position.set(p.x, 0, -p.y); obj.root.rotation.y = p.facing; obj.plot = p;
      scene.add(obj.root); see.patchTree(obj.root); storefronts.set(shop.tenant_id, obj);
    }
    for (const s of storefronts.values()) s.setTheme(themeName);
  }
  for (const p of layout.leasePlots) leaseUnits.push(placeUnit(p));
  setFnbShops([]);
  const units = () => [...fnbLeaseUnits, ...leaseUnits];
  const findUnit = (district, index) => units().find((o) => o.lease.district === district && o.lease.index === index);

  /* --------------------------------------------------------------- coins */
  // Street coins live in the street's own frame (the one the server uses);
  // coins elsewhere on the island are in map metres.
  const wide = new THREE.Group(); scene.add(wide);
  const islandCoins = createCoinField(kit, wide, { coarse, motion });
  let collectEnabled = true;
  const playerLocal = { x: 0, z: 0 }, playerWide = { x: 0, z: 0 };
  function nearestCoin() {
    let best = null;
    const a = popup.coins.nearest(playerLocal); if (a) { const m = popup.toMap(a.x, a.z); best = { x: m.x, y: m.y, dist: a.dist }; }
    const b = islandCoins.nearest(playerWide); if (b && (!best || b.dist < best.dist)) best = { x: b.x, y: -b.z, dist: b.dist };
    return best;
  }
  function screenPoint(x, y, alt = 0) {
    v3.set(x, alt, -y).project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: r.left + (v3.x + 1) / 2 * r.width, y: r.top + (1 - v3.y) / 2 * r.height, visible: v3.z < 1 };
  }
  function reached(c, field, m, local) {
    if (!collectEnabled) { field.hop(c.id); sfx.nope(); events.onCoinBlocked?.({ id: c.id, value: c.value }); return; }
    field.collect(c.id, local);
    sfx.coin(c.value);
    if (coarse) try { navigator.vibrate?.(8); } catch { /* not allowed */ }
    events.onCoinCollect?.({ id: c.id, value: c.value, night: c.night, x: c.x, z: c.z, screen: screenPoint(m.x, m.y, 1.4) });
  }
  const fieldOf = (id) => (popup.coins.coins.has(id) ? popup.coins : islandCoins);

  /* ------------------------------------------------- walking and visiting */
  let lineup = null; // the heroes at the gate, while a new player chooses one
  let started = false, pending = null, blocked = false, movedOnce = false, lastTurn = null;
  let gone = false; // off the page for now (detach)
  // Nothing has happened for a while and the hero stands still: half the frames will do.
  let stirredAt = performance.now();
  const stirred = () => { stirredAt = performance.now(); };
  const resting = () => started && !lineup && !avatar.moving && !avatar.busy && !rig.blending && performance.now() - stirredAt > 12000;
  const distTo = (x, y) => Math.hypot(avatar.position.x - x, avatar.position.y - y);
  const firstMove = () => { if (!movedOnce) { movedOnce = true; events.onFirstMove?.(); } };
  function walk(x, y, target = null) {
    const end = avatar.walkTo(x, y);
    pending = end ? target : null;
    if (end) { fx.mark(end[0], -end[1]); rig.command(); firstMove(); if (rig.mode === 'shot') rig.toChase(0.6); }
    return end;
  }
  const inReach = (st) => Math.hypot(playerLocal.x - st.center.x, playerLocal.z - st.center.z) <= REACH;
  const atDoor = (plot) => distTo(plot.door[0], plot.door[1]) <= DOOR_REACH;
  function open(t) {
    sfx.tap(); avatar.stop(); pending = null;
    if (t.kind === 'storefront') events.onStorefrontTap?.(t.ref.shop);
    else if (t.kind === 'lease') events.onLeaseTap?.({ ...t.ref.lease });
    else if (t.kind === 'stall') events.onStallTap?.(t.ref.shop);
    else if (t.kind === 'plot') events.onPlotTap?.({ slot: t.ref.slot, kind: t.ref.plotKind, reserved: t.ref.reserved });
    else if (t.kind === 'pad') events.onPadTap?.(t.ref.key);
  }
  // Tapping something close opens it; from further away the hero walks there first.
  function goTo(t) {
    if (t.kind === 'storefront' || t.kind === 'lease') { if (atDoor(t.ref.plot)) open(t); else walk(t.ref.plot.door[0], t.ref.plot.door[1], t); }
    else if (t.kind === 'stall' || t.kind === 'plot') { if (inReach(t.ref)) open(t); else { const m = popup.toMap(t.ref.front.x, t.ref.front.z); walk(m.x, m.y, t); } }
    else if (t.kind === 'pad') { if (distTo(t.ref.x, t.ref.y) <= PAD_RADIUS + 1.5) open(t); else walk(t.ref.x, t.ref.y, t); }
  }
  function arrive() {
    const t = pending; pending = null; if (!t) return;
    if ((t.kind === 'stall' || t.kind === 'plot') && !inReach(t.ref)) return;
    open(t);
  }

  // The shop, pitch or pad in front of the hero: one button opens it.
  let prompt = null, promptAt = 0, quietPad = null; // (the pad you have just landed on doesn't ask to hop again)
  function findPrompt() {
    if (!started || blocked || avatar.busy) return null;
    const { x, y } = avatar.position, hx = Math.sin(avatar.state.heading), hy = -Math.cos(avatar.state.heading);
    let best = null;
    const offer = (kind, ref, px, py, reach, extra, id) => {
      const d = Math.hypot(px - x, py - y); if (d > reach) return;
      const facing = d > 0.4 ? ((px - x) * hx + (py - y) * hy) / d : 1, score = d - facing * 1.6 + extra;
      if (!best || score < best.score) best = { kind, ref, score, id };
    };
    if (Math.abs(x - STREET_X) < 12) {
      for (const s of popup.stalls.values()) { const m = popup.toMap(s.center.x, s.center.z); offer('stall', s, m.x, m.y, 5.2, 0, `stall:${s.shop.tenant_id}`); }
      for (const p of popup.plots) { const m = popup.toMap(p.center.x, p.center.z); offer('plot', p, m.x, m.y, 4.2, 2, `plot:${p.slot}`); }
    }
    for (const s of storefronts.values()) offer('storefront', s, s.plot.door[0], s.plot.door[1], 5.5, 0, `store:${s.shop.tenant_id}`);
    for (const o of units()) offer('lease', o, o.plot.door[0], o.plot.door[1], 4.6, 1.4, `lease:${o.lease.district}:${o.lease.index}`);
    if (quietPad && Math.hypot(quietPad.x - x, quietPad.y - y) > PAD_RADIUS + 1.5) quietPad = null;
    for (const p of layout.pads) if (p !== quietPad) offer('pad', p, p.x, p.y, PAD_RADIUS + 0.4, 1.5, `pad:${p.key}`);
    return best;
  }
  function updatePrompt(now) {
    if (now - promptAt < 120) return; promptAt = now;
    const next = findPrompt();
    if ((next?.id || null) === (prompt?.id || null)) return;
    prompt = next;
    const r = next?.ref;
    events.onPrompt?.(next && { id: next.id, kind: next.kind, name: next.kind === 'stall' || next.kind === 'storefront' ? (r.shop.name || '').trim() : '', mine: !!r.shop?.mine, tint: r.shop?.tint, key: r.key, plotKind: r.plotKind, lot: r.lease ? r.lease.index + 1 : next.kind === 'plot' ? r.slot + 1 : 0, reserved: next.kind === 'lease' ? !!r.lease.reserved : r.plotKind === 'reserved' });
  }

  /* ------------------------------------------------------- taps and looks */
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2(), flat = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), spot = new THREE.Vector3();
  function pickables() {
    return [...[...storefronts.values()].map((s) => s.hit), ...units().map((o) => o.hit), ...popup.pickables, ...popup.coins.pickables, ...islandCoins.pickables, ...props.pickables];
  }
  function aim(cx, cy) {
    const r = canvas.getBoundingClientRect();
    ndc.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
  }
  // What has faded to show the hero can't be tapped either: the tap goes through to what you see.
  const seeThroughAt = (t) => {
    const s = t.kind === 'stall' || t.kind === 'plot' ? layout.solids.find((q) => q.slot === t.ref.slot) : layout.solids.find((q) => q.slot === null && q.x === t.ref.plot?.x && q.y === t.ref.plot?.y);
    return !!s && s.k > 0.5;
  };
  function targetAt(cx, cy) {
    aim(cx, cy);
    for (const h of raycaster.intersectObjects(pickables(), false)) {
      const d = h.object.userData;
      const shop = d.storefront ? { kind: 'storefront', ref: storefronts.get(d.storefront.tenant_id) } : d.lease ? { kind: 'lease', ref: findUnit(d.lease.district, d.lease.index) } : d.stall ? { kind: 'stall', ref: d.stall } : d.plot ? { kind: 'plot', ref: d.plot } : null;
      if (shop?.ref && (seeThroughAt(shop) || see.openAt(h.point, camera.position))) continue;
      if (shop) return shop;
      if (d.pad) return { kind: 'pad', ref: d.pad };
      if (d.coin) { const inStreet = popup.coins.coins.has(d.coin.id), m = inStreet ? popup.toMap(d.coin.x, d.coin.z) : { x: d.coin.x, y: -d.coin.z }; return { kind: 'coin', x: m.x, y: m.y }; }
    }
    return null;
  }
  function onTap(cx, cy) {
    if (lineup && !started) { aim(cx, cy); const h = raycaster.intersectObjects(lineup.hits, false)[0]; sfx.warm(); if (h) events.onHeroTap?.(h.object.userData.hero); return; }
    if (!started || avatar.busy || rig.blending && rig.climb > 0.3) return;
    if (events.onCanvasTap?.() === true || blocked) return;
    sfx.warm();
    const t = targetAt(cx, cy);
    if (t && t.kind !== 'coin') { if (t.ref) goTo(t); return; }
    if (t) { walk(t.x, t.y); return; }
    const hit = raycaster.ray.intersectPlane(flat, spot);
    let x = spot.x, y = -spot.z;
    const far = !hit || distTo(x, y) > TAP_FAR;
    if (far) { const d = raycaster.ray.direction, l = Math.hypot(d.x, d.z) || 1; x = avatar.position.x + d.x / l * 34; y = avatar.position.y - d.z / l * 34; }
    if (!walk(x, y)) sfx.nope();
  }
  let hoverAt = 0;
  const input = createInput(canvas, {
    tap: onTap,
    look(dx, dy) { stirred(); if (!blocked || !started || rig.mode === 'shot') rig.look(dx, dy); if (started && !blocked) events.onLook?.(Math.abs(dx)); },
    lookEnd(v) { rig.lookEnd(v); },
    zoom(f) { stirred(); if (!blocked || !started) { rig.zoom(f); events.onZoom?.(); } },
    touched() { stirred(); sfx.warm(); },
    hover(x, y) { const now = performance.now(); if (!started || blocked || now - hoverAt < 90) return; hoverAt = now; canvas.style.cursor = targetAt(x, y) ? 'pointer' : ''; },
  });

  /* ------------------------------------------------------ stick and keys */
  const keys = new Set(), stick = { x: 0, y: 0 };
  const KEYMAP = { ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
  const typing = (e) => /input|textarea|select/i.test(e.target?.tagName || '') || e.target?.isContentEditable;
  // (a key pressed in another of Sellio's windows, open over the game, is not for the hero)
  const elsewhere = (e) => { const t = e.target; return t instanceof Element && t !== document.body && t !== document.documentElement && !(container.closest('.pw') || container).contains(t); };
  let slow = false, wasPushing = false;
  function steer() {
    let x = 0, y = 0;
    for (const k of keys) { x += KEYMAP[k][0]; y += KEYMAP[k][1]; }
    x = Math.sign(x); y = Math.sign(y);
    if (x || y) { const l = Math.hypot(x, y) * (slow ? 2.4 : 1); x /= l; y /= l; } else { x = stick.x; y = stick.y; }
    if (blocked || !started) x = y = 0;
    avatar.setStick(x, y);
    const pushing = Math.hypot(x, y) > 0.12;
    if (pushing) { pending = null; if (!wasPushing) { rig.command(); firstMove(); if (rig.mode === 'shot') rig.toChase(0.5); } }
    wasPushing = pushing;
  }
  const onKeyDown = (e) => {
    if (e.key === 'Shift') { slow = true; steer(); }
    if (!started || blocked || gone || typing(e) || elsewhere(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    stirred();
    if (KEYMAP[e.code]) { e.preventDefault(); if (!keys.has(e.code)) { keys.add(e.code); steer(); } return; }
    if (e.repeat) return;
    if ((e.code === 'KeyE' || e.code === 'Enter' || e.code === 'NumpadEnter') && prompt && !/button|a/i.test(e.target?.tagName === 'BODY' ? '' : e.target?.tagName || '')) { e.preventDefault(); api.usePrompt(); }
    else if (e.code === 'KeyQ' || e.code === 'KeyR') { e.preventDefault(); api.recentre(); }
  };
  const onKeyUp = (e) => { if (e.key === 'Shift') { slow = false; steer(); } if (keys.delete(e.code)) steer(); };
  const onBlur = () => { keys.clear(); slow = false; steer(); };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  /* ------------------------------------------------------ light and shade */
  const lightDir = new THREE.Vector3(), basisX = new THREE.Vector3(), basisY = new THREE.Vector3(), centre = new THREE.Vector3();
  function applyTheme() {
    const L = LIGHTS[themeName];
    hemi.color.set(L.hemi[0]); hemi.groundColor.set(L.hemi[1]); hemi.intensity = L.hemi[2];
    fill.color.set(L.fill[0]); fill.intensity = L.fill[1];
    sun.color.set(L.sun[0]); sun.intensity = L.sun[1]; lightDir.set(...L.dir).normalize();
    basisX.set(0, 1, 0).cross(lightDir).normalize(); basisY.copy(lightDir).cross(basisX).normalize();
    sky.setTheme(themeName); ground.setTheme(themeName); props.setTheme(themeName); popup.setTheme(themeName); tufts.setTheme(themeName); minimap.setTheme(themeName);
    for (const s of storefronts.values()) s.setTheme(themeName);
    factory.setLeaseTheme(themeName);
  }
  // Shadows are drawn round the hero, a little ahead of the camera's view, in
  // whole steps of the shadow picture so their edges don't shimmer.
  function placeSun() {
    const on = grade().shadow > 0 && rig.climb < 0.25;
    sun.shadow.intensity = on ? 1 : 0; sun.shadow.autoUpdate = on;
    const y = rig.want.yaw, ahead = SHADOW_HALF * 0.42;
    centre.set(rig.pivot.x - Math.sin(y) * ahead, 0, rig.pivot.z - Math.cos(y) * ahead);
    const texel = SHADOW_HALF * 2 / sun.shadow.mapSize.x, a = centre.dot(basisX), b = centre.dot(basisY);
    centre.addScaledVector(basisX, Math.round(a / texel) * texel - a).addScaledVector(basisY, Math.round(b / texel) * texel - b);
    sun.target.position.copy(centre); sun.position.copy(centre).addScaledVector(lightDir, 110);
    sun.target.updateMatrixWorld();
    fill.position.copy(camera.position); fill.position.y += 6; fill.target.position.set(rig.pose.x, rig.pose.y, rig.pose.z); fill.target.updateMatrixWorld();
    fill.intensity += (LIGHTS[themeName].fill[1] * (lineup && !started ? 2.1 : 1) - fill.intensity) * 0.1; // a brighter light for choosing a hero
  }

  // What stands between the camera and the hero. The stall the hero is beside stays, whichever way you look: only the
  // window over the hero opens in it (seeThrough.js). What stands by the camera, and would fill the picture, goes.
  const fading = [], boxes = [];
  const windows = layout.rows.map((s) => ({ s, x: s.x, z: -s.y, hx: 3.1, hz: 3, soft: 1.5, k: 0 }));
  const wholes = layout.blocks.map(({ box: s }) => ({ s, x: s.x, z: -s.y, hx: (s.x1 - s.x0) / 2 + 0.2, hz: (s.y1 - s.y0) / 2 + 0.2, soft: 0.01, k: 0 }));
  const BODY = [[0, 2], [0, 1.3], [0, 0.5], [-0.36, 1.2], [0.36, 1.2]]; // points of the hero: sideways, up
  const BESIDE = 5.2; // metres from the middle of a stall: the hero is at it
  // How much of the hero a stall (or what stands on a free lot) really hides, 0 to 1.
  function hides(s, x, y, c) {
    const made = popup.standing(s.slot); if (!made) return 0;
    const cx = c.x, cy = -c.z, l = Math.hypot(cx - x, cy - y) || 1, ax = -(cy - y) / l, ay = (cx - x) / l;
    let n = 0;
    for (const [side, up] of BODY) { const px = x + ax * side, py = y + ay * side; if (made.some((b) => crosses(b, px, py, up, cx, cy, c.y))) n++; }
    return n / BODY.length;
  }
  function fadeBetween(dt) {
    fading.length = 0;
    const c = camera.position, playing = started && rig.mode !== 'island' && rig.climb < 0.25, x = hero.x, y = -hero.z;
    for (const s of layout.solids) {
      const hit = playing && Math.abs(s.x - x) < 34 && Math.abs(s.y - y) < 34 && crosses(s, x, y, 1.3, c.x, -c.z, c.y, 0.45);
      const beside = s.slot !== null && Math.hypot(s.x - x, s.y - y) < BESIDE;
      // (out of it again within a step, the line only brushes a wall the hero stands at)
      const goal = hit && !beside && hit[1] - hit[0] > 0.02 && hit[1] * Math.hypot(c.x - x, -c.z - y) > 1 ? 1 : 0;
      s.k += (goal - s.k) * Math.min(1, dt * (goal ? 9 : 5)); if (s.k < 0.01) s.k = 0;
      if (s.slot !== null) popup.setFaded(s.slot, s.k > 0.3 || (beside && !!hit && hides(s, x, y, c) > 0.3));
      if (s.k) fading.push({ x: s.x, z: -s.y, half: s.half, k: s.k });
    }
    fading.sort((a, b) => b.k - a.k);
    see.setCuts(fading);
    // a row of houses opens like a window, as wide as the picture is there; a block goes whole
    boxes.length = 0;
    for (const w of [...windows, ...wholes]) {
      const hit = playing && crosses(w.s, x, y, 1.3, c.x, -c.z, c.y, 0.3), open = hit && hit[1] - hit[0] > 0.015;
      if (open && w.soft > 0.1) {
        const run = c.z - hero.z, far = Math.hypot(c.x - hero.x, run) * (1 - (hit[0] + hit[1]) / 2);
        w.z = hero.z + run * (hit[0] + hit[1]) / 2; w.hz = Math.min(9, Math.abs(run) * (hit[1] - hit[0]) / 2 + 1.6 + far * 0.75);
      }
      w.k += ((open ? 1 : 0) - w.k) * Math.min(1, dt * (open ? 10 : 5)); if (w.k < 0.01) w.k = 0;
      if (w.k) boxes.push(w);
    }
    see.setBoxes(boxes);
  }

  /* ------------------------------------------------------------- the loop */
  const clock = new THREE.Clock();
  let raf = 0, acc = 0, ema = 16, slowFor = 0, lastChange = 0, district = null, frames = 0, destroyed = false, fastTest = false, paused = false, lost = false;
  const hero = { x: 0, y: 0, z: 0, heading: 0, moving: false, steer: null, push: 0 };
  function advance(dt, t) {
    Object.assign(playerLocal, popup.toLocal(avatar.position.x, avatar.position.y));
    const near = started ? nearestCoin() : null;
    let ev = null;
    for (let left = dt, n = 0; left > 1e-5 && n < 12; n++) { // small steps, so slow phones don't cut corners
      const s = Math.min(left, 0.034); left -= s;
      ev = avatar.update(s, t, { camera, nearestCoin: near, cameraYaw: rig.want.yaw }) || ev;
    }
    if (avatar.state.turnRound !== lastTurn) { if (avatar.state.turnRound) rig.command(); lastTurn = avatar.state.turnRound; }
    Object.assign(playerLocal, popup.toLocal(avatar.position.x, avatar.position.y));
    playerWide.x = avatar.position.x; playerWide.z = -avatar.position.y;
    if (ev === 'arrived') arrive();
    if (ev === 'hopped') events.onHopEnd?.(districtAt(avatar.position.x, avatar.position.y, layout));
    const away = !started || avatar.busy;
    for (const c of popup.coins.update(dt, t, away ? { x: 1e6, z: 1e6 } : playerLocal)) reached(c, popup.coins, popup.toMap(c.x, c.z), playerLocal);
    for (const c of islandCoins.update(dt, t, away ? { x: 1e6, z: 1e6 } : playerWide)) reached(c, islandCoins, { x: c.x, y: -c.z }, playerWide);
    // the camera
    hero.x = avatar.position.x; hero.z = -avatar.position.y; hero.heading = avatar.state.heading; hero.moving = avatar.moving; hero.steer = avatar.state.steer; hero.push = avatar.state.push;
    rig.update(dt, t, hero);
    see.hero.value.set(rig.pivot.x, 1.15, rig.pivot.z); see.on.value = started && rig.mode !== 'island' && rig.climb < 0.2 ? 1 : 0;
    see.near.value += ((rig.mode === 'shot' ? Math.max(2.6, rig.pose.dist * 0.5) : 2.6) - see.near.value) * Math.min(1, dt * 5); setGlowNear(see.near.value); // a close-up looks past the lamps in front of it
    placeSun();
    fadeBetween(dt);
    // everything else
    surfaces.time.value = t * motion;
    sky.update(camera, t * motion, rig.climb);
    props.update(dt, t, camera, avatar.position);
    popup.update(dt, t, camera, playerLocal);
    tufts.update(t, hero.x, -hero.z, rig.climb);
    neighbours.update(dt, t, avatar.position, camera);
    if (lineup?.update(dt, t)) { lineup.dispose(); lineup = null; }
    const cam = camera.position, far = sky.fog.far;
    for (const s of [...storefronts.values(), ...fnbLeaseUnits, ...leaseUnits]) { const d = cam.distanceTo(s.root.position); s.setNear(d < 85); s.root.visible = d < far + 12; }
    for (const m of props.patches) { const s = m.geometry.boundingSphere; m.visible = Math.hypot(cam.x - s.center.x, cam.z - s.center.z) - s.radius < far; }
    popup.root.visible = Math.hypot(cam.x - STREET_X, cam.z - 70) < far + 90;
    fx.update(dt);
    updateLabels();
  }
  function draw() { renderer.info.reset(); renderer.render(scene, camera); }
  const mapState = { x: 0, y: 0, heading: 0, yaw: 0, coins: [], stalls: [], pads: layout.pads };
  function drawMap(now) {
    if (!started) return;
    mapState.x = avatar.position.x; mapState.y = avatar.position.y; mapState.heading = avatar.state.heading; mapState.yaw = rig.pose.yaw;
    mapState.coins = [...[...popup.coins.coins.values()].filter((c) => c.state === 'idle').map((c) => ({ ...popup.toMap(c.x, c.z), night: c.night })), ...[...islandCoins.coins.values()].filter((c) => c.state === 'idle').map((c) => ({ x: c.x, y: -c.z, night: c.night }))];
    mapState.stalls = [...popup.stalls.values()].map((s) => ({ ...popup.toMap(s.center.x, s.center.z), mine: s.shop.mine }));
    minimap.draw(now, mapState);
  }
  function tick() {
    raf = requestAnimationFrame(tick);
    if (paused) { clock.getDelta(); return; }
    const raw = clock.getDelta(), easy = qualityMode === 'saver' || resting();
    if (easy) { acc += raw; if (acc < 1 / 31) return; }
    const step = easy ? acc : raw; acc = 0;
    const dt = Math.min(step, fastTest ? 0.35 : 0.1), t = clock.elapsedTime, now = performance.now();
    advance(dt, t);
    draw();
    const d = started ? districtAt(avatar.position.x, avatar.position.y, layout) : null;
    if (d !== district) { district = d; events.onDistrictChange?.(district); }
    updatePrompt(now); drawMap(now);
    if (++frames === 3) events.onReady?.();
    // Step the picture quality down if the device can't keep up.
    if (!easy) ema = ema * 0.92 + raw * 1000 * 0.08;
    if (!easy && level < 2 && frames > 150 && now - lastChange > 5000) {
      slowFor = ema > 27 ? slowFor + raw : 0;
      if (slowFor > 2.5) { level++; slowFor = 0; lastChange = now; applyQuality(); events.onQualityChange?.(QUALITY[level].name); }
    }
  }
  function applyQuality() { resize(); tufts.setOn(grade().shadow > 0); }
  function start() { if (!raf && !destroyed && !gone) { clock.getDelta(); raf = requestAnimationFrame(tick); } }
  function stop() { cancelAnimationFrame(raf); raf = 0; }
  const onVisibility = () => { if (document.hidden) { stop(); onBlur(); } else start(); };
  document.addEventListener('visibilitychange', onVisibility);
  const onLost = (e) => { e.preventDefault(); lost = true; stop(); events.onContextLost?.(); };
  canvas.addEventListener('webglcontextlost', onLost);

  /* --------------------------------------------------------- close-ups */
  let focused = false, stoodAside = false; // (the hero, and the name tags, are out of a picture of their stall)
  const closeUp = (shot) => { focused = true; rig.toShot(shot); };
  const standAside = (on) => { if (on !== stoodAside) { stoodAside = on; popup.setQuiet(on); avatar.setHidden(on); } };
  const nearer = (base, by) => { const now = rig.pose.yaw; return Math.abs(wrap(base + by - now)) < Math.abs(wrap(base - by - now)) ? base + by : base - by; };
  function shotOfPlot(plot) { // a shop's front, seen from across the boulevard
    const base = plot.side > 0 ? 0 : Math.PI; // the camera stands south of a shop on the north side
    return { x: plot.x, y: 3.9, z: -(plot.front), yaw: nearer(base, 0.42), pitch: 0.12, dist: tall() ? 21 : 15.5, half: 4.2, tall: 4.7 };
  }
  function shotOfPitch(st) { // a stall, seen from the middle of the street and above
    const m = popup.toMap(st.center.x, st.center.z), east = m.x > STREET_X;
    return { x: m.x + (east ? -0.7 : 0.7), y: 1.95, z: -m.y, yaw: nearer(east ? -Math.PI / 2 : Math.PI / 2, 0.52), pitch: 0.27, dist: tall() ? 9.4 : 8, half: 2.1, tall: 2 };
  }

  /* ------------------------------------------------- arriving and hopping */
  const padFor = (key) => layout.pads.find((p) => p.key === key) || layout.pads[0];
  const headingAt = (key) => (key === 'plaza' ? PLAZA.heading : DISTRICTS.find((d) => d.key === key)?.heading ?? 0);
  /**
   * Into the game. `at` ({ x, y, heading }) or `instant` puts the player straight
   * behind the hero with nothing in between; the camera waits a little further
   * back until settle(), which the screens call once the picture is up. From
   * the island view the hero hops down onto the district's pad.
   */
  function enter(key = 'plaza', { instant = false, at = null } = {}) {
    if (started) { hopTo(key); return; }
    const pad = padFor(key), heading = at?.heading ?? headingAt(pad.key);
    if (instant && key === 'popup') at = GATE;
    started = true; islandView = false; pending = null; quietPad = pad;
    avatar.place(at ? at.x : pad.x, at ? at.y : pad.y, heading);
    rig.setInset(0, 0);
    rig.place({ x: avatar.position.x, y: 0, z: -avatar.position.y, heading }, { pitch: PITCH.start });
    if (at || instant) {
      avatar.setHidden(false);
      if (reduceMotion) rig.toChase(0);
      else rig.toShot({ x: avatar.position.x, y: 1.5, z: -avatar.position.y, yaw: rig.want.yaw, pitch: 0.62, dist: rig.want.dist * 1.75 }, 0);
      return;
    }
    avatar.setHidden(true);
    avatar.hop({ x: pad.x, y: pad.y, heading }, () => avatar.setHidden(false), reduceMotion ? 0 : 1.75);
    rig.toChase(2.5);
    sfx.warm();
  }
  function settle() { if (started && rig.mode === 'shot') rig.toChase(1.3); }

  // Just outside the gate of Pop-up Street: where new players choose a hero and each new day starts.
  const GATE = { key: 'popup', x: STREET_X, y: padFor('popup').y - 5.6 };
  // A new player: the heroes wait at the gate, the camera in front of them.
  function showHeroes(picked = null) {
    if (started || lineup) return;
    const { x, y } = GATE;
    lineup = createLineup(kit, scene, { x, y, heading: Math.PI, motion });
    if (picked) lineup.pick(picked, { at: true });
    islandView = false; avatar.place(x, y, 0); avatar.setHidden(true);
    rig.place({ x, y: 0, z: -y, heading: 0 }, { pitch: PITCH.start });
    rig.toShot({ x, y: 1.45, z: -y, yaw: Math.PI, pitch: tall() ? 0.17 : 0.13, dist: tall() ? 7.4 : 6.4, locked: true }, 0);
  }
  function pickHero(id) { if (lineup && !started && lineup.pick(id)) sfx.tap(); }
  /** The chosen hero turns round to face the street, the others hop off, and the game is on. */
  function startAs(id) {
    if (!lineup || started) return;
    const { x, y } = GATE;
    if (lineup.picked !== id) lineup.pick(id, { at: true });
    lineup.leave();
    avatar.setCharacter(id); avatar.place(x, y, Math.PI); avatar.setHidden(false); avatar.face(0);
    started = true; pending = null; quietPad = null;
    rig.toChase(1.5);
    fx.burst(new THREE.Vector3(x, 2, -y), 16); sfx.reward();
  }
  function hopTo(key) {
    if (!started || avatar.busy) return;
    const pad = padFor(key), heading = headingAt(pad.key), away = distTo(pad.x, pad.y);
    pending = null; quietPad = pad; sfx.hop?.();
    avatar.hop({ x: pad.x, y: pad.y, heading }, () => {
      rig.fly(reduceMotion ? 0 : 1.5, away, () => rig.place({ x: pad.x, y: 0, z: -pad.y, heading }));
      rig.toChase(0);
    }, reduceMotion ? 0.1 : 1.05);
  }
  function showOverview() {
    started = false; islandView = true; pending = null; avatar.stop(); stick.x = stick.y = 0; keys.clear(); steer();
    rig.toIsland(1.9); rig.fitIsland(layout.bounds, ovPad);
    if (prompt) { prompt = null; events.onPrompt?.(null); }
  }
  /** Back from the island view to where the hero stands. */
  function resume() {
    if (started || !islandView) return;
    started = true; islandView = false;
    rig.setInset(0, 0); rig.place({ x: avatar.position.x, y: 0, z: -avatar.position.y, heading: avatar.state.heading }, { pitch: PITCH.start });
    rig.toChase(1.9);
  }
  /** Metres from the hero to a shop's front, as the crow flies (null: not on the island). */
  function distanceTo(id) {
    const st = popup.stalls.get(id), sf = storefronts.get(id), m = st ? popup.toMap(st.front.x, st.front.z) : sf ? { x: sf.plot.door[0], y: sf.plot.door[1] } : null;
    return m ? distTo(m.x, m.y) : null;
  }

  /* ---------------------------------------------------- for the screens */
  const api = {
    sfx,
    get layout() { return layout; },
    setStreet(data) { popup.setStreet(data, streetGeo); prompt = null; events.onPrompt?.(null); },
    setFnbShops, setDistrictInfo,
    setDrops(drops, opts) {
      const list = drops || [];
      popup.coins.set(list.filter((d) => d.place !== 'island'), opts);
      islandCoins.set(list.filter((d) => d.place === 'island').map((d) => ({ ...d, z: -d.y })), opts);
    },
    confirmDrop(id) { fieldOf(id).remove(id); },
    rejectDrop(id) { fieldOf(id).restore(id); sfx.nope(); },
    setCollectEnabled(on) { collectEnabled = !!on; },
    coinCount: () => popup.coins.count() + islandCoins.count(),
    setStallStyle(tenantId, style) { popup.stalls.get(tenantId)?.setStyle(style); },
    /** alone: only the stall is in the picture, without the hero in front of it. */
    focusStall(tenantId, { alone = false } = {}) { const s = popup.stalls.get(tenantId); if (!s) return; closeUp(shotOfPitch(s)); standAside(alone && started); },
    focusPlot(slot) { const p = popup.plots.find((x) => x.slot === slot); if (p) closeUp(shotOfPitch(p)); },
    focusStorefront(tenantId) { const s = storefronts.get(tenantId); if (s) closeUp(shotOfPlot(s.plot)); },
    focusLease(district, index) { const o = findUnit(district, index); if (o) closeUp(shotOfPlot(o.plot)); },
    clearFocus() { if (focused && rig.mode === 'shot') rig.toChase(0.75); focused = false; standAside(false); },
    walkToStall(tenantId) { const s = popup.stalls.get(tenantId); if (s && started) goTo({ kind: 'stall', ref: s }); },
    walkToStorefront(tenantId) { const s = storefronts.get(tenantId); if (s && started) goTo({ kind: 'storefront', ref: s }); },
    walkToLease(district, index) { const o = findUnit(district, index); if (o && started) goTo({ kind: 'lease', ref: o }); },
    walkToCoin() { const c = started && nearestCoin(); if (c) walk(c.x, c.y); return !!c; },
    get prompt() { return prompt; },
    usePrompt() { if (prompt && started && !blocked) open(prompt); },
    burstAtStall(tenantId) { const s = popup.stalls.get(tenantId); if (!s) return; const m = popup.toMap(s.side * 4.8, s.z); fx.burst(new THREE.Vector3(m.x, 2.6, -m.y)); sfx.unlock(); },
    celebrate() { fx.burst(new THREE.Vector3(avatar.position.x, 2, -avatar.position.y), 16); sfx.reward(); },
    /** A panel covers part of the picture: px to shift the subject left and up, and the width and the height left free. */
    setViewInset(x, y, snap, room, high) { rig.setInset(x, y, snap, room, high); },
    /** The stalls (their pitch) and shops ('shop') left out of the picture just now (for the checks). */
    gone: () => layout.solids.filter((s) => s.k > 0.5).map((s) => s.slot ?? 'shop'),
    setInputBlocked(on) { blocked = !!on; if (blocked) { keys.clear(); stick.x = stick.y = 0; avatar.stop(); } steer(); },
    setStick(x, y) { stirred(); stick.x = x; stick.y = y; steer(); },
    tapAt(x, y) { onTap(x, y); },
    recentre() { rig.reset(avatar.state.heading); },
    /** Whether the view swings round behind the hero by itself. */
    setFollow(on) { rig.setAuto(on); avatar.setTurnRound(on); },
    lookBy(dx, dy) { rig.look(dx, dy); rig.lookEnd(0); },
    enter, settle, showHeroes, pickHero, startAs, hopTo, showOverview, resume, distanceTo,
    /** Stops the clock and the drawing: the list covers the whole picture. */
    setPaused(on) { paused = !!on; },
    canStand: (x, y) => nav.walkable(x, y),
    flyToDistrict(key) { const d = DISTRICTS.find((x) => x.key === key); if (d) rig.toShot({ x: d.center[0], y: 0, z: -d.center[1], yaw: wrap(d.heading + Math.PI), pitch: 0.62, dist: 95 }, 1.6); },
    setOverviewPadding(p) { ovPad = { top: 0, bottom: 0, ...p }; if (!started) rig.fitIsland(layout.bounds, ovPad); },
    setCharacter(id, opts) { avatar.setCharacter(id, opts); if (opts?.celebrate) { fx.burst(new THREE.Vector3(avatar.position.x, 1.6, -avatar.position.y), 14); sfx.tap(); } },
    get character() { return avatar.character; },
    get started() { return started; },
    get choosing() { return !!lineup && !started; },
    get district() { return district; },
    get moving() { return avatar.moving; },
    placePlayer(x, y, heading = 0) { avatar.place(x, y, heading); rig.place({ x: avatar.position.x, y: 0, z: -avatar.position.y, heading }); },
    getPlayer() { return { x: avatar.position.x, y: avatar.position.y, heading: avatar.state.heading, district }; },
    attachMiniMap(el) { minimap.attach(el); },
    /** Off the page and at rest, as it is (another page of Sellio is open)... */
    detach() { gone = true; keys.clear(); stick.x = stick.y = 0; avatar.stop(); pending = null; steer(); stop(); minimap.attach(null); container.remove(); },
    /** ...and back in `el`, with a picture straight away. */
    attach(el) { gone = false; paused = false; prompt = null; promptAt = -1e9; el.appendChild(container); stirred(); resize(); advance(0.001, clock.elapsedTime); draw(); start(); },
    /** The graphics were taken away while it was off the page: it can't come back. */
    get lost() { return lost || renderer.getContext().isContextLost(); },
    setTheme(name) { const next = name === 'dusk' ? 'dusk' : 'day'; if (next === themeName && applyTheme.done) return; themeName = next; applyTheme(); applyTheme.done = true; },
    get theme() { return themeName; },
    setQuality(mode) { qualityMode = mode === 'saver' ? 'saver' : 'auto'; applyQuality(); events.onQualityChange?.(qualityMode === 'saver' ? 'saver' : QUALITY[level].name); },
    get quality() { return qualityMode; },
    screenPoint,
    dispose() {
      destroyed = true; stop();
      watcher?.disconnect(); window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur);
      canvas.removeEventListener('webglcontextlost', onLost);
      input.dispose(); sfx.dispose(); minimap.attach(null);
      for (const s of storefronts.values()) s.dispose();
      for (const o of units()) o.dispose();
      lineup?.dispose(); islandCoins.dispose(); popup.dispose(); props.dispose(); avatar.dispose(); fx.dispose(); tufts.dispose(); neighbours.dispose(); factory.dispose(); ground.dispose(); sky.dispose(); kit.dispose();
      sun.shadow.map?.dispose(); renderer.dispose(); renderer.forceContextLoss?.();
      container.remove();
      if (debug && window.__world === api) delete window.__world;
    },
  };
  if (debug) {
    api.debug = {
      scene, camera, nav, layout, rig, avatar, popup, see, neighbours, storefronts, islandCoins, tufts, props, renderer, get units() { return units(); },
      setFast(on) { fastTest = !!on; }, pause(on) { paused = !!on; },
      /** Runs the game `n` steps of `ms` without drawing (tests). */
      run(ms, n = 1, each) { const out = []; for (let i = 0; i < n; i++) { clock.elapsedTime += ms / 1000; advance(ms / 1000, clock.elapsedTime); const d = started ? districtAt(avatar.position.x, avatar.position.y, layout) : null; if (d !== district) { district = d; events.onDistrictChange?.(d); } promptAt = -1e9; updatePrompt(performance.now()); if (each) out.push(each()); } return out; },
      /** How much of the hero can be seen, 0 to 1: draws the hero in one flat colour and counts, alone and with everything else. */
      seen() {
        const w = 300, h = Math.max(1, Math.round(w / camera.aspect)), out = new THREE.WebGLRenderTarget(w, h, { samples: 4 }), flat = new THREE.MeshBasicMaterial({ color: 0xff00ff, fog: false, toneMapped: false }), px = new Uint8Array(w * h * 4);
        const body = avatar.root.children[0], was = [], hidden = [], auto = renderer.shadowMap.autoUpdate;
        body.traverse((o) => { if (o.isMesh) { was.push([o, o.material]); o.material = flat; } });
        const count = () => { renderer.setRenderTarget(out); renderer.render(scene, camera); renderer.readRenderTargetPixels(out, 0, 0, w, h, px); let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 190 && px[i + 1] < 70 && px[i + 2] > 190) n++; return n; };
        renderer.shadowMap.autoUpdate = false;
        const all = count();
        for (const o of scene.children) if (o !== avatar.root && o.visible) { hidden.push(o); o.visible = false; }
        for (const o of avatar.root.children) if (o !== body && o.visible) { hidden.push(o); o.visible = false; }
        const alone = count();
        for (const o of hidden) o.visible = true;
        for (const [o, m] of was) o.material = m;
        renderer.setRenderTarget(null); renderer.shadowMap.autoUpdate = auto; out.dispose(); flat.dispose();
        return alone ? all / alone : -1;
      },
      draw, walkTo: (x, y) => walk(x, y), targetAt, teleport(x, y, h) { api.placePlayer(x, y, h); },
    };
    window.__world = api;
  }
  resize(); applyTheme(); applyTheme.done = true; applyQuality();
  rig.fitIsland(layout.bounds, ovPad);
  start();
  return api;
}
