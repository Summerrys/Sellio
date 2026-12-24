import * as THREE from 'three';
import { THEMES } from '../engine/constants';

// Sky, sun, clouds and haze, from the same two looks as Pop-up Street. The
// dome travels with the camera; haze hides the far side of the island at
// street level and lifts when the camera climbs to see it whole.
const VERT = 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }'; // as far away as can be
const FRAG = `uniform vec3 top, mid, low, horizon, bottom; uniform float uUp; varying vec3 vP;
void main(){ float h = normalize(vP).y; vec3 c;
  if (h < 0.0) c = mix(horizon, bottom, clamp(-h * 3.2, 0.0, 1.0));
  else if (h < 0.10) c = mix(horizon, low, h / 0.10);
  else if (h < 0.34) c = mix(low, mid, (h - 0.10) / 0.24);
  else c = mix(mid, top, clamp((h - 0.34) / 0.46, 0.0, 1.0));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;
const LOOK = {
  day: { below: '#a9d8ee', haze: [70, 300], cloud: 0.85 },
  dusk: { below: '#7a63a8', haze: [55, 260], cloud: 0.5 },
};

export function createSky(kit, scene) {
  const root = new THREE.Group(); root.name = 'sky'; scene.add(root);
  const u = { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, low: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, bottom: { value: new THREE.Color() }, uUp: { value: 0 } };
  const domeMat = kit.track(new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, fog: false }));
  const dome = new THREE.Mesh(kit.track(new THREE.SphereGeometry(900, 32, 18)), domeMat); dome.renderOrder = 100; /* only where nothing else is */ dome.frustumCulled = false; root.add(dome);
  const discMat = kit.track(new THREE.SpriteMaterial({ map: kit.glowTex, transparent: true, depthWrite: false, depthTest: true, fog: false }));
  const disc = new THREE.Sprite(discMat); disc.renderOrder = -90; root.add(disc);
  const cloudTex = kit.canvasTex(256, 128, (c) => {
    const blob = (x, y, r) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(0.55, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 256, 128); };
    blob(66, 80, 42); blob(122, 60, 56); blob(188, 80, 42); blob(98, 84, 42); blob(152, 82, 42);
  });
  const cloudMat = kit.track(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: false }));
  const clouds = [];
  for (let i = 0; i < 13; i++) {
    const a = i / 13 * Math.PI * 2 + (i % 3) * 0.21, up = 0.10 + ((i * 7) % 5) * 0.045, s = 150 + ((i * 5) % 4) * 45;
    const m = new THREE.Sprite(cloudMat); m.scale.set(s, s * 0.46, 1); m.renderOrder = -89;
    clouds.push({ m, a, up }); root.add(m);
  }
  const fog = new THREE.Fog(0xffffff, 70, 300); scene.fog = fog;
  let look = LOOK.day, sunDir = new THREE.Vector3(0.3, 0.3, -1);
  function setTheme(name) {
    const th = THEMES[name] || THEMES.day; look = LOOK[name] || LOOK.day;
    u.top.value.set(th.sky.top); u.mid.value.set(th.sky.mid); u.low.value.set(th.sky.low); u.horizon.value.set(th.sky.horizon); u.bottom.value.set(look.below);
    fog.color.set(th.sky.horizon);
    discMat.color.set(th.sunDisc.color); discMat.opacity = name === 'dusk' ? 0.9 : 0.7;
    cloudMat.color.set(th.cloud.color); cloudMat.opacity = look.cloud;
    sunDir = name === 'dusk' ? new THREE.Vector3(-0.72, 0.10, -0.68).normalize() : new THREE.Vector3(0.42, 0.62, -0.66).normalize();
    const s = name === 'dusk' ? 190 : 150; disc.scale.set(s, s, 1);
  }
  /** `climb` 0 at street level, 1 when the whole island is in view. */
  function update(camera, t, climb = 0) {
    root.position.copy(camera.position);
    disc.position.copy(sunDir).multiplyScalar(820); disc.visible = climb < 0.6;
    for (const c of clouds) { const a = c.a + t * 0.0016; c.m.position.set(Math.cos(a) * 800, c.up * 800, Math.sin(a) * 800); c.m.visible = climb < 0.6; }
    fog.near = look.haze[0] + climb * 1400; fog.far = look.haze[1] + climb * 3600;
  }
  setTheme('day');
  return { root, fog, setTheme, update, dispose() { root.removeFromParent(); scene.fog = null; } };
}
