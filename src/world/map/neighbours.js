import * as THREE from 'three';
import { matte } from '../engine/kit';
import { wrap } from './camera';
import { STREET_X } from './layout';

// Little mochis that live on the island: they stroll between the stalls, stop
// to look, and turn to say hello when you come close. Company for quiet
// streets, not players: they have no names and never touch the coins. All of
// them are one instanced mesh.
const TINTS = ['#ffffff', '#ffe9f3', '#fff1d9', '#e9f7ee', '#efe8ff'];

export function createNeighbours(kit, scene, { nav, layout, see, motion = 1 }) {
  const { T, S, RZ, mm, mergeParts } = kit;
  const ball = new THREE.SphereGeometry(1, 14, 10), bead = new THREE.SphereGeometry(1, 7, 5);
  const geo = mergeParts([
    [ball, mm(T(0, 0.52, 0), S(0.56, 0.5, 0.52)), '#fff8f2'],
    ...[-1, 1].flatMap((s) => [
      [bead, mm(T(s * 0.16, 0.62, 0.46), S(0.055, 0.07, 0.035)), '#20142b'],
      [bead, mm(T(s * 0.29, 0.5, 0.39), S(0.09, 0.05, 0.03)), '#ff9ec4'],
      [bead, mm(T(s * 0.18, 0.07, 0.08), S(0.12, 0.07, 0.15)), '#f3d9cf'],
      [bead, mm(T(s * 0.1, 1.13, 0), RZ(s * 0.4), S(0.11, 0.035, 0.06)), '#4caf6e'],
    ]),
    [bead, mm(T(0, 0.51, 0.5), S(0.045, 0.018, 0.02)), '#20142b'],
    [bead, mm(T(0, 1.05, 0), S(0.02, 0.08, 0.02)), '#4caf6e'],
  ]);
  ball.dispose(); bead.dispose();
  const mat = matte({ vertexColors: true }); see?.patch(mat);

  // where each one likes to be: [x, y, how far it wanders]
  const s = layout.street, mid = (s.fromY + s.toY) / 2, half = (s.fromY - s.toY) / 2 - 8;
  const homes = [
    ...Array.from({ length: 6 }, (_, i) => ({ pick: (r) => [STREET_X + (r() - 0.5) * 6.4, mid + (r() * 2 - 1) * half], at: [STREET_X + ((i % 3) - 1) * 2.2, s.fromY - 10 - i * 8] })),
    { pick: (r) => { const a = r() * 6.28, d = 11 + r() * 15; return [Math.cos(a) * d, Math.sin(a) * d]; }, at: [12, 12] },
    { pick: (r) => { const a = r() * 6.28, d = 11 + r() * 15; return [Math.cos(a) * d, Math.sin(a) * d]; }, at: [-15, -6] },
    { pick: (r) => [-48 - r() * 46, -80 + (r() - 0.5) * 11], at: [-60, -82] },
    { pick: (r) => { const a = r() * 6.28, d = 7 + r() * 9; return [layout.makan.x + Math.cos(a) * d, layout.makan.y + Math.sin(a) * d]; }, at: [layout.makan.x + 8, layout.makan.y + 3] },
  ];
  const mesh = new THREE.InstancedMesh(geo, mat, homes.length);
  mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = false; mesh.name = 'neighbours'; scene.add(mesh);
  const c = new THREE.Color();
  const them = homes.map((h, i) => {
    mesh.setColorAt(i, c.set(TINTS[i % TINTS.length]));
    const p = nav.nearestWalkable(h.at[0], h.at[1]) || h.at;
    return { ...h, x: p[0], y: p[1], heading: i * 1.7, path: [], wait: 1 + i * 0.7, phase: i, speed: 1.1 + (i % 4) * 0.18, size: 0.62 + (i % 3) * 0.07, joy: 0 };
  });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
  let on = true;

  function update(dt, t, hero, camera) {
    if (!on) return;
    for (let i = 0; i < them.length; i++) {
      const n = them[i], dx = hero.x - n.x, dy = hero.y - n.y, d = Math.hypot(dx, dy);
      if (Math.hypot(camera.position.x - n.x, camera.position.z + n.y) < 90) {
        let going = false;
        if (d < 2.3) { // hello
          if (d < 0.95) { const k = (0.95 - d) * 4 * dt / Math.max(d, 0.05), x = n.x - dx * k, y = n.y - dy * k; if (nav.walkable(x, y)) { n.x = x; n.y = y; } }
          n.heading += wrap(Math.atan2(dx, -dy) - n.heading) * Math.min(1, dt * 7);
          n.joy = Math.min(1, n.joy + dt * 4); n.wait = Math.max(n.wait, 0.8);
        } else {
          n.joy = Math.max(0, n.joy - dt * 3);
          if (n.wait > 0) n.wait -= dt;
          else if (!n.path.length) { const [x, y] = n.pick(Math.random); if (nav.walkable(x, y)) n.path = nav.findPath(n.x, n.y, x, y, 3000) || []; if (!n.path.length) n.wait = 0.5; }
          else {
            const [x, y] = n.path[0], ax = x - n.x, ay = y - n.y, l = Math.hypot(ax, ay);
            if (l < 0.12) { n.path.shift(); if (!n.path.length) n.wait = 1.5 + Math.random() * 4; }
            else { const k = Math.min(l, n.speed * dt) / l; n.x += ax * k; n.y += ay * k; n.heading += wrap(Math.atan2(ax, -ay) - n.heading) * Math.min(1, dt * 6); going = true; }
          }
        }
        n.phase += dt * (going ? 7.5 : 5);
      }
      const hop = (n.path.length && n.wait <= 0 && !n.joy ? Math.abs(Math.sin(n.phase)) * 0.16 : 0) + n.joy * Math.abs(Math.sin(n.phase * 1.2)) * 0.28 * motion;
      const squash = 1 + (hop ? (hop - 0.08) * 0.5 : Math.sin(t * 2.2 + i) * 0.02 * motion);
      e.set(0, n.heading, 0); q.setFromEuler(e); pos.set(n.x, hop, -n.y); sc.set(n.size / Math.sqrt(squash), n.size * squash, n.size / Math.sqrt(squash));
      mesh.setMatrixAt(i, m.compose(pos, q, sc));
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, them, update, setOn(v) { on = v; mesh.visible = v; }, dispose() { mesh.removeFromParent(); mesh.dispose(); geo.dispose(); mat.dispose(); } };
}
