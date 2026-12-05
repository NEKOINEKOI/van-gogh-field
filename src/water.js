import * as THREE from 'three';
import { riverSamples, heightAt, waterY, FOG_COLOR, FOG_DENSITY, SUN_DIR, BRIDGE } from './world.js';
import { SHADOW_PARS_VERT, SHADOW_PARS_FRAG, litUniforms } from './light.js';

const HALF = 25;
const ACROSS = 28;
const ALONG = 30; // metres per unit of uv.x

const VERT = /* glsl */ `
${SHADOW_PARS_VERT}
attribute float aDepth;
attribute vec2 aTan;
varying vec2 vUv;
varying vec3 vWorld;
varying float vDepth;
varying vec2 vTan;
varying float vFogDepth;
void main() {
  vUv = uv;
  vWorld = position;
  vDepth = aDepth;
  vTan = aTan;
  vec4 worldPosition = vec4(position, 1.0);
  vec4 mvPosition = viewMatrix * worldPosition;
  vec3 transformedNormal = normalMatrix * vec3(0.0, 1.0, 0.0);
  vFogDepth = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  #include <shadowmap_vertex>
}`;

const FRAG = /* glsl */ `
${SHADOW_PARS_FRAG}
uniform sampler2D uStroke;
uniform float uTime;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uSun;
uniform vec3 uSkyMid;
uniform vec3 uSkyZenith;
uniform vec4 uBridge;
varying vec2 vUv;
varying vec3 vWorld;
varying float vDepth;
varying vec2 vTan;
varying float vFogDepth;
vec3 srgb(vec3 c) { return pow(c, vec3(2.2)); }

const float FLOW = 1.5;   // metres per second downstream
const float CYCLE = 5.5;  // seconds before a flow layer fades into the next

void main() {
  float along = vUv.x * ${ALONG.toFixed(1)};
  float acrossM = (vUv.y - 0.5) * ${(HALF * 2).toFixed(1)};
  float centre = 1.0 - abs(vUv.y - 0.5) * 2.0;
  float dist = vFogDepth;

  // two flow layers cross-faded so the current never stretches
  float ph = uTime / CYCLE;
  float p0 = fract(ph);
  float p1 = fract(ph + 0.5);
  float w1 = abs(2.0 * p0 - 1.0);
  vec2 base = vec2(along, acrossM);
  vec2 q0 = base - vec2(FLOW * p0 * CYCLE, 0.0);
  vec2 q1 = base - vec2(FLOW * p1 * CYCLE, 0.0) + vec2(17.3, 6.1);
  float sBig = mix(texture2D(uStroke, q0 * vec2(0.016, 0.058)).r, texture2D(uStroke, q1 * vec2(0.016, 0.058)).r, w1);
  float sMid = mix(texture2D(uStroke, q0 * vec2(0.05, 0.13) + 0.37).r, texture2D(uStroke, q1 * vec2(0.05, 0.13) + 0.37).r, w1);
  float sFine = mix(texture2D(uStroke, q0 * vec2(0.11, 0.27) + 0.71).r, texture2D(uStroke, q1 * vec2(0.11, 0.27) + 0.71).r, w1);

  // travelling ripples in flow space; the fine terms fade before they can alias
  float hi = 1.0 / (1.0 + dist * 0.035);
  vec2 g = vec2(0.0);
  g += vec2(0.92, 0.39) * cos(dot(base, vec2(0.92, 0.39)) * 0.95 + uTime * 1.1) * 0.55;
  g += vec2(-0.45, 0.89) * cos(dot(base, vec2(-0.45, 0.89)) * 1.9 - uTime * 1.6) * 0.5 * hi;
  g += vec2(0.62, -0.78) * cos(dot(base, vec2(0.62, -0.78)) * 3.4 + uTime * 2.3) * 0.38 * hi * hi;
  g += vec2((sMid - 0.82) * 1.5, (sFine - 0.82) * 1.2) * hi;
  vec3 t3 = vec3(vTan.x, 0.0, vTan.y);
  vec3 a3 = vec3(-vTan.y, 0.0, vTan.x);
  vec3 n = normalize(vec3(0.0, 1.0, 0.0) - (t3 * g.x + a3 * g.y) * 0.13);

  vec3 V = normalize(cameraPosition - vWorld);
  vec3 R = reflect(-V, n);
  R.y = abs(R.y);

  // Beer-Lambert absorption over the real bed depth: pebbles show through the
  // shallows, the channel middle sinks to a dark river green-blue
  float dn = clamp(1.0 - exp(-vDepth * 1.25), 0.0, 1.0);
  vec2 pb = vWorld.xz * 0.42;
  float peb = texture2D(uStroke, pb).r * 0.6 + texture2D(uStroke, pb * 2.7 + 0.3).r * 0.4;
  vec3 bed = mix(srgb(vec3(0.70, 0.63, 0.47)), srgb(vec3(0.42, 0.50, 0.40)), smoothstep(0.35, 0.75, peb));
  vec3 shallow = mix(bed, srgb(vec3(0.42, 0.72, 0.72)), 0.55);
  vec3 mid = srgb(vec3(0.13, 0.44, 0.62));
  vec3 deep = srgb(vec3(0.07, 0.26, 0.44));
  vec3 body = mix(shallow, mid, smoothstep(0.0, 0.5, dn));
  body = mix(body, deep, smoothstep(0.42, 1.0, dn));
  // long current lines sliding downstream
  float cur = smoothstep(0.76, 0.96, sBig);
  body = mix(body, body * 1.16 + srgb(vec3(0.03, 0.07, 0.10)), cur * 0.4);
  body *= 0.92 + 0.14 * sMid;

  // reflected sky: gradient plus soft cloud patches, reeds mirrored at the banks
  vec3 sky = mix(uFogColor, uSkyMid, smoothstep(0.0, 0.32, R.y));
  sky = mix(sky, uSkyZenith, smoothstep(0.28, 0.92, R.y));
  vec2 rp = R.xz / (R.y + 0.25);
  float cl = texture2D(uStroke, rp * 0.07 + vec2(uTime * 0.004, 0.0)).r;
  sky = mix(sky, srgb(vec3(0.98, 0.99, 1.0)), smoothstep(0.6, 0.9, cl) * 0.4);
  vec3 bank = srgb(vec3(0.14, 0.27, 0.16));
  sky = mix(sky, bank, smoothstep(0.5, 0.97, (1.0 - centre) + n.x * 1.2) * 0.8);

  // the bridge deck and arches occlude the sky: no reflection, no sparkle underneath
  float shade = 1.0 - 0.78 * smoothstep(uBridge.w + 7.0, uBridge.w + 1.5, abs(vWorld.z - uBridge.z)) * step(abs(vWorld.x - uBridge.x), 36.0);

  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 4.0);
  vec3 col = mix(body, sky, clamp(fres, 0.0, 0.82) * shade);
  col *= mix(0.36, 1.0, shade);

  float shadow = getShadowMask();
  col *= 0.72 + 0.28 * shadow;

  // sun glitter, widened and dimmed with distance so far water never sparkles
  float aa = 1.0 / (1.0 + dist * 0.022);
  float sd = max(dot(R, uSun), 0.0);
  vec3 sunCol = srgb(vec3(1.0, 0.95, 0.78));
  col += sunCol * (pow(sd, mix(140.0, 900.0, aa)) * mix(0.5, 4.2, aa) + pow(sd, 90.0) * 0.14) * shadow * shade;

  // white water: only where the river is actually rough — the shallows and the fast
  // patches — so the calm middle of the channel stays a clean mirror of the sky
  float dashes = smoothstep(0.90, 0.99, sMid) * 0.8 + smoothstep(0.92, 0.995, sFine) * 0.5;
  float shallowFoam = smoothstep(0.45, 0.03, vDepth);
  float chop = smoothstep(0.55, 0.9, sBig);
  float foam = dashes * (0.02 + 0.6 * shallowFoam + 0.18 * chop * centre) + shallowFoam * 0.12 * smoothstep(0.7, 0.95, sFine);
  foam = clamp(foam, 0.0, 1.0) * (0.5 + 0.5 * shadow);
  col = mix(col, srgb(vec3(0.93, 0.97, 1.0)), foam * 0.5);

  float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, fog);
  // the shallows are see-through, so the real bed and anything swimming in it show
  float alpha = mix(0.36, 1.0, smoothstep(0.08, 1.4, vDepth));
  alpha = mix(alpha, 1.0, foam);
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

export function buildWater(tex) {
  const pos = [];
  const uv = [];
  const dep = [];
  const tan = [];
  const idx = [];
  let s = 0;
  const n = riverSamples.length;
  for (let i = 0; i < n; i++) {
    const p = riverSamples[i];
    if (i > 0) {
      const q = riverSamples[i - 1];
      s += Math.hypot(p.x - q.x, p.z - q.z);
    }
    const nx = -p.tz;
    const nz = p.tx;
    for (let k = 0; k <= ACROSS; k++) {
      const t = k / ACROSS;
      const off = (t * 2 - 1) * HALF;
      const x = p.x + nx * off;
      const z = p.z + nz * off;
      pos.push(x, p.y, z);
      uv.push(s / ALONG, t);
      dep.push(Math.max(0, waterY(z) - heightAt(x, z)));
      tan.push(p.tx, p.tz);
    }
    if (i > 0) {
      const row = ACROSS + 1;
      const a = (i - 1) * row;
      const b = i * row;
      for (let k = 0; k < ACROSS; k++) idx.push(a + k, a + k + 1, b + k, a + k + 1, b + k + 1, b + k);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1));
  geo.setAttribute('aTan', new THREE.Float32BufferAttribute(tan, 2));
  geo.setIndex(idx);
  const uniforms = litUniforms({
    uStroke: { value: tex.strokeLong },
    uTime: { value: 0 },
    uFogColor: { value: FOG_COLOR },
    uFogDensity: { value: FOG_DENSITY },
    uSun: { value: SUN_DIR },
    uSkyMid: { value: new THREE.Color('#7fb0ec') },
    uSkyZenith: { value: new THREE.Color('#3f7ad6') },
    uBridge: { value: new THREE.Vector4(BRIDGE.x, 0, BRIDGE.z, BRIDGE.halfWidth) },
  });
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, lights: true, transparent: true, forceSinglePass: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}
