import * as THREE from 'three';

// Nothing ever hides the hero, and the camera never has to dodge. All of it is done in the shader, so it works on
// merged and shared scenery:
//  - whatever stands on the line from the camera to the hero opens up round the hero, a window no bigger than it has
//    to be, so that a shop you walk behind is still there; and so does what is right in front of the lens;
//  - a shop the camera looks through from inside or behind, and a stall that stands by the camera, not by the hero,
//    go as a whole (`cuts`: up to six at a time, found by where their pieces stand): they would fill the picture;
//  - big merged buildings go by where a wall stands (`boxes`): a block goes as a whole, a row of houses opens like a
//    window where the camera looks through it.
// How see-through a pixel is, is settled between the samples it is smoothed with (`smooth`: there are some), so
// edges are soft; without them it is a fine grain.
const MOST = 6, BOXES = 4;
// The window over the hero, in metres where the hero stands (it narrows towards the lens): half as wide, half as
// high, how soft its edge is, and how far in front of the hero things still open.
const WINDOW = { across: 0.9, up: 1.42, soft: 1.14, before: 0.9 };

export function createSeeThrough({ smooth = false } = {}) {
  const hero = { value: new THREE.Vector3() }, on = { value: 0 }, near = { value: 2.6 }, cuts = { value: Array.from({ length: MOST }, () => new THREE.Vector4(0, 0, 0, 0)) }, boxes = { value: Array.from({ length: BOXES }, () => new THREE.Vector4(0, 0, 0, 0)) }, boxK = { value: Array.from({ length: BOXES }, () => new THREE.Vector2(0, 0.01)) };
  const done = new WeakSet();
  function patch(mat) {
    if (!mat || done.has(mat) || mat.isShaderMaterial || mat.isSpriteMaterial || mat.isPointsMaterial) return;
    done.add(mat);
    const blended = mat.transparent, covers = smooth && !blended, small = !!mat.userData.small; // (small: bulbs on a string, which get smaller towards the lens and are gone before they are in the way)
    if (covers) mat.alphaToCoverage = true;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uHero = hero; sh.uniforms.uSee = on; sh.uniforms.uNear = near; sh.uniforms.uCut = cuts; sh.uniforms.uBox = boxes; sh.uniforms.uBoxK = boxK;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\nuniform vec4 uCut[${MOST}]; ${small ? 'uniform float uNear;' : ''} varying vec3 vSeeW; varying float vCut;`)
        .replace('#include <project_vertex>', `${small ? 'transformed *= smoothstep(uNear * 0.95, uNear * 1.3, distance(cameraPosition, (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz));' : ''}
#include <project_vertex>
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
float seeGone() { // 0: all there, 1: gone
  vec3 ray = uHero - cameraPosition; float len = length(ray); vec3 dir = ray / len, p = vSeeW - cameraPosition;
  float along = dot(p, dir); vec3 off = p - dir * along;
  float r = length(vec2(length(off.xz) / ${WINDOW.across.toFixed(2)}, off.y / ${WINDOW.up.toFixed(2)})) / (0.4 + 0.6 * clamp(along / len, 0.0, 1.0));
  float k = (1.0 - smoothstep(len - ${WINDOW.before.toFixed(2)}, len - ${(WINDOW.before - 0.45).toFixed(2)}, along)) * (1.0 - smoothstep(1.0, ${WINDOW.soft.toFixed(2)}, r));
  k = max(max(k, 1.0 - smoothstep(uNear * 0.6, uNear, length(p))), vCut);
  for (int i = 0; i < ${BOXES}; i++) if (abs(vSeeW.x - uBox[i].x) < uBox[i].z) k = max(k, uBoxK[i].x * (1.0 - smoothstep(uBox[i].w, uBox[i].w + uBoxK[i].y, abs(vSeeW.z - uBox[i].y))));
  return k * uSee;
}
float seeGrain() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
float gone = seeGone();
if (gone > ${covers || blended ? '0.985' : 'seeGrain() * 0.98 + 0.01'}) discard;`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
${covers ? 'gl_FragColor.a = gone > 0.004 ? clamp(1.0 - gone + (seeGrain() - 0.5) * 0.22, 0.0, 1.0) * gl_FragColor.a : gl_FragColor.a;' : blended ? 'gl_FragColor.a *= 1.0 - gone;' : ''}`);
    };
    mat.customProgramCacheKey = () => `see-through ${covers ? 'covers' : blended ? 'blends' : 'grain'}${small ? ' small' : ''}`;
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
  /** Whether something that stands at `point` is open there, for the hero behind it (as in the shader). */
  const ray = new THREE.Vector3(), off = new THREE.Vector3();
  function openAt(point, eye) {
    ray.subVectors(hero.value, eye); const len = ray.length(); ray.divideScalar(len || 1);
    const along = off.subVectors(point, eye).dot(ray); if (!on.value || along > len - WINDOW.before) return false;
    off.addScaledVector(ray, -along);
    return Math.hypot(Math.hypot(off.x, off.z) / WINDOW.across, off.y / WINDOW.up) < 1.2 * (0.4 + 0.6 * Math.max(0, along / len));
  }
  /** `near`: how close to the lens things are left out, in metres. */
  return { patch, patchTree, setCuts, setBoxes, openAt, hero, on, near };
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
