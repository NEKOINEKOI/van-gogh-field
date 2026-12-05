import * as THREE from 'three';
import { riverSamples, heightAt, waterY, routeDistXZ, FOG_COLOR, FOG_DENSITY } from './world.js';
import { mulberry32 } from './util.js';

const VERT = /* glsl */ `
attribute vec3 aCentre;
attribute vec4 aMisc;   // radius along bank, speed, phase, scale
attribute vec2 aTan;    // bank tangent, turned so the normal points back to mid-river
attribute vec3 aTint;
attribute float aShade;
uniform float uTime;
varying vec3 vCol;
varying float vFogDepth;
void main() {
  float a = aMisc.z + uTime * aMisc.y;
  vec2 tn = aTan;
  vec2 nr = vec2(-aTan.y, aTan.x);
  // the ellipse sits a little out from the bank so the fish never beach themselves
  vec2 off = tn * cos(a) * aMisc.x + nr * (0.35 + sin(a) * 0.4);
  vec2 dir = normalize(tn * -sin(a) * aMisc.x + nr * cos(a) * 0.4);
  vec3 c = aCentre + vec3(off.x, -0.10 - 0.03 * sin(uTime * 0.7 + aMisc.z), off.y);
  float wig = sin(uTime * 8.0 + aMisc.z * 5.0 + position.z * 4.0) * 0.12 * (0.5 - position.z);
  vec3 local = vec3(position.x + wig, position.y, position.z) * aMisc.w;
  vec3 wp = c + vec3(dir.x, 0.0, dir.y) * local.z + vec3(-dir.y, 0.0, dir.x) * local.x + vec3(0.0, local.y, 0.0);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  vFogDepth = -mv.z;
  vCol = aTint * aShade;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec3 vCol;
varying float vFogDepth;
void main() {
  vec3 col = vCol;
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
  col = mix(col, uFogColor, fog);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** Top-down silhouette first: the fish are seen from above, so the spine carries the dark back. */
function fishGeometry() {
  const g = new THREE.BufferGeometry();
  const P = [
    [0, 0, 0.5, 0.78],
    [0.12, 0, 0.3, 1.05],
    [0.17, 0, 0.08, 1.12],
    [0.13, 0, -0.14, 1.05],
    [0.05, 0, -0.32, 0.9],
    [-0.12, 0, 0.3, 1.05],
    [-0.17, 0, 0.08, 1.12],
    [-0.13, 0, -0.14, 1.05],
    [-0.05, 0, -0.32, 0.9],
    [0, 0.07, 0.3, 0.5],
    [0, 0.09, 0.08, 0.45],
    [0, 0.06, -0.14, 0.52],
    [0, 0.02, -0.32, 0.7],
    [0.17, 0, -0.6, 1.18],
    [-0.17, 0, -0.6, 1.18],
    [0, 0, -0.45, 0.8],
    [0.27, 0, -0.03, 1.0],
    [-0.27, 0, -0.03, 1.0],
  ];
  g.setAttribute('position', new THREE.Float32BufferAttribute(P.flatMap((p) => p.slice(0, 3)), 3));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(P.map((p) => p[3]), 1));
  g.setIndex([
    0, 1, 9, 0, 9, 5,
    1, 2, 10, 1, 10, 9, 2, 3, 11, 2, 11, 10, 3, 4, 12, 3, 12, 11,
    5, 6, 10, 5, 10, 9, 6, 7, 11, 6, 11, 10, 7, 8, 12, 7, 12, 11,
    4, 13, 12, 12, 13, 15, 12, 15, 14, 8, 12, 14,
    2, 16, 3, 6, 7, 17,
  ]);
  return g;
}

/** Shoals in the shallow band of the banks the route actually flies over. */
export function buildFish() {
  const rnd = mulberry32(6180);
  const spots = [];
  for (const p of riverSamples) {
    const rd = routeDistXZ(p.x, p.z);
    if (rd > 60) continue;
    const nx = -p.tz;
    const nz = p.tx;
    for (const sgn of [-1, 1]) {
      const depthAt = (off) => waterY(p.z) - heightAt(p.x + nx * sgn * off, p.z + nz * sgn * off);
      let from = 8;
      for (; from < 30 && depthAt(from) >= 0.62; from += 0.25);
      if (from >= 30) continue;
      let to = from;
      for (; to < from + 3 && depthAt(to) >= 0.4; to += 0.25);
      const mid = (from + to) / 2;
      const depth = depthAt(mid);
      if (depth < 0.38 || depth > 0.62) continue;
      const flip = sgn > 0 ? -1 : 1;
      spots.push({
        x: p.x + nx * sgn * mid, y: waterY(p.z), z: p.z + nz * sgn * mid,
        tx: p.tx * flip, tz: p.tz * flip, rd, depth,
      });
    }
  }
  spots.sort((a, b) => a.rd - b.rd);
  const picked = [];
  for (const s of spots) {
    if (picked.length >= 10) break;
    if (picked.some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 28)) continue;
    picked.push(s);
  }
  const PER = 6;
  const centre = new Float32Array(picked.length * PER * 3);
  const misc = new Float32Array(picked.length * PER * 4);
  const tan = new Float32Array(picked.length * PER * 2);
  const tint = new Float32Array(picked.length * PER * 3);
  const palette = ['#f2792b', '#fbf4e4', '#f6b93b', '#e5502a', '#ffd166'].map((c) => new THREE.Color(c));
  picked.forEach((s, i) => {
    for (let k = 0; k < PER; k++) {
      const j = i * PER + k;
      const along = (rnd() - 0.5) * 5;
      centre.set([s.x + s.tx * along, s.y, s.z + s.tz * along], j * 3);
      misc.set([1.5 + rnd() * 1.5, (0.45 + rnd() * 0.4) * (rnd() < 0.5 ? -1 : 1), rnd() * 6.283, 0.8 + rnd() * 0.45], j * 4);
      tan.set([s.tx, s.tz], j * 2);
      const c = palette[Math.floor(rnd() * palette.length)];
      tint.set([c.r, c.g, c.b], j * 3);
    }
  });
  const g = new THREE.InstancedBufferGeometry();
  const base = fishGeometry();
  g.index = base.index;
  g.setAttribute('position', base.attributes.position);
  g.setAttribute('aShade', base.attributes.aShade);
  g.setAttribute('aCentre', new THREE.InstancedBufferAttribute(centre, 3));
  g.setAttribute('aMisc', new THREE.InstancedBufferAttribute(misc, 4));
  g.setAttribute('aTan', new THREE.InstancedBufferAttribute(tan, 2));
  g.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3));
  g.instanceCount = picked.length * PER;
  const uniforms = {
    uTime: { value: 0 },
    uFogColor: { value: FOG_COLOR },
    uFogDensity: { value: FOG_DENSITY },
  };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  return { mesh, uniforms, count: g.instanceCount, picked };
}
