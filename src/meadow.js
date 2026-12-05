import * as THREE from 'three';
import { mulberry32, lerp, smoothstep } from './util.js';
import { groundHeight, zoneAt, routeDistXZ, routeReach, waterY, FOG_COLOR, FOG_DENSITY } from './world.js';
import { WIND } from './terrain.js';
import { SHADOW_PARS_VERT, SHADOW_PARS_FRAG, LIGHT_GLSL, litUniforms } from './light.js';

const C = (h) => new THREE.Color(h);

/** True where the river covers the ground, so the cover only ever grows on dry land. */
const wet = (x, z, zn) => zn.rd < 34 && groundHeight(x, z) < waterY(z) + 0.14;

/** Trail of the craft, written by the game loop: xyz = world position, w = strength. */
export const WAKE = Array.from({ length: 6 }, () => new THREE.Vector4(0, -999, 0, 0));

const VERT = /* glsl */ `
${SHADOW_PARS_VERT}
${LIGHT_GLSL}
attribute float aH;
attribute vec3 aCol;
attribute float aTint;
uniform float uTime;
uniform vec2 uWind;
uniform float uSway;
uniform vec4 uWake[6];
varying vec3 vCol;
varying float vWave;
varying float vH;
varying float vCloud;
varying float vFogDepth;
void main() {
  #ifdef USE_INSTANCING
    mat4 im = instanceMatrix;
  #else
    mat4 im = mat4(1.0);
  #endif
  vec3 root = (modelMatrix * im * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec4 wp = modelMatrix * im * vec4(position, 1.0);
  float sc = length(im[1].xyz);
  float ph = dot(root.xz, uWind) * 0.085 - uTime * 1.7;
  float ph2 = dot(root.xz, vec2(uWind.y, -uWind.x)) * 0.05 + dot(root.xz, uWind) * 0.21 - uTime * 2.4;
  float wave = sin(ph) * 0.65 + sin(ph2) * 0.35;
  float gust = 0.6 + 0.4 * sin(uTime * 0.7 + root.x * 0.02 + root.z * 0.013);
  float sway = (wave * 0.5 + 0.4) * gust;
  float bend = aH * aH;
  wp.xz += uWind * sway * uSway * bend * sc;
  wp.y -= abs(sway) * 0.12 * bend * sc;

  // the craft's wake parts the stalks: pushed outward and pressed down
  vec2 push = vec2(0.0);
  float press = 0.0;
  for (int i = 0; i < 6; i++) {
    vec4 w = uWake[i];
    vec2 d = root.xz - w.xz;
    float dist = length(d);
    float k = w.w * smoothstep(8.0, 1.2, dist) * smoothstep(7.5, 1.5, w.y - root.y);
    push += d / max(dist, 0.001) * k;
    press = max(press, k);
  }
  wp.xz += push * bend * sc * 0.95;
  wp.y -= press * bend * sc * 0.42;

  vCol = aCol;
  #ifdef USE_INSTANCING_COLOR
    vCol = mix(aCol, aCol * instanceColor, aTint);
  #endif
  vWave = wave;
  vH = aH;
  vCloud = cloudShade(root.xz);
  vec4 worldPosition = wp;
  vec4 mvPosition = viewMatrix * wp;
  vec3 transformedNormal = normalMatrix * vec3(0.0, 1.0, 0.0);
  vFogDepth = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  #include <shadowmap_vertex>
}`;

