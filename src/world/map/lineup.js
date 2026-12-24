import * as THREE from 'three';
import { CHARACTERS, buildCharacter } from '../engine/characters';

// A new player's first moment in Sellio World: the heroes stand together at
// the gate of Pop-up Street, waiting to be chosen. Two stand in front and the
// others on a step behind them, so every face is in the picture on a phone.
// The one you tap hops to the front.
//
// Places are metres to the right of, behind and above the front spot, as the
// camera sees them.
const STEP = 0.5;
const PLACES = [[-1.52, 1.7, 0], [1.52, 1.7, 0], [-2.36, 3.6, STEP], [-1.18, 3.6, STEP], [0, 3.6, STEP], [1.18, 3.6, STEP], [2.36, 3.6, STEP]];
const HOP = 0.46; // seconds
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);

/** Puts the heroes at (x, y), facing `heading`. */
export function createLineup(kit, scene, { x, y, heading, motion = 1 }) {
  const { G } = kit, own = [];
  const keep = (o) => { own.push(o); return o; };
  const root = new THREE.Group(); root.name = 'lineup'; root.position.set(x, 0, -y); root.rotation.y = heading; scene.add(root);

  /* the step the back row stands on */
  const step = new THREE.Group(); root.add(step);
  const wood = new THREE.Mesh(G.box, kit.std('#c08a5a')); wood.scale.set(6.3, STEP, 1.5); wood.position.set(0, STEP / 2, -3.6); wood.castShadow = wood.receiveShadow = true;
  const face = new THREE.Mesh(G.plane, keep(new THREE.MeshBasicMaterial({ map: keep(kit.untrack(kit.canvasTex(256, 16, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#fb923c'); g.addColorStop(0.55, '#e0449a'); g.addColorStop(1, '#8b2fc9'); c.fillStyle = g; c.fillRect(0, 0, w, h);
  }))) })));
  face.scale.set(6.3, 0.16, 1); face.position.set(0, STEP - 0.13, -2.84);
  step.add(wood, face);

  const blobTex = keep(kit.untrack(kit.canvasTex(64, 64, (c) => { const g = c.createRadialGradient(32, 32, 4, 32, 32, 32); g.addColorStop(0, 'rgba(40,20,50,.4)'); g.addColorStop(1, 'rgba(40,20,50,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); })));
  const blobMat = keep(new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
  const people = CHARACTERS.map((c, i) => {
    const char = buildCharacter(kit, c.id), g = new THREE.Group(), [right, back, up] = PLACES[i];
    char.group.scale.setScalar(char.scale);
    const blob = new THREE.Mesh(G.plane, blobMat); blob.rotation.x = -Math.PI / 2; blob.position.y = 0.03; blob.scale.set(1.6, 1.6, 1); blob.renderOrder = 2;
    const hit = new THREE.Mesh(G.box, kit.hitMat); hit.userData.hero = c.id; // (as big as the hero: a face behind must stay easy to tap)
    const [w, h] = c.kind === 'mochi' ? [1.6, 1.75] : [1.05, 2.35]; hit.scale.set(w, h, 0.9); hit.position.y = h / 2;
    g.add(char.group, blob, hit);
    const home = new THREE.Vector3(right, up, -back);
    g.position.copy(home); g.rotation.y = -right * 0.1; // each turns a little to the camera
    root.add(g);
    return { id: c.id, char, g, hit, home, from: home.clone(), to: home, k: 1, phase: i * 1.7, gone: false };
  });
  const front = new THREE.Vector3(0, 0, 0);
  let picked = null, leaving = -1;

  function send(p, to) { p.from.copy(p.g.position); p.to = to; p.k = 0; }
  return {
    root,
    get picked() { return picked?.id || null; },
    hits: people.map((p) => p.hit),
    /** This hero hops to the front; whoever was there goes back. */
    pick(id, { at = false } = {}) {
      const p = people.find((q) => q.id === id);
      if (!p || p === picked) return false;
      if (picked) send(picked, picked.home);
      picked = p; send(p, front); if (at) p.k = 0.999;
      return true;
    },
    /** The chosen one becomes the player; the others hop off. */
    leave() { leaving = 0; if (picked) { picked.g.visible = false; picked.gone = true; } },
    /** True once everyone has gone. */
    update(dt, t) {
      people.forEach((p, i) => {
        if (p.k < 1) {
          p.k = Math.min(1, p.k + dt / HOP);
          p.g.position.lerpVectors(p.from, p.to, ease(p.k)); p.g.position.y += Math.sin(p.k * Math.PI) * 0.8 * motion;
        }
        if (leaving >= 0 && !p.gone) {
          const k = Math.min(1, Math.max(0, (leaving - i * 0.05) / 0.34));
          p.g.position.y = p.to.y + Math.sin(k * Math.PI) * 0.9; p.g.rotation.y += dt * 14 * k; p.g.scale.setScalar(Math.max(0.01, 1 - k * k));
          if (k >= 1) { p.gone = true; p.g.visible = false; }
        }
        if (!p.gone) p.char.animate(dt, t + p.phase, p.k < 1 ? 0.5 : 0, t * 9, motion);
      });
      if (leaving < 0) return false;
      leaving += dt;
      step.position.y = -Math.min(1, Math.max(0, (leaving - 0.25) / 0.35)) * (STEP + 0.1);
      return leaving > 0.34 + people.length * 0.05 + 0.25;
    },
    dispose() { root.removeFromParent(); for (const p of people) p.char.dispose(); for (const o of own) o.dispose?.(); },
  };
}
