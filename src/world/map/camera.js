import * as THREE from 'three';

// The game's camera. It hangs on an arm behind the hero and never lets go:
// dragging turns it all the way round the hero while the hero keeps walking,
// and when the player isn't steering the view it swings round behind the
// hero by itself, so you always see where you are heading. It never dodges or
// zooms on its own: whatever stands in the way fades instead (seeThrough.js).
//
// Angles: yaw is where the camera sits round the hero (0 = south of it,
// looking north); pitch is how high it sits, in radians above the horizon.

const TAU = Math.PI * 2;
export const wrap = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const mix = (a, b, k) => a + (b - a) * k;
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

export const PITCH = { min: 0.07, max: 1.2, start: 0.35 };
export const DIST = { min: 4.5, max: 24 };
const EYE = 1.5;            // the arm is fixed at the hero's shoulders
const LOOK_HOLD = 3.5;      // seconds a view the player chose is left alone while walking on

// Critically damped spring towards an angle: starts and stops gently.
function smoothAngle(cur, target, vel, time, maxSpeed, dt) {
  const omega = 2 / time, x = omega * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = clamp(wrap(cur - target), -maxSpeed * time, maxSpeed * time);
  const goal = cur - change, temp = (vel + omega * change) * dt;
  return [goal + (change + temp) * e, (vel - omega * temp) * e];
}

