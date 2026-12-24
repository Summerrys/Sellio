import * as THREE from 'three';

// Nothing ever hides the hero, and the camera never has to dodge. Three ways,
// all done in the shader so they work on merged and shared scenery:
//  - trees, lamps and other small things open up along the line from the
//    camera to the hero, and right in front of the lens;
//  - a shop, stall or block standing in that line fades out as a whole
//    (`cuts`: up to six at a time, found by where their pieces stand);
//  - big merged buildings go by where a wall stands (`boxes`): a block fades
//    as a whole, a row of houses opens like a window where the camera looks
//    through it.
const MOST = 6, BOXES = 4;

export function createSeeThrough() {
  const hero = { value: new THREE.Vector3() }, on = { value: 0 }, near = { value: 2.6 }, cuts = { value: Array.from({ length: MOST }, () => new THREE.Vector4(0, 0, 0, 0)) }, boxes = { value: Array.from({ length: BOXES }, () => new THREE.Vector4(0, 0, 0, 0)) }, boxK = { value: Array.from({ length: BOXES }, () => new THREE.Vector2(0, 0.01)) };
  const done = new WeakSet();
  function patch(mat) {
    if (!mat || done.has(mat) || mat.isShaderMaterial || mat.isSpriteMaterial || mat.isPointsMaterial) return;
    done.add(mat);
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uHero = hero; sh.uniforms.uSee = on; sh.uniforms.uNear = near; sh.uniforms.uCut = cuts; sh.uniforms.uBox = boxes; sh.uniforms.uBoxK = boxK;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\nuniform vec4 uCut[${MOST}]; varying vec3 vSeeW; varying float vCut;`)
        .replace('#include <project_vertex>', `#include <project_vertex>
#ifdef USE_INSTANCING
vSeeW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
vSeeW = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif
vCut = 0.0;
for (int i = 0; i < ${MOST}; i++) { vec2 d = abs(modelMatrix[3].xz - uCut[i].xy); if (max(d.x, d.y) < uCut[i].z) vCut = max(vCut, uCut[i].w); }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform vec3 uHero; uniform float uSee, uNear; uniform vec4 uBox[${BOXES}]; uniform vec2 uBoxK[${BOXES}]; varying vec3 vSeeW; varying float vCut;
float seeDither(vec2 p) { // ordered 4x4
  vec2 a = floor(mod(p, 2.0)), b = floor(mod(p * 0.5, 2.0));
  return (4.0 * mod(a.x * 2.0 + a.y * 3.0, 4.0) + mod(b.x * 2.0 + b.y * 3.0, 4.0) + 0.5) / 16.0;
}`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (uSee > 0.0) {
  vec3 ray = uHero - cameraPosition; float len = length(ray); vec3 dir = ray / len, p = vSeeW - cameraPosition;
  float along = dot(p, dir), off = length(p - dir * along) / (0.4 + 0.6 * clamp(along / len, 0.0, 1.0));
  float k = (1.0 - smoothstep(len - 1.1, len - 0.45, along)) * (1.0 - smoothstep(1.1, 2.1, off));
  k = max(max(k, 1.0 - smoothstep(uNear * 0.6, uNear, length(p))), vCut);
  for (int i = 0; i < ${BOXES}; i++) if (abs(vSeeW.x - uBox[i].x) < uBox[i].z) k = max(k, uBoxK[i].x * (1.0 - smoothstep(uBox[i].w, uBox[i].w + uBoxK[i].y, abs(vSeeW.z - uBox[i].y))));
  if (k * uSee > seeDither(gl_FragCoord.xy)) discard;
}`);
    };
    mat.customProgramCacheKey = () => 'see-through';
    mat.needsUpdate = true;
  }
  const patchTree = (root) => root.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(patch); });
  /** `list`: { x, z, half, k } of what is fading, most faded first. */
  function setCuts(list) {
    for (let i = 0; i < MOST; i++) { const c = list[i]; if (c) cuts.value[i].set(c.x, c.z, c.half, c.k); else cuts.value[i].w = 0; }
  }
  /** `list`: { x, z, hx, hz, k, soft }: boxes whose walls fade, `soft` metres wide at their ends along z. */
  function setBoxes(list) {
    for (let i = 0; i < BOXES; i++) { const c = list[i]; if (c && c.k) { boxes.value[i].set(c.x, c.z, c.hx, c.hz); boxK.value[i].set(c.k, c.soft); } else boxK.value[i].x = 0; }
  }
  /** `near`: how close to the lens things are left out, in metres. */
  return { patch, patchTree, setCuts, setBoxes, hero, on, near };
}

// Whether the line from (ax, ah, ay) to (bx, bh, by) passes through a box
// { x0, x1, y0, y1, h0, h1 } widened by `pad`; returns where it enters and
// leaves (0 to 1 along the line), or null.
export function crosses(s, ax, ay, ah, bx, by, bh, pad = 0) {
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[ax, bx - ax, s.x0 - pad, s.x1 + pad], [ay, by - ay, s.y0 - pad, s.y1 + pad], [ah, bh - ah, s.h0 - pad, s.h1 + pad]]) {
    if (Math.abs(d) < 1e-7) { if (p < lo || p > hi) return null; continue; }
    let a = (lo - p) / d, b = (hi - p) / d; if (a > b) { const c = a; a = b; b = c; }
    if (a > t0) t0 = a; if (b < t1) t1 = b;
    if (t0 > t1) return null;
  }
  return [t0, t1];
}