const FRAG = /* glsl */ `
${SHADOW_PARS_FRAG}
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uBright;
${LIGHT_GLSL}
varying vec3 vCol;
varying float vWave;
varying float vH;
varying float vCloud;
varying float vFogDepth;
void main() {
  float crest = smoothstep(0.1, 0.9, vWave * 0.5 + 0.5);
  float shadow = getShadowMask() * (1.0 - 0.36 * vCloud);
  vec3 col = vCol * (0.7 + 0.24 * vH) * lightAt(vec3(0.0, 1.0, 0.0), 0.66, shadow);
  col = mix(col, col * vec3(1.2, 1.16, 0.95) + vec3(0.06, 0.045, 0.0), crest * 0.5 * uBright);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
  col = mix(col, uFogColor, fog);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

function meadowMaterial(sway, bright) {
  return new THREE.ShaderMaterial({
    uniforms: litUniforms({
      uTime: { value: 0 },
      uWind: { value: WIND },
      uSway: { value: sway },
      uBright: { value: bright },
      uWake: { value: WAKE },
      uFogColor: { value: FOG_COLOR },
      uFogDensity: { value: FOG_DENSITY },
    }),
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.DoubleSide,
    lights: true,
  });
}

function wheatClumpGeometry() {
  const rnd = mulberry32(1201);
  const pos = [];
  const col = [];
  const hh = [];
  const tint = [];
  const idx = [];
  const cStem = C('#c98a1e');
  const cBase = C('#e9a21a');
  const cMid = C('#f7c02e');
  const cTip = C('#ffdc62');
  const vert = (x, y, z, c, h) => {
    pos.push(x, y, z);
    col.push(c.r, c.g, c.b);
    hh.push(h);
    tint.push(1);
    return pos.length / 3 - 1;
  };
  for (let s = 0; s < 6; s++) {
    const a = rnd() * 6.283;
    const r = 0.05 + rnd() * 0.22;
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    const la = rnd() * 6.283;
    const lean = 0.06 + rnd() * 0.2;
    const lx = Math.cos(la) * lean;
    const lz = Math.sin(la) * lean;
    const H = 0.7 + rnd() * 0.3;
    const fa = rnd() * Math.PI;
    const fx = Math.cos(fa);
    const fz = Math.sin(fa);
    const sw = 0.022;
    const v0 = vert(bx - fx * sw, 0, bz - fz * sw, cStem, 0);
    const v1 = vert(bx + fx * sw, 0, bz + fz * sw, cStem, 0);
    const v2 = vert(bx + lx * 0.6 + fx * sw * 0.6, H * 0.62, bz + lz * 0.6 + fz * sw * 0.6, cStem, 0.5);
    const v3 = vert(bx + lx * 0.6 - fx * sw * 0.6, H * 0.62, bz + lz * 0.6 - fz * sw * 0.6, cStem, 0.5);
    idx.push(v0, v1, v2, v0, v2, v3);

    const ew = 0.095 + rnd() * 0.04;
    const e0 = H * 0.5;
    const e1 = H * 1.32;
    const em = e0 + (e1 - e0) * 0.38;
    const x0 = bx + lx * 0.5;
    const z0 = bz + lz * 0.5;
    const xm = bx + lx * 1.1;
    const zm = bz + lz * 1.1;
    const x1 = bx + lx * 1.9;
    const z1 = bz + lz * 1.9;
    const a0 = vert(x0 - fx * ew * 0.72, e0, z0 - fz * ew * 0.72, cBase, 0.45);
    const a1 = vert(x0 + fx * ew * 0.72, e0, z0 + fz * ew * 0.72, cBase, 0.45);
    const a2 = vert(xm + fx * ew, em, zm + fz * ew, cMid, 0.78);
    const a3 = vert(xm - fx * ew, em, zm - fz * ew, cMid, 0.78);
    const a4 = vert(x1, e1, z1, cTip, 1.0);
    idx.push(a0, a1, a2, a0, a2, a3, a3, a2, a4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 1));
  g.setIndex(idx);
  return g;
}

function flowerGeometry() {
  const pos = [];
  const col = [];
  const hh = [];
  const tint = [];
  const idx = [];
  const white = C('#ffffff');
  const green = C('#5f8f33');
  const vert = (x, y, z, c, h, t) => {
    pos.push(x, y, z);
    col.push(c.r, c.g, c.b);
    hh.push(h);
    tint.push(t);
    return pos.length / 3 - 1;
  };
  // stem
  const sw = 0.02;
  const v0 = vert(-sw, 0, 0, green, 0, 0);
  const v1 = vert(sw, 0, 0, green, 0, 0);
  const v2 = vert(sw, 0.72, 0.04, green, 0.7, 0);
  const v3 = vert(-sw, 0.72, 0.04, green, 0.7, 0);
  idx.push(v0, v1, v2, v0, v2, v3);
  // head: a little six-sided cup
  const top = vert(0, 0.86, 0.05, white, 0.9, 1);
  const ring = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.283;
    ring.push(vert(Math.cos(a) * 0.12, 0.78 + (i % 2) * 0.03, 0.05 + Math.sin(a) * 0.12, white, 0.85, 1));
  }
  for (let i = 0; i < 6; i++) idx.push(top, ring[i], ring[(i + 1) % 6]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 1));
  g.setIndex(idx);
  return g;
}

function lavenderGeometry() {
  const rnd = mulberry32(4242);
  const pos = [];
  const col = [];
  const hh = [];
  const tint = [];
  const idx = [];
  const stem = C('#6f8a52');
  const low = C('#5b46b8');
  const high = C('#c3b0f7');
  const vert = (x, y, z, c, h, t) => {
    pos.push(x, y, z);
    col.push(c.r, c.g, c.b);
    hh.push(h);
    tint.push(t);
    return pos.length / 3 - 1;
  };
  for (let s = 0; s < 6; s++) {
    const a = (s / 6) * 6.283 + rnd() * 0.8;
    const r = 0.06 + rnd() * 0.3;
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    const lean = 0.1 + rnd() * 0.22;
    const lx = Math.cos(a) * lean;
    const lz = Math.sin(a) * lean;
    const H = 0.46 + rnd() * 0.22;
    const sw = 0.024;
    const px = -Math.sin(a) * sw;
    const pz = Math.cos(a) * sw;
    const v0 = vert(bx - px, 0, bz - pz, stem, 0, 0);
    const v1 = vert(bx + px, 0, bz + pz, stem, 0, 0);
    const v2 = vert(bx + lx * 0.5 + px, H, bz + lz * 0.5 + pz, stem, 0.5, 0);
    const v3 = vert(bx + lx * 0.5 - px, H, bz + lz * 0.5 - pz, stem, 0.5, 0);
    idx.push(v0, v1, v2, v0, v2, v3);

    const cx = bx + lx;
    const cz = bz + lz;
    const w = 0.1;
    const tip = vert(cx + lx * 0.5, H * 1.95, cz + lz * 0.5, high, 1, 1);
    const bot = vert(bx + lx * 0.3, H * 0.62, bz + lz * 0.3, low, 0.55, 1);
    const ring = [];
    for (let k = 0; k < 4; k++) {
      const ra = (k / 4) * 6.283 + a;
      ring.push(vert(cx + Math.cos(ra) * w, H * 1.22, cz + Math.sin(ra) * w, low, 0.8, 1));
    }
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4;
      idx.push(tip, ring[k], ring[n]);
      idx.push(bot, ring[n], ring[k]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 1));
  g.setIndex(idx);
  return g;
}

function grassTuftGeometry() {
  const rnd = mulberry32(909);
  const pos = [];
  const col = [];
  const hh = [];
  const tint = [];
  const idx = [];
  const cBase = C('#4f7d2c');
  const cTip = C('#a6c95a');
  const vert = (x, y, z, c, h) => {
    pos.push(x, y, z);
    col.push(c.r, c.g, c.b);
    hh.push(h);
    tint.push(1);
    return pos.length / 3 - 1;
  };
  for (let s = 0; s < 6; s++) {
    const a = rnd() * 6.283;
    const r = 0.04 + rnd() * 0.2;
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    const la = a + (rnd() - 0.5) * 1.2;
    const lean = 0.08 + rnd() * 0.22;
    const H = 0.3 + rnd() * 0.34;
    const fx = Math.cos(la);
    const fz = Math.sin(la);
    const sw = 0.035 + rnd() * 0.02;
    const v0 = vert(bx - fx * sw, 0, bz - fz * sw, cBase, 0);
    const v1 = vert(bx + fx * sw, 0, bz + fz * sw, cBase, 0);
    const v2 = vert(bx + fx * lean, H, bz + fz * lean, cTip, 1);
    idx.push(v0, v1, v2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 1));
  g.setIndex(idx);
  return g;
}

/** Wide, tall clump used for the dense near-field cover that hides the bare ground. */
function coverGeometry() {
  const rnd = mulberry32(31337);
  const pos = [];
  const col = [];
  const hh = [];
  const tint = [];
  const idx = [];
  const cBase = C('#38652a');
  const cMid = C('#5f9436');
  const cTip = C('#b2d566');
  const vert = (x, y, z, c, h) => {
    pos.push(x, y, z);
    col.push(c.r, c.g, c.b);
    hh.push(h);
    tint.push(1);
    return pos.length / 3 - 1;
  };
  for (let s = 0; s < 13; s++) {
    const a = rnd() * 6.283;
    const r = 0.05 + Math.sqrt(rnd()) * 0.46;
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    const la = a + (rnd() - 0.5) * 1.5;
    const lean = 0.12 + rnd() * 0.34;
    const H = 0.36 + rnd() * 0.46;
    const fx = Math.cos(la);
    const fz = Math.sin(la);
    const sw = 0.05 + rnd() * 0.035;
    const v0 = vert(bx - fx * sw, 0, bz - fz * sw, cBase, 0);
    const v1 = vert(bx + fx * sw, 0, bz + fz * sw, cBase, 0);
    const v2 = vert(bx + fx * lean * 0.45 - fx * sw * 0.6, H * 0.55, bz + fz * lean * 0.45 - fz * sw * 0.6, cMid, 0.5);
    const v3 = vert(bx + fx * lean * 0.45 + fx * sw * 0.6, H * 0.55, bz + fz * lean * 0.45 + fz * sw * 0.6, cMid, 0.5);
    const v4 = vert(bx + fx * lean, H, bz + fz * lean, cTip, 1);
    idx.push(v0, v1, v2, v0, v2, v3, v3, v2, v4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 1));
  g.setIndex(idx);
  return g;
}

/** Low broad-leaf plant (clover / dock) that breaks up the blade texture. */
function leafyGeometry() {
  const rnd = mulberry32(5150);
  const pos = [];
  const col = [];
  const hh = [];
  const tint = [];
  const idx = [];
  const cBase = C('#2f5a2a');
  const cMid = C('#4f8a3a');
  const cTip = C('#8fbf58');
  const vert = (x, y, z, c, h) => {
    pos.push(x, y, z);
    col.push(c.r, c.g, c.b);
    hh.push(h);
    tint.push(1);
    return pos.length / 3 - 1;
  };
  for (let s = 0; s < 8; s++) {
    const a = (s / 8) * 6.283 + rnd() * 0.6;
    const len = 0.34 + rnd() * 0.26;
    const w = 0.13 + rnd() * 0.07;
    const lift = 0.1 + rnd() * 0.16;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const px = -dz;
    const pz = dx;
    const v0 = vert(dx * 0.04, 0, dz * 0.04, cBase, 0);
    const v1 = vert(dx * len * 0.5 + px * w, lift, dz * len * 0.5 + pz * w, cMid, 0.6);
    const v2 = vert(dx * len * 0.5 - px * w, lift, dz * len * 0.5 - pz * w, cMid, 0.6);
    const v3 = vert(dx * len, lift * 0.55, dz * len, cTip, 1);
    idx.push(v0, v1, v2, v1, v3, v2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 1));
  g.setIndex(idx);
  return g;
}

/** Tall reeds with cattail heads, for the water's edge. */
function reedGeometry() {
  const rnd = mulberry32(2718);
  const pos = [];
  const col = [];
  const hh = [];
  const tint = [];
  const idx = [];
  const cBase = C('#44743a');
  const cMid = C('#7ea64a');
  const cTip = C('#cfd98a');
  const cHead = C('#7b4a28');
  const vert = (x, y, z, c, h) => {
    pos.push(x, y, z);
    col.push(c.r, c.g, c.b);
    hh.push(h);
    tint.push(1);
    return pos.length / 3 - 1;
  };
  for (let s = 0; s < 8; s++) {
    const a = rnd() * 6.283;
    const r = 0.05 + Math.sqrt(rnd()) * 0.44;
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    const la = a + (rnd() - 0.5) * 0.9;
    const lean = 0.1 + rnd() * 0.32;
    const H = 1.0 + rnd() * 0.75;
    const fx = Math.cos(la);
    const fz = Math.sin(la);
    const sw = 0.032 + rnd() * 0.016;
    const v0 = vert(bx - fx * sw, 0, bz - fz * sw, cBase, 0);
    const v1 = vert(bx + fx * sw, 0, bz + fz * sw, cBase, 0);
    const v2 = vert(bx + fx * lean * 0.45, H * 0.6, bz + fz * lean * 0.45, cMid, 0.6);
    const v3 = vert(bx + fx * lean, H, bz + fz * lean, cTip, 1);
    idx.push(v0, v1, v2, v1, v3, v2);
    if (s % 2 === 0) {
      const hx = bx + fx * lean * 0.72;
      const hz = bz + fz * lean * 0.72;
      const hy = H * 0.76;
      const px = -fz * 0.04;
      const pz = fx * 0.04;
      const a0 = vert(hx - px, hy - 0.12, hz - pz, cHead, 0.75);
      const a1 = vert(hx + px, hy - 0.12, hz + pz, cHead, 0.75);
      const a2 = vert(hx + px, hy + 0.12, hz + pz, cHead, 0.9);
      const a3 = vert(hx - px, hy + 0.12, hz - pz, cHead, 0.9);
      idx.push(a0, a1, a2, a0, a2, a3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 1));
  g.setIndex(idx);
  return g;
}

function fill(mesh, items) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  items.forEach((it, i) => {
    e.set(it.rx || 0, it.ry, it.rz || 0);
    q.setFromEuler(e);
    p.set(it.x, it.y, it.z);
    s.set(it.sx, it.sy, it.sx);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, it.c);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/** One mesh per grid cell when cell > 0, so the frustum can drop what is off screen. */
function instanced(geo, mat, items, cell = 0) {
  if (!cell) {
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    fill(mesh, items);
    mesh.frustumCulled = false;
    return [mesh];
  }
  const buckets = new Map();
  for (const it of items) {
    const k = Math.floor(it.x / cell) * 4096 + Math.floor(it.z / cell);
    let list = buckets.get(k);
    if (!list) buckets.set(k, (list = []));
    list.push(it);
  }
  const out = [];
  for (const list of buckets.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    fill(mesh, list);
    mesh.computeBoundingSphere();
    mesh.boundingSphere.radius += 2.5;
    out.push(mesh);
  }
  return out;
}

export function buildMeadow() {
  const rnd = mulberry32(777);
  const group = new THREE.Group();

  // ---- wheat -------------------------------------------------------------
  const wheat = [];
  const wheatTints = [C('#ffffff'), C('#ffeeb0'), C('#f6cf72'), C('#fbe08a'), C('#e9dc98')];
  const STEP = 1.0;
  for (let z = 85; z > -1400; z -= STEP) {
    for (let x = -170; x < 112; x += STEP) {
      const jx = x + (rnd() - 0.5) * STEP;
      const jz = z + (rnd() - 0.5) * STEP;
      const near = routeReach(jx, jz);
      if (!near) continue;
      // the higher the craft flies here, the further out the wheat has to reach, or the
      // painted ground shows around the patch that is planted
      const reach = 46 + Math.min(60, Math.max(0, near.y - groundHeight(jx, jz)));
      if (near.d > reach) continue;
      const keep = near.d < 20 ? 1 : lerp(1, 0.3, (near.d - 20) / (reach - 20));
      if (rnd() > keep) continue;
      const zn = zoneAt(jx, jz);
      // thin out toward the field edge instead of stopping at a hard line
      if (rnd() > smoothstep(0.06, 0.5, zn.wheat)) continue;
      const s = (1.55 + rnd() * 0.85) * (1 + 0.3 * smoothstep(40, 80, near.d));
      wheat.push({ x: jx, y: groundHeight(jx, jz) - 0.05, z: jz, ry: rnd() * 6.283, sx: s * 0.85, sy: s * (0.5 + rnd() * 0.2), c: wheatTints[Math.floor(rnd() * wheatTints.length)] });
    }
  }
  const wheatMat = meadowMaterial(0.42, 1.0);
  const wheatChunks = instanced(wheatClumpGeometry(), wheatMat, wheat, 48);
  group.add(...wheatChunks);

  // ---- wild flowers ------------------------------------------------------
  const flowers = [];
  const palette = [C('#e8402a'), C('#e8402a'), C('#3f7be8'), C('#fdfbf2'), C('#f7d23e'), C('#f08a2c'), C('#b06ae0')];
  const FSTEP = 1.6;
  for (let z = 85; z > -1400; z -= FSTEP) {
    for (let x = -170; x < 112; x += FSTEP) {
      const jx = x + (rnd() - 0.5) * FSTEP;
      const jz = z + (rnd() - 0.5) * FSTEP;
      const d = routeDistXZ(jx, jz);
      if (d > 44) continue;
      const zn = zoneAt(jx, jz);
      let p = 0;
      if (zn.wheat > 0.5) p = 0.2;
      else if (zn.orchard > 0.4) p = 0.3;
      else if (zn.bank > 0.3) p = 0.4;
      else p = 0.1;
      if (zn.path > 0.3 || wet(jx, jz, zn)) continue;
      if (rnd() > p) continue;
      const s = 1.0 + rnd() * 0.9;
      flowers.push({ x: jx, y: groundHeight(jx, jz), z: jz, ry: rnd() * 6.283, rx: (rnd() - 0.5) * 0.3, sx: s, sy: s, c: palette[Math.floor(rnd() * palette.length)] });
    }
  }
  const flowerMat = meadowMaterial(0.3, 0.4);
  group.add(...instanced(flowerGeometry(), flowerMat, flowers));

  // ---- lavender rows -----------------------------------------------------
  // Rows follow the painted furrows: sin((0.8x - 0.6z) * 1.35) peaks on the stalks.
  const lav = [];
  const lavTints = [C('#ffffff'), C('#e6dcff'), C('#cfc0fa'), C('#f0eaff')];
  const ROW_N = { x: 0.8, z: -0.6 };
  const ROW_T = { x: 0.6, z: 0.8 };
  const ROW_GAP = (Math.PI * 2) / 1.35;
  const ROW0 = Math.PI / 2 / 1.35;
  const K0 = Math.ceil((-294 - ROW0) / ROW_GAP);
  const K1 = Math.floor((1092 - ROW0) / ROW_GAP);
  for (let k = K0; k <= K1; k++) {
    const off = ROW0 + k * ROW_GAP;
    for (let s = -1320; s <= 260; s += 0.5) {
      const jl = (rnd() - 0.5) * 0.7;
      const js = (rnd() - 0.5) * 0.3;
      const jx = ROW_N.x * (off + jl) + ROW_T.x * (s + js);
      const jz = ROW_N.z * (off + jl) + ROW_T.z * (s + js);
      if (jx < -300 || jx > 300 || jz > 90 || jz < -1420) continue;
      const zn = zoneAt(jx, jz);
      if (zn.lavender < 0.5 || zn.rd < 22) continue;
      if (routeDistXZ(jx, jz) > 150) continue;
      const sc = 1.05 + rnd() * 0.5;
      lav.push({ x: jx, y: groundHeight(jx, jz), z: jz, ry: rnd() * 6.283, sx: sc, sy: sc, c: lavTints[Math.floor(rnd() * lavTints.length)] });
    }
  }
  const lavMat = meadowMaterial(0.22, 0.3);
  const lavChunks = instanced(lavenderGeometry(), lavMat, lav, 64);
  group.add(...lavChunks);

  // ---- grass tufts on the open meadow and around the village ------------
  const grass = [];
  const grassTints = [C('#ffffff'), C('#e9f5c8'), C('#d6eaa8'), C('#f6f9d8')];
  const GSTEP = 1.8;
  for (let z = 85; z > -1400; z -= GSTEP) {
    for (let x = -170; x < 112; x += GSTEP) {
      const jx = x + (rnd() - 0.5) * GSTEP;
      const jz = z + (rnd() - 0.5) * GSTEP;
      const d = routeDistXZ(jx, jz);
      if (d > 84) continue;
      if (d > 56 && rnd() > lerp(1, 0.35, (d - 56) / 28)) continue;
      const zn = zoneAt(jx, jz);
      if (zn.lavender > 0.35 || zn.path > 0.25 || wet(jx, jz, zn)) continue;
      if (rnd() > 1 - smoothstep(0.12, 0.55, zn.wheat)) continue;
      const s = 0.9 + rnd() * 0.9;
      grass.push({ x: jx, y: groundHeight(jx, jz) - 0.02, z: jz, ry: rnd() * 6.283, sx: s, sy: s * (0.8 + rnd() * 0.5), c: grassTints[Math.floor(rnd() * grassTints.length)] });
    }
  }
  const grassMat = meadowMaterial(0.3, 0.25);
  const grassChunks = instanced(grassTuftGeometry(), grassMat, grass, 64);
  group.add(...grassChunks);

  // ---- dense near-field cover: nothing on the open ground stays bare ------
  const cover = [];
  const coverTints = [C('#ffffff'), C('#e6f2c2'), C('#d2e8a6'), C('#f3f8d4'), C('#c6dca0')];
  const CSTEP = 0.95;
  for (let z = 85; z > -1400; z -= CSTEP) {
    for (let x = -170; x < 112; x += CSTEP) {
      const jx = x + (rnd() - 0.5) * CSTEP;
      const jz = z + (rnd() - 0.5) * CSTEP;
      const d = routeDistXZ(jx, jz);
      if (d > 46) continue;
      const zn = zoneAt(jx, jz);
      if (zn.lavender > 0.35 || zn.path > 0.2 || wet(jx, jz, zn)) continue;
      if (rnd() > 1 - smoothstep(0.12, 0.55, zn.wheat)) continue;
      const s = (0.9 + rnd() * 0.6) * (zn.orchard > 0.4 ? 1.25 : 1);
      cover.push({ x: jx, y: groundHeight(jx, jz) - 0.03, z: jz, ry: rnd() * 6.283, sx: s, sy: s * (0.85 + rnd() * 0.4), c: coverTints[Math.floor(rnd() * coverTints.length)] });
    }
  }
  const coverMat = meadowMaterial(0.3, 0.25);
  const coverChunks = instanced(coverGeometry(), coverMat, cover, 32);
  group.add(...coverChunks);

  // ---- broad-leaf plants scattered through the cover ---------------------
  const leafy = [];
  const leafyTints = [C('#ffffff'), C('#dff0c4'), C('#cfe6b0')];
  const LSTEP = 2.6;
  for (let z = 85; z > -1400; z -= LSTEP) {
    for (let x = -170; x < 112; x += LSTEP) {
      const jx = x + (rnd() - 0.5) * LSTEP;
      const jz = z + (rnd() - 0.5) * LSTEP;
      const d = routeDistXZ(jx, jz);
      if (d > 46) continue;
      const zn = zoneAt(jx, jz);
      if (zn.lavender > 0.35 || zn.path > 0.2 || wet(jx, jz, zn)) continue;
      if (rnd() > 1 - smoothstep(0.12, 0.55, zn.wheat)) continue;
      const s = 1.0 + rnd() * 0.9;
      leafy.push({ x: jx, y: groundHeight(jx, jz), z: jz, ry: rnd() * 6.283, sx: s, sy: s * (0.8 + rnd() * 0.5), c: leafyTints[Math.floor(rnd() * leafyTints.length)] });
    }
  }
  const leafyMat = meadowMaterial(0.22, 0.2);
  const leafyChunks = instanced(leafyGeometry(), leafyMat, leafy, 32);
  group.add(...leafyChunks);

  // ---- reeds along the water's edge ---------------------------------------
  const reeds = [];
  const reedTints = [C('#ffffff'), C('#e8f0c4'), C('#d8e6ae'), C('#f4f6d6')];
  const RSTEP = 1.15;
  for (let z = 85; z > -1400; z -= RSTEP) {
    for (let x = -170; x < 112; x += RSTEP) {
      const jx = x + (rnd() - 0.5) * RSTEP;
      const jz = z + (rnd() - 0.5) * RSTEP;
      const zn = zoneAt(jx, jz);
      if (!(zn.rd < 30) || zn.path > 0.2) continue;
      if (routeDistXZ(jx, jz) > 70) continue;
      const above = groundHeight(jx, jz) - waterY(jz);
      if (above < -0.05 || above > 0.9) continue;
      if (rnd() > 0.78) continue;
      const s = 0.85 + rnd() * 0.6;
      reeds.push({ x: jx, y: groundHeight(jx, jz) - 0.04, z: jz, ry: rnd() * 6.283, sx: s, sy: s * (0.85 + rnd() * 0.4), c: reedTints[Math.floor(rnd() * reedTints.length)] });
    }
  }
  const reedMat = meadowMaterial(0.36, 0.25);
  const reedChunks = instanced(reedGeometry(), reedMat, reeds, 32);
  group.add(...reedChunks);

  return {
    group,
    uniforms: [wheatMat.uniforms, flowerMat.uniforms, lavMat.uniforms, grassMat.uniforms, coverMat.uniforms, leafyMat.uniforms, reedMat.uniforms],
    wheatChunks,
    lavChunks,
    grassChunks,
    coverChunks,
    leafyChunks,
    reedChunks,
    counts: { wheat: wheat.length, flowers: flowers.length, lavender: lav.length, grass: grass.length, cover: cover.length, leafy: leafy.length, reeds: reeds.length },
  };
}