export function createCameraRig({ reduceMotion = false } = {}) {
  const camera = new THREE.PerspectiveCamera(55, 1, 0.2, 4200);
  const want = { yaw: 0, pitch: PITCH.start, dist: 10 };
  const pivot = { x: 0, y: EYE, z: 0 };
  const island = { yaw: -0.32, pitch: 0.72, dist: 900, x: 0, z: 6, spin: !reduceMotion, zoom: 1 };
  let size = { w: 1, h: 1 }, fov = 55, tall = false, ahead = 0.26;
  let arm = want.dist, yawVel = 0, flick = 0;
  let auto = true, looking = false, lookedAt = -99, commandAt = -99, now = 0;
  let mode = 'island', shot = null;
  let blend = null; // { from: pose, k, time, arc }
  const offset = { x: 0, y: 0, tx: 0, ty: 0 };
  let room = 0, high = 0; // px of the picture's width and height that nothing covers (0: all of it)
  const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, dist: 1, ahead: 0, fov: 55 };

  /* ------------------------------------------------------------ the arm */
  // the further out, the more the camera looks down
  const pitchNow = () => clamp(want.pitch + 0.42 * clamp((want.dist - 12) / 12, 0, 1), PITCH.min, PITCH.max);
  // Whatever stands in the way fades, so the arm only follows the player's zoom.
  function solveArm(dt) { arm += (want.dist - arm) * damp(9, dt); }

  /* ----------------------------------------------------- following */
  function follow(dt, hero) {
    const k = damp(13, dt);
    pivot.x += (hero.x - pivot.x) * k; pivot.z += (hero.z - pivot.z) * k; pivot.y += (EYE + hero.y - pivot.y) * damp(8, dt);
    if (Math.abs(flick) > 0.02 && !looking) { want.yaw = wrap(want.yaw + flick * dt); flick *= Math.exp(-dt * 4.5); lookedAt = Math.max(lookedAt, now - 0.2); }
    // Swing round behind the hero, unless the player is looking somewhere.
    const since = now - lookedAt, behind = wrap(hero.heading + Math.PI);
    const free = auto && !looking && (since > LOOK_HOLD || (commandAt > lookedAt && since > 0.6));
    if (hero.moving && hero.steer === 'path' && free) {
      [want.yaw, yawVel] = smoothAngle(want.yaw, behind, yawVel, 0.45, 2.7, dt);
      want.yaw = wrap(want.yaw);
    } else if (hero.moving && hero.steer === 'stick' && auto && !looking && since > 0.8) {
      // steering by thumb or keys: ease round only as much as the hero turns
      const d = wrap(behind - want.yaw), rate = Math.abs(d) > 2.5 ? 0 : 1.75 * Math.sin(d) * hero.push;
      yawVel += (rate - yawVel) * damp(6, dt);
      want.yaw = wrap(want.yaw + yawVel * dt);
    } else yawVel *= Math.exp(-dt * 8);
    solveArm(dt);
  }

  /* --------------------------------------------------------- the poses */
  function chasePose(out) {
    out.x = pivot.x; out.y = pivot.y; out.z = pivot.z; out.yaw = want.yaw; out.pitch = pitchNow(); out.dist = arm; out.ahead = ahead * arm; out.fov = fov;
    return out;
  }
  function islandPose(out) {
    out.x = island.x; out.y = 0; out.z = island.z; out.yaw = island.yaw; out.pitch = island.pitch; out.dist = island.dist * island.zoom; out.ahead = 0; out.fov = tall ? 46 : 37;
    return out;
  }
  function shotPose(out) {
    Object.assign(out, { ahead: 0, fov: shot.fov || fov }, shot);
    // with a panel at the side: as far back as it takes for the shop, and the hero in front of it, to fit beside it
    if (shot.half && room) out.dist = Math.max(shot.dist, shot.half * size.h / Math.tan(out.fov * Math.PI / 360) / Math.max(200, room));
    // with one at the foot: as far back as it takes for all of it to stand above the panel
    if (shot.tall && high) out.dist = Math.max(shot.dist, shot.tall * size.h / Math.tan(out.fov * Math.PI / 360) / Math.max(140, high));
    return out;
  }
  const live = {};
  function currentPose() { return mode === 'island' ? islandPose(live) : mode === 'shot' && shot ? shotPose(live) : chasePose(live); }
  function startBlend(time) { blend = time > 0 && !reduceMotion ? { from: { ...pose }, k: 0, time } : null; }

  function update(dt, t, hero) {
    now = t;
    if (mode === 'island') { if (island.spin) island.yaw = wrap(island.yaw - dt * 0.038); if (Math.abs(flick) > 0.02) { island.yaw = wrap(island.yaw + flick * dt); flick *= Math.exp(-dt * 3); } }
    if (hero) follow(dt, hero);
    const goal = currentPose();
    if (blend) {
      blend.k = Math.min(1, blend.k + dt / blend.time);
      const a = blend.from, e = ease(blend.k);
      // Distances change by a factor of fifty between the island and the
      // street, so they blend by ratio; the target follows at the same pace,
      // which keeps the place you are flying to steady on screen.
      const d = Math.exp(mix(Math.log(a.dist), Math.log(goal.dist), e));
      const span = a.dist - goal.dist, f = Math.abs(span) > Math.max(a.dist, goal.dist) * 0.5 ? (a.dist - d) / span : e;
      pose.x = mix(a.x, goal.x, f); pose.y = mix(a.y, goal.y, f); pose.z = mix(a.z, goal.z, f);
      pose.yaw = a.yaw + wrap(goal.yaw - a.yaw) * e; pose.pitch = mix(a.pitch, goal.pitch, e);
      const over = blend.arc ? Math.sin(Math.PI * Math.min(1, blend.k)) : 0;
      pose.dist = d * (1 + (blend.arc || 0) * over); pose.pitch = Math.min(1.25, pose.pitch + 0.55 * over); pose.ahead = mix(a.ahead, goal.ahead, e); pose.fov = mix(a.fov, goal.fov, e);
      if (blend.k >= 1) blend = null;
    } else Object.assign(pose, goal);
    apply(dt);
  }
  const at = new THREE.Vector3();
  function apply(dt) {
    const cp = Math.cos(pose.pitch), sy = Math.sin(pose.yaw), cy = Math.cos(pose.yaw);
    camera.position.set(pose.x + sy * cp * pose.dist, Math.max(0.35, pose.y + Math.sin(pose.pitch) * pose.dist), pose.z + cy * cp * pose.dist);
    at.set(pose.x - sy * pose.ahead, pose.y, pose.z - cy * pose.ahead);
    camera.lookAt(at);
    const near = clamp(pose.dist * 0.02, 0.18, 30);
    // panels cover part of the picture: slide it so the subject stays in the open part
    const k = damp(7, dt); offset.x += (offset.tx - offset.x) * k; offset.y += (offset.ty - offset.y) * k;
    camera.fov = pose.fov; camera.near = near; camera.aspect = size.w / size.h;
    if (Math.abs(offset.x) > 0.4 || Math.abs(offset.y) > 0.4) camera.setViewOffset(size.w, size.h, offset.x, offset.y, size.w, size.h);
    else { if (camera.view) camera.view.enabled = false; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
  }

  function setSize(w, h) {
    size = { w: Math.max(1, w), h: Math.max(1, h) };
    const a = size.w / size.h, was = tall;
    tall = a < 0.87; fov = tall ? 66 : a < 1.3 ? 57 : 50; ahead = tall ? 0.3 : 0.24;
    if (was !== tall || !setSize.done) { want.dist = clamp(want.dist, DIST.min, DIST.max); setSize.done = true; }
  }
  /** Fits the whole island into the open part of the screen (px kept clear at the top and bottom). */
  function fitIsland(bounds, pad = { top: 0, bottom: 0 }) {
    const w = bounds.maxX - bounds.minX, d = bounds.maxY - bounds.minY, openH = Math.max(200, size.h - pad.top - pad.bottom);
    const f = (tall ? 46 : 37) * Math.PI / 180, pxPerRad = size.h / 2 / Math.tan(f / 2);
    const needW = w * (tall ? 1.04 : 1.12) * pxPerRad / size.w, needH = (d * Math.sin(island.pitch) + 70) * pxPerRad / openH;
    island.dist = Math.max(needW, needH); island.x = (bounds.minX + bounds.maxX) / 2; island.z = -(bounds.minY + bounds.maxY) / 2;
    if (mode === 'island') { offset.tx = 0; offset.ty = -(pad.top - pad.bottom) / 2; if (!fitIsland.done) { offset.x = offset.tx; offset.y = offset.ty; fitIsland.done = true; } }
  }

  return {
    camera, want, pose, pivot,
    get mode() { return mode; }, get arm() { return arm; }, get blending() { return !!blend; }, get looking() { return looking; },
    /** how far up the camera is: 0 on the street, 1 with the whole island in view */
    get climb() { return clamp((Math.log(pose.dist) - Math.log(40)) / (Math.log(300) - Math.log(40)), 0, 1); },
    update, setSize, fitIsland,
    setInset(x, y, snap = false, open = 0, over = 0) { offset.tx = x; offset.ty = y; room = open; high = over; if (snap) { offset.x = x; offset.y = y; } },
    /** Player input: radians turned and tilted. */
    look(dx, dy) {
      flick = 0;
      if (mode === 'island') { island.spin = false; island.yaw = wrap(island.yaw - dx); island.pitch = clamp(island.pitch + dy, 0.4, 1.35); return; }
      if (mode === 'shot') { if (shot.locked) return; shot.yaw = wrap(shot.yaw - dx); shot.pitch = clamp(shot.pitch + dy, 0.05, 1.1); return; }
      looking = true; lookedAt = now; yawVel = 0;
      want.yaw = wrap(want.yaw - dx); want.pitch = clamp(want.pitch + dy, PITCH.min, PITCH.max);
    },
    lookEnd(speed = 0) { if (looking) lookedAt = now; looking = false; flick = reduceMotion || mode === 'shot' ? 0 : clamp(-speed, -5, 5); },
    zoom(factor) {
      if (mode === 'island') { island.spin = false; island.zoom = clamp(island.zoom * factor, 0.35, 1.15); return; }
      if (mode === 'shot') return;
      want.dist = clamp(want.dist * factor, DIST.min, DIST.max);
    },
    setAuto(on) { auto = !!on; yawVel = 0; },
    /** The player asked the hero to go somewhere: the view may follow again. */
    command() { commandAt = now; },
    /** Straight back behind the hero, at the usual height and distance. */
    reset(heading, dist) { startBlend(0.55); want.yaw = wrap(heading + Math.PI); want.pitch = PITCH.start; if (dist) want.dist = dist; lookedAt = -99; flick = 0; yawVel = 0; },
    /** Puts the camera behind the hero at once (no travel). */
    place(hero, { yaw = null, dist = null, pitch = null } = {}) {
      pivot.x = hero.x; pivot.z = hero.z; pivot.y = EYE + hero.y; want.yaw = wrap(yaw ?? hero.heading + Math.PI);
      if (dist) want.dist = dist; if (pitch !== null) want.pitch = pitch;
      arm = want.dist; yawVel = 0; flick = 0; lookedAt = -99; solveArm(1);
    },
    toChase(time = 0.75) { if (mode === 'chase') return; if (time > 0) startBlend(time); mode = 'chase'; shot = null; },
    /** From here to wherever `go` puts the camera, up and over the rooftops. */
    fly(time, metres, go) { startBlend(time); if (blend) blend.arc = clamp(metres / 13, 2, 9); go(); },
    toShot(s, time = 0.85) { startBlend(time); mode = 'shot'; shot = { ...s }; flick = 0; looking = false; },
    toIsland(time = 1.9) { if (mode === 'island') return; startBlend(time); mode = 'island'; shot = null; island.spin = !reduceMotion; island.zoom = 1; island.yaw = wrap(want.yaw); flick = 0; },
  };
}
