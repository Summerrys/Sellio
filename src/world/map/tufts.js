import * as THREE from 'three';

// Grass and wild flowers round the hero. One fixed set of blades is moved to
// wherever the hero is, so lawns look alive and you can feel your speed, at
// the cost of two draw calls. Every blade has its own place on the island,
// worked out from its coordinates, so nothing shifts as you walk.
const REACH = 27, STEP = 1.45;
const hash = (i, j, k) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 2147483647 ^ 0x5bd1e995); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const PETALS = ['#ffffff', '#ffd45e', '#ff9cc8', '#c9a2ff', '#ffb072'];

export function createTufts(kit, scene, { groundAt, clear, motion = 1 }) {
  const blades = new THREE.BufferGeometry();
  {
    const pos = [], col = [], low = new THREE.Color('#86c06a'), tip = new THREE.Color('#c6e9a6');
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * Math.PI * 2 + 0.3, r = 0.05 + (k % 3) * 0.05, h = 0.2 + (k % 3) * 0.07, lean = 0.10 + (k % 2) * 0.06;
      const x = Math.cos(a) * r, z = Math.sin(a) * r, wx = -Math.sin(a) * 0.035, wz = Math.cos(a) * 0.035;
      pos.push(x - wx, 0, z - wz, x + wx, 0, z + wz, x + Math.cos(a) * lean, h, z + Math.sin(a) * lean);
      for (const c of [low, low, tip]) col.push(c.r, c.g, c.b);
    }
    blades.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); blades.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }
  const flower = new THREE.BufferGeometry();
  {
    const pos = [], col = [], stem = new THREE.Color('#7fb868'), white = new THREE.Color('#ffffff'), eye = new THREE.Color('#f6b52c');
    pos.push(-0.012, 0, 0, 0.012, 0, 0, 0, 0.27, 0); for (let i = 0; i < 3; i++) col.push(stem.r, stem.g, stem.b);
    for (let k = 0; k < 5; k++) { const a = k / 5 * 6.2832, b = a + 0.95; pos.push(0, 0.27, 0, Math.cos(b) * 0.085, 0.29, Math.sin(b) * 0.085, Math.cos(a) * 0.085, 0.29, Math.sin(a) * 0.085); for (const c of [eye, white, white]) col.push(c.r, c.g, c.b); }
    flower.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); flower.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }
  const time = { value: 0 };
  const make = () => {
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.x += sin(uTime * 1.9 + instanceMatrix[3].x * 0.8 + instanceMatrix[3].z * 0.5) * 0.16 * position.y;');
    };
    return m;
  };
  const bladeMat = make(), flowerMat = make();
  const side = Math.ceil(REACH / STEP) * 2 + 1, most = side * side;
  const grass = new THREE.InstancedMesh(blades, bladeMat, most), wild = new THREE.InstancedMesh(flower, flowerMat, Math.ceil(most / 5));
  for (const m of [grass, wild]) { m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); }
  wild.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.ceil(most / 5) * 3), 3);
  const petals = PETALS.map((c) => new THREE.Color(c));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let cx = 1e9, cy = 1e9, on = true;
  function lay(x, y) {
    cx = x; cy = y;
    const i0 = Math.round(x / STEP), j0 = Math.round(y / STEP), n = (side - 1) / 2;
    let a = 0, b = 0;
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
      const gi = i0 + i, gj = j0 + j;
      const patch = hash(Math.floor(gi / 5), Math.floor(gj / 5), 7);
      const r1 = hash(gi, gj, 1); if (r1 > 0.28 + patch * 0.66) continue;
      const wx = (gi + (hash(gi, gj, 2) - 0.5) * 0.95) * STEP, wy = (gj + (hash(gi, gj, 3) - 0.5) * 0.95) * STEP;
      const d = Math.hypot(wx - x, wy - y); if (d > REACH) continue;
      if (groundAt(wx, wy) !== 1 || !clear(wx, wy)) continue;
      const k = Math.min(1, (REACH - d) / 7) * (0.75 + hash(gi, gj, 4) * 0.7);
      q.setFromAxisAngle(up, r1 * 40); p.set(wx, 0, -wy); s.set(k, k, k); m4.compose(p, q, s);
      if (hash(gi, gj, 5) < 0.05 + patch * 0.13 && b < wild.instanceMatrix.count) { wild.setMatrixAt(b, m4); wild.setColorAt(b, petals[Math.floor(hash(gi >> 2, gj >> 2, 6) * petals.length)]); b++; }
      else { grass.setMatrixAt(a++, m4); }
    }
    grass.count = a; wild.count = b;
    grass.instanceMatrix.needsUpdate = wild.instanceMatrix.needsUpdate = true; if (wild.instanceColor) wild.instanceColor.needsUpdate = true;
  }
  return {
    update(t, x, y, climb) {
      const show = on && climb < 0.35;
      grass.visible = wild.visible = show;
      if (!show) return;
      time.value = motion ? t : 0;
      if (Math.hypot(x - cx, y - cy) > 2.2) lay(x, y);
    },
    setTheme(name) { bladeMat.color.set(name === 'dusk' ? '#a8a08c' : '#ffffff'); flowerMat.color.set(name === 'dusk' ? '#cfaeb4' : '#ffffff'); },
    setOn(v) { on = v; },
    get count() { return grass.count + wild.count; },
    dispose() { for (const m of [grass, wild]) { m.removeFromParent(); m.dispose(); } blades.dispose(); flower.dispose(); bladeMat.dispose(); flowerMat.dispose(); },
  };
}
