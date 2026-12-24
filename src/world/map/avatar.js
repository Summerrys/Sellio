import * as THREE from 'three';
import { buildCharacter, characterOf, DEFAULT_CHARACTER } from '../engine/characters';
import { wrap } from './camera';

const TAU = Math.PI * 2;
export const lerpAngle = (a, b, t) => a + wrap(b - a) * t;

export const STREET_SPEED = 6.0; // m/s where the coins are (the server's rules allow up to 7)
export const OPEN_SPEED = 9.2;   // m/s everywhere else on the island
const STROLL = 2.4;              // a light push on the stick
const GAIN = 26;                 // m/s² when setting off and stopping

/**
 * The player's hero: walks where the stick or the keys point (relative to the
 * view) or along a path to a tapped place, with a soft shadow, a ring at its
 * feet, a pointer to the nearest coin, a pin that keeps the hero findable
 * when the whole island is in view, and the Sellio Hop. Positions are map
 * metres (x east, y north).
 */
export function createAvatar(kit, scene, { motion = 1, nav, isStreet, character = DEFAULT_CHARACTER }) {
  const { G } = kit;
  const own = [];
  const keep = (o) => { own.push(o); return o; };
  const tex = (...a) => keep(kit.untrack(kit.canvasTex(...a)));
  const root = new THREE.Group(); root.name = 'mochi'; scene.add(root);
  const body = new THREE.Group(); root.add(body);
  let char = null, charId = null, pop = 0;
  function setCharacter(id, { celebrate = false } = {}) {
    const next = characterOf(id).id;
    if (next === charId) return;
    if (char) { body.remove(char.group); char.dispose(); }
    char = buildCharacter(kit, next); charId = next;
    char.group.scale.setScalar(char.scale);
    body.add(char.group);
    paintPin();
    if (celebrate) pop = 1;
  }

  const shadowTex = tex(64, 64, (c) => { const g = c.createRadialGradient(32, 32, 4, 32, 32, 32); g.addColorStop(0, 'rgba(40,20,50,.42)'); g.addColorStop(1, 'rgba(40,20,50,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); });
  const shadow = new THREE.Mesh(G.plane, keep(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.035; shadow.scale.set(1.9, 1.9, 1); shadow.renderOrder = 2; root.add(shadow);
  const ringMat = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }));
  const ring = new THREE.Mesh(keep(new THREE.RingGeometry(0.8, 0.94, 40)), ringMat);
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; ring.renderOrder = 2; root.add(ring);

  // pointer to the nearest coin
  const arrowShape = new THREE.Shape(); arrowShape.moveTo(0, 0.34); arrowShape.lineTo(0.2, 0); arrowShape.lineTo(0.08, 0.04); arrowShape.lineTo(0, -0.02); arrowShape.lineTo(-0.08, 0.04); arrowShape.lineTo(-0.2, 0); arrowShape.closePath();
  const arrowMat = keep(new THREE.MeshBasicMaterial({ color: 0xffc23d, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  const arrowGeo = keep(new THREE.ShapeGeometry(arrowShape)); arrowGeo.rotateX(Math.PI / 2);
  const arrow = new THREE.Mesh(arrowGeo, arrowMat); arrow.position.y = 0.05; arrow.renderOrder = 2; root.add(arrow);

  // the pin above the hero when the camera is far away (kept a steady size on screen)
  const pinCanvas = document.createElement('canvas'); pinCanvas.width = 128; pinCanvas.height = 160;
  const pinTex = keep(new THREE.CanvasTexture(pinCanvas)); pinTex.colorSpace = THREE.SRGBColorSpace;
  function paintPin() {
    const c = pinCanvas.getContext('2d'), who = characterOf(charId);
    c.clearRect(0, 0, 128, 160);
    const g = c.createLinearGradient(0, 0, 128, 128); g.addColorStop(0, '#fb923c'); g.addColorStop(0.55, '#e0449a'); g.addColorStop(1, '#8b2fc9');
    c.fillStyle = g; c.beginPath(); c.arc(64, 60, 56, Math.PI * 0.82, Math.PI * 2.18); c.lineTo(64, 156); c.closePath(); c.fill();
    c.fillStyle = who.skin || '#fff8f2'; c.beginPath(); c.ellipse(64, 64, 38, who.kind === 'mochi' ? 33 : 38, 0, 0, TAU); c.fill();
    c.fillStyle = '#20142b'; for (const x of [50, 78]) { c.beginPath(); c.ellipse(x, 62, 5, 6.5, 0, 0, TAU); c.fill(); }
    if (who.kind === 'mochi') { c.fillStyle = '#ff9ec4'; for (const x of [40, 88]) { c.beginPath(); c.ellipse(x, 72, 6, 3.5, 0, 0, TAU); c.fill(); } }
    c.strokeStyle = '#20142b'; c.lineWidth = 3; c.beginPath(); c.arc(64, 70, 6, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
    if (who.kind === 'mochi') { c.fillStyle = '#4caf6e'; c.beginPath(); c.ellipse(56, 30, 10, 4, -0.5, 0, TAU); c.fill(); c.beginPath(); c.ellipse(72, 30, 10, 4, 0.5, 0, TAU); c.fill(); }
    pinTex.needsUpdate = true;
  }
  const pinMat = keep(new THREE.SpriteMaterial({ map: pinTex, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
  const pin = new THREE.Sprite(pinMat); pin.center.set(0.5, 0); pin.renderOrder = 20; root.add(pin);
  setCharacter(character);

  const state = {
    x: 0, y: 0, heading: Math.PI, path: [], goal: null, stick: { x: 0, y: 0 }, turnRound: null, steer: null, push: 0,
    moving: false, face: null, phase: 0, stride: 0, hop: null, hidden: false, speed: 0,
  };
  const position = { x: 0, y: 0 };
  let canTurnRound = true; // only while the camera follows by itself

  function place(x, y, heading = state.heading) {
    const p = nav.walkable(x, y) ? [x, y] : nav.nearestWalkable(x, y) || [x, y];
    state.x = p[0]; state.y = p[1]; state.heading = heading; state.path = []; state.goal = null; state.speed = 0; state.turnRound = null; state.face = null;
    sync();
  }
  function sync() { position.x = state.x; position.y = state.y; root.position.set(state.x, 0, -state.y); body.rotation.y = state.heading; }

  /** Walks to a point; returns the end point (snapped to walkable ground) or null. */
  function walkTo(x, y) {
    const path = nav.findPath(state.x, state.y, x, y);
    if (!path || !path.length) return null;
    if (state.steer !== 'path') state.speed *= 0.7;
    state.path = path; state.goal = path[path.length - 1];
    return state.goal;
  }
  function stop() { state.path = []; state.goal = null; }
  const remaining = () => {
    let d = 0, px = state.x, py = state.y;
    for (const [x, y] of state.path) { d += Math.hypot(x - px, y - py); px = x; py = y; }
    return d;
  };

  /* the Sellio Hop: shrink into the pad, then pop out somewhere else */
  function hop(to, onMid, pause = 0.35) {
    state.hop = { t: 0, to, onMid, fired: false, pause };
    stop();
  }

  // Which way (map x, y) the stick points, seen from the camera. Pulling the
  // stick back turns the hero round and keeps walking that way while the
  // camera comes round behind: otherwise "back" would turn with the camera
  // and the hero would spin on the spot.
  function stickDirection(sx, sy, yaw) {
    const ang = Math.atan2(sx, sy), l = Math.hypot(sx, sy) || 1; // 0 ahead, clockwise
    const fx = -Math.sin(yaw), fy = Math.cos(yaw);
    const ahead = [(fx * sy + fy * sx) / l, (fy * sy - fx * sx) / l];
    if (state.turnRound && Math.abs(wrap(ang - state.turnRound.ang)) > 0.65) state.turnRound = null;
    if (canTurnRound && !state.turnRound && Math.abs(ang) > 2.3 && l > 0.45) state.turnRound = { ang, dir: ahead };
    if (!state.turnRound) return ahead;
    const d = wrap(ang - state.turnRound.ang), [x, y] = state.turnRound.dir, c = Math.cos(d), s = Math.sin(d);
    return [x * c + y * s, y * c - x * s];
  }
  // One step; meeting a wall at an angle slides along it.
  function step(dx, dy) {
    const l = Math.hypot(dx, dy); if (l < 1e-6) return 0;
    if (nav.walkable(state.x + dx, state.y + dy)) { state.x += dx; state.y += dy; return 1; }
    for (const a of [0.35, 0.7, 1.05, 1.35]) for (const s of [1, -1]) {
      const c = Math.cos(a * s), n = Math.sin(a * s), x = dx * c - dy * n, y = dx * n + dy * c, k = Math.cos(a) * 0.9 + 0.1;
      // (look a little ahead, so the hero follows the wall instead of nudging in and out of it)
      if (nav.walkable(state.x + x * k, state.y + y * k) && nav.walkable(state.x + x / l * 0.35, state.y + y / l * 0.35)) { state.x += x * k; state.y += y * k; return k; }
    }
    return 0;
  }

  // Moves the hero. Returns 'arrived' on the frame a walk ends.
  function update(dt, t, { camera, nearestCoin, cameraYaw = 0 } = {}) {
    let event = null;
    if (state.hop) {
      const h = state.hop; h.t += dt;
      const k = h.t / 0.45;
      if (k < 1) { body.scale.setScalar(Math.max(0.01, 1 - k)); body.rotation.y += dt * 18; body.position.y = Math.sin(k * Math.PI) * 0.6; }
      else if (!h.fired) { h.fired = true; place(h.to.x, h.to.y, h.to.heading ?? state.heading); h.onMid?.(); }
      else {
        const k2 = Math.min(1, (h.t - 0.45 - h.pause) / 0.4);
        const s = k2 <= 0 ? 0.01 : 1 + Math.sin(k2 * Math.PI) * 0.25 * (1 - k2);
        body.scale.setScalar(Math.max(0.01, k2 <= 0 ? 0.01 : s * Math.min(1, k2 * 1.6)));
        body.position.y = k2 > 0 ? Math.sin(k2 * Math.PI) * 0.8 : 0;
        if (k2 >= 1) { state.hop = null; body.scale.setScalar(1); body.position.y = 0; event = 'hopped'; }
      }
    }
    const onStreet = isStreet(state.x, state.y), top = onStreet ? STREET_SPEED : OPEN_SPEED;
    const push = Math.min(1, Math.hypot(state.stick.x, state.stick.y));
    let dirX = 0, dirY = 0, goal = 0;
    state.steer = null; state.push = 0;
    if (!state.hop && push > 0.12) {
      [dirX, dirY] = stickDirection(state.stick.x, state.stick.y, cameraYaw);
      goal = push > 0.85 ? top : STROLL + (top * 0.8 - STROLL) * Math.max(0, (push - 0.2) / 0.65);
      state.steer = state.turnRound ? 'path' : 'stick'; state.push = push;
      state.path = []; state.goal = null;
    } else {
      state.turnRound = null;
      if (!state.hop && state.path.length) {
        // pass a corner a little early, so the walk is one smooth line
        while (state.path.length > 1 && Math.hypot(state.path[0][0] - state.x, state.path[0][1] - state.y) < 0.55) state.path.shift();
        const [tx, ty] = state.path[0], dx = tx - state.x, dy = ty - state.y, d = Math.hypot(dx, dy);
        if (d < 0.08) { state.path = []; state.goal = null; event = 'arrived'; }
        else { dirX = dx / d; dirY = dy / d; const left = remaining(); goal = Math.min(top, Math.sqrt(2 * GAIN * 0.55 * left) + 0.4, left / Math.max(dt, 1e-4)); state.steer = 'path'; }
      }
    }
    state.speed += Math.max(-GAIN * 1.4 * dt, Math.min(GAIN * dt, goal - state.speed));
    if (goal === 0 && state.speed < 0.2) state.speed = 0;
    state.moving = goal > 0;
    if (state.moving) state.face = null;
    else if (state.face !== null) { state.heading = lerpAngle(state.heading, state.face, 1 - Math.exp(-dt * 7)); if (Math.abs(wrap(state.face - state.heading)) < 0.01) state.face = null; }
    if (state.moving) {
      const d = state.speed * dt, k = step(dirX * d, dirY * d);
      if (k === 0) { state.speed = Math.min(state.speed, 1.2); if (state.steer === 'path') { state.path = []; event = 'arrived'; } }
      state.heading = lerpAngle(state.heading, Math.atan2(dirX, -dirY), 1 - Math.exp(-dt * 11));
    }
    const pace = state.moving ? Math.max(0.35, state.speed / STREET_SPEED) : 0;
    state.stride += (pace - state.stride) * Math.min(1, dt * 11);
    state.phase += dt * (6.5 + 6.2 * Math.min(1.45, pace));
    sync();
    char.animate(dt, t, state.stride, state.phase, motion);
    // a little jump when the player picks a new hero
    if (pop > 0) { pop = Math.max(0, pop - dt * 2.6); if (!state.hop) body.position.y = Math.sin((1 - pop) * Math.PI) * 0.4 * motion; }
    ring.scale.setScalar(1 + Math.sin(t * 3) * 0.08 * motion);
    ringMat.opacity = state.hop ? 0 : 0.5;
    shadow.scale.setScalar(1.7 * (state.hop ? body.scale.x : 1));

    // the coin pointer
    let arrowTarget = 0;
    if (nearestCoin && nearestCoin.dist > 6 && onStreet) {
      arrowTarget = 0.9;
      const a = Math.atan2(nearestCoin.x - state.x, -(nearestCoin.y - state.y));
      arrow.rotation.y = a; arrow.position.set(Math.sin(a) * 1.15, 0.05, Math.cos(a) * 1.15);
      arrow.scale.setScalar(1 + Math.sin(t * 4) * 0.08 * motion);
    }
    arrowMat.opacity += (arrowTarget - arrowMat.opacity) * Math.min(1, dt * 4);
    arrow.visible = arrowMat.opacity > 0.02;

    // the pin: fades in as the camera pulls away
    if (camera) {
      const d = camera.position.distanceTo(root.position);
      const show = state.hidden ? 0 : Math.max(0, Math.min(1, (d - 70) / 60));
      pinMat.opacity += (show - pinMat.opacity) * Math.min(1, dt * 6);
      pin.visible = pinMat.opacity > 0.02;
      const s = d * 0.05;
      pin.scale.set(s * 0.8, s, 1); pin.position.y = 1.4 + s * 0.12 + Math.sin(t * 2.4) * s * 0.04 * motion;
    }
    return event;
  }

  function dispose() { root.removeFromParent(); char.dispose(); for (const o of own) o.dispose?.(); }
  return {
    root, position, state, place, walkTo, stop, hop, update, dispose, remaining,
    get moving() { return state.moving; },
    get busy() { return !!state.hop; },
    /** Stick or keys: x to the right, y away from the camera, each -1 to 1. */
    setStick(x, y) { state.stick.x = x; state.stick.y = y; },
    /** Turns to look that way without walking. */
    face(heading) { state.face = heading; },
    setTurnRound(on) { canTurnRound = !!on; state.turnRound = null; },
    setHidden(on) { state.hidden = !!on; root.visible = !on; },
    setCharacter,
    get character() { return charId; },
  };
}
