import * as THREE from 'three';
import { ROUTE, FOG_COLOR, FOG_DENSITY } from './world.js';
import { WIND } from './terrain.js';
import { kitSize } from './kit.js';

const SMOKE_IDS = new Set(['two-story-house', 'thatched-cottage', 'blacksmith-forge', 'village-tavern', 'timber-barn']);

const SMOKE_VERT = /* glsl */ `
attribute vec3 aBase;
attribute vec3 aMisc;
uniform float uTime;
uniform vec2 uWind;
varying vec2 vUv;
varying float vA;
varying float vFogDepth;
void main() {
  const float LIFE = 7.5;
  float t = fract(uTime / LIFE + aMisc.x);
  float age = t * LIFE;
  vec3 c = aBase + vec3(uWind.x, 0.0, uWind.y) * age * 1.5 + vec3(0.0, age * (1.5 + aMisc.y), 0.0);
  float size = aMisc.z * (0.6 + 1.9 * t);
  vec3 toCam = normalize(cameraPosition - c);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
  vec3 up = cross(toCam, right);
  vec3 wp = c + (right * position.x + up * position.y) * size;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  vFogDepth = -mv.z;
  vUv = uv;
  vA = smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(0.4, 1.0, t));
  gl_Position = projectionMatrix * mv;
}`;

const SMOKE_FRAG = /* glsl */ `
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec2 vUv;
varying float vA;
varying float vFogDepth;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.3, d) * vA * 0.4;
  if (a < 0.01) discard;
  vec3 col = mix(vec3(0.6, 0.58, 0.58), vec3(0.93, 0.91, 0.88), smoothstep(0.9, 0.0, d));
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
  col = mix(col, uFogColor, fog);
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

const BIRD_VERT = /* glsl */ `
attribute vec4 aOrbit;
attribute vec4 aMisc;
uniform float uTime;
varying float vFogDepth;
varying float vShade;
void main() {
  float a = aMisc.x + uTime * aOrbit.w;
  float sgn = aOrbit.w < 0.0 ? -1.0 : 1.0;
  vec3 c = vec3(aOrbit.x + cos(a) * aOrbit.z, aMisc.y + sin(uTime * 0.6 + aMisc.x * 4.0) * aMisc.w, aOrbit.y + sin(a) * aOrbit.z);
  vec2 dir = normalize(vec2(-sin(a), cos(a)) * sgn);
  float flap = sin(uTime * 8.5 + aMisc.x * 9.0);
  vec3 local = vec3(position.x * aMisc.z, abs(position.x) * flap * 0.42 * aMisc.z, position.z * aMisc.z);
  vec3 wp = c + vec3(dir.x, 0.0, dir.y) * local.z + vec3(-dir.y, 0.0, dir.x) * local.x + vec3(0.0, local.y, 0.0);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  vFogDepth = -mv.z;
  vShade = 0.8 + 0.3 * flap * abs(position.x);
  gl_Position = projectionMatrix * mv;
}`;

const BIRD_FRAG = /* glsl */ `
uniform vec3 uFogColor;
uniform float uFogDensity;
varying float vFogDepth;
varying float vShade;
void main() {
  vec3 col = vec3(0.13, 0.15, 0.2) * vShade;
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
  col = mix(col, uFogColor, fog);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** A handful of chimneys only: every roof smoking looks staged, so pick three by a stable hash. */
function smokeSources(layout) {
  const out = [];
  for (const it of layout.items) {
    if (!SMOKE_IDS.has(it.id)) continue;
    const k = kitSize(it.id, it.s);
    const h = Math.abs(Math.sin(it.x * 12.9898 + it.z * 78.233) * 43758.5453) % 1;
    out.push({ x: it.x, y: it.y + k.h * 0.9, z: it.z, h });
  }
  out.sort((a, b) => a.h - b.h);
  return out.slice(0, 3).map((o) => new THREE.Vector3(o.x, o.y, o.z));
}

export function buildLife(layout) {
  const group = new THREE.Group();
  const uniforms = {
    uTime: { value: 0 },
    uWind: { value: WIND },
    uFogColor: { value: FOG_COLOR },
    uFogDensity: { value: FOG_DENSITY },
  };

  const bases = smokeSources(layout);
  const PUFFS = 7;
  const quad = new THREE.PlaneGeometry(1, 1);
  const sg = new THREE.InstancedBufferGeometry();
  sg.index = quad.index;
  sg.setAttribute('position', quad.attributes.position);
  sg.setAttribute('uv', quad.attributes.uv);
  const base = new Float32Array(bases.length * PUFFS * 3);
  const misc = new Float32Array(bases.length * PUFFS * 3);
  bases.forEach((b, i) => {
    for (let p = 0; p < PUFFS; p++) {
      const k = i * PUFFS + p;
      base.set([b.x, b.y, b.z], k * 3);
      misc.set([(p + i * 0.37) / PUFFS, 0.3 * ((i * 7 + p) % 3), 1.5 + 0.5 * ((i + p) % 3)], k * 3);
    }
  });
  sg.setAttribute('aBase', new THREE.InstancedBufferAttribute(base, 3));
  sg.setAttribute('aMisc', new THREE.InstancedBufferAttribute(misc, 3));
  sg.instanceCount = bases.length * PUFFS;
  const smoke = new THREE.Mesh(sg, new THREE.ShaderMaterial({
    uniforms, vertexShader: SMOKE_VERT, fragmentShader: SMOKE_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  smoke.frustumCulled = false;
  smoke.renderOrder = 2;
  group.add(smoke);

  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 0, 0, 0.55, 0, 0, -0.4, 1, 0, 0, 0, 0, -0.4, 0, 0, 0.55], 3));
  const bg = new THREE.InstancedBufferGeometry();
  bg.setAttribute('position', wing.attributes.position);
  const flockS = [180, 620, 1080];
  const PER = 7;
  const orbit = new Float32Array(flockS.length * PER * 4);
  const bmisc = new Float32Array(flockS.length * PER * 4);
  flockS.forEach((s, f) => {
    const smp = ROUTE.samples.reduce((b, r) => (Math.abs(r.s - s) < Math.abs(b.s - s) ? r : b), ROUTE.samples[0]);
    for (let i = 0; i < PER; i++) {
      const k = f * PER + i;
      const dir = f % 2 ? -1 : 1;
      orbit.set([smp.p.x + (f - 1) * 14, smp.p.z - 30, 26 + ((i * 13) % 17), dir * (0.19 + 0.05 * ((i * 5) % 4))], k * 4);
      bmisc.set([(i / PER) * 6.283 + f, smp.p.y + 22 + ((i * 7) % 11), 1.5 + 0.15 * (i % 3), 1.6], k * 4);
    }
  });
  bg.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(orbit, 4));
  bg.setAttribute('aMisc', new THREE.InstancedBufferAttribute(bmisc, 4));
  bg.instanceCount = flockS.length * PER;
  const birds = new THREE.Mesh(bg, new THREE.ShaderMaterial({
    uniforms, vertexShader: BIRD_VERT, fragmentShader: BIRD_FRAG, side: THREE.DoubleSide,
  }));
  birds.frustumCulled = false;
  group.add(birds);

  return { group, update(time) { uniforms.uTime.value = time; } };
}
