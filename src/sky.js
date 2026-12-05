import * as THREE from 'three';
import { SUN_DIR, FOG_COLOR, FOG_DENSITY, RAINBOW } from './world.js';
import { mulberry32, lerp } from './util.js';

const GLSL_SRGB = /* glsl */ `
vec3 srgb(vec3 c) { return pow(c, vec3(2.2)); }
`;

// ---------------------------------------------------------------------------
// Sky dome: clear daylight azure, long bent strokes along one wind direction
// ---------------------------------------------------------------------------
const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = /* glsl */ `
uniform sampler2D uStroke;
uniform float uTime;
uniform vec3 uHorizon;
uniform vec3 uWarm;
uniform vec3 uMid;
uniform vec3 uZenith;
uniform vec3 uSun;
varying vec3 vDir;
${GLSL_SRGB}
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.26, h));
  col = mix(col, uZenith, smoothstep(0.22, 0.9, h));

  // strokes: long, gently bent, all running with the same wind
  vec2 p = d.xz / (h + 0.32);
  float bend = texture2D(uStroke, p * 0.045 + vec2(0.13, 0.41)).r;
  vec2 q = vec2(dot(p, vec2(0.86, 0.5)) + bend * 1.1, dot(p, vec2(-0.5, 0.86)));
  float s = texture2D(uStroke, vec2(q.x * 0.03 + uTime * 0.0015, q.y * 0.11)).r;
  col *= 0.9 + 0.2 * s;

  // thin high cirrus
  float ci = texture2D(uStroke, vec2(q.x * 0.014 + 0.37, q.y * 0.05 + uTime * 0.0008)).r;
  ci = smoothstep(0.6, 0.95, ci) * smoothstep(0.1, 0.45, h) * (1.0 - smoothstep(0.7, 1.0, h));
  col = mix(col, srgb(vec3(0.96, 0.98, 1.0)), ci * 0.3);

  // sun glow and disc
  float sd = max(dot(d, uSun), 0.0);
  col += srgb(vec3(1.0, 0.93, 0.72)) * (pow(sd, 6.0) * 0.1 + pow(sd, 48.0) * 0.22);
  col += srgb(vec3(1.0, 0.98, 0.92)) * smoothstep(0.9990, 0.9996, sd) * 2.0;

  col = mix(uHorizon, col, smoothstep(-0.02, 0.08, d.y));
  col = mix(col, uWarm, (1.0 - smoothstep(0.0, 0.16, d.y)) * 0.45);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export function buildSky(tex) {
  const uniforms = {
    uStroke: { value: tex.strokeLong },
    uTime: { value: 0 },
    uHorizon: { value: FOG_COLOR },
    uWarm: { value: new THREE.Color('#f7e6c4') },
    uMid: { value: new THREE.Color('#7fb0ec') },
    uZenith: { value: new THREE.Color('#3f7ad6') },
    uSun: { value: SUN_DIR },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), mat);
  mesh.renderOrder = -100;
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

// ---------------------------------------------------------------------------
// Clouds: clusters of blobs whose brush strokes rotate around each puff
// ---------------------------------------------------------------------------
const CLOUD_VERT = /* glsl */ `
attribute vec3 aCenter;
attribute float aSeed;
uniform float uTime;
varying vec3 vN;
varying vec3 vObj;
varying float vSeed;
varying float vFogDepth;
void main() {
  vec3 rel = position - aCenter;
  float ang = uTime * 0.045 * (0.6 + aSeed * 0.9);
  float c = cos(ang);
  float s = sin(ang);
  rel = vec3(rel.x * c - rel.z * s, rel.y, rel.x * s + rel.z * c);
  vN = vec3(normal.x * c - normal.z * s, normal.y, normal.x * s + normal.z * c);
  vObj = rel;
  vSeed = aSeed;
  vec4 mv = viewMatrix * vec4(aCenter + rel, 1.0);
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const CLOUD_FRAG = /* glsl */ `
uniform sampler2D uStroke;
uniform float uTime;
uniform vec3 uSun;
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec3 vN;
varying vec3 vObj;
varying float vSeed;
varying float vFogDepth;
${GLSL_SRGB}
void main() {
  vec3 n = normalize(vN);
  vec3 o = normalize(vObj);
  float ang = atan(o.z, o.x);
  float rad = acos(clamp(o.y, -1.0, 1.0));
  float sw = ang + rad * 1.4 + vSeed * 6.2831 + uTime * 0.03;
  float s1 = texture2D(uStroke, vec2(sw * 0.3183, rad * 0.55 + vSeed)).r;
  float s2 = texture2D(uStroke, vec2(sw * 0.6366 + 0.3, rad * 1.5 - uTime * 0.012)).r;
  float ndl = dot(n, uSun) * 0.5 + 0.5;
  // two-tone paint: cool blue-violet in the shade, warm white where the sun and
  // the brush both land
  vec3 cool = srgb(vec3(0.66, 0.77, 0.95));
  vec3 warm = srgb(vec3(1.0, 0.98, 0.90));
  float paint = smoothstep(0.35, 0.9, s1);
  vec3 col = mix(cool, warm, clamp(ndl * 0.72 + paint * 0.42 - 0.08, 0.0, 1.0));
  col *= 0.86 + 0.2 * s2;
  col = mix(col, srgb(vec3(1.0, 0.99, 0.94)), smoothstep(0.82, 0.98, s2) * 0.55);
  col = mix(col, cool * 0.9, smoothstep(0.05, -0.55, o.y) * 0.45);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
  col = mix(col, uFogColor, fog * 0.8);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const CLOUD_SITES = [
  [70, 185, -520, 1.0], [-150, 235, -760, 1.2], [170, 265, -1050, 1.3], [-40, 310, -1350, 1.4],
  [-230, 250, -1560, 1.2], [90, 225, -1760, 1.3], [-360, 205, -330, 1.1], [390, 215, -230, 1.2],
  [-440, 265, -930, 1.3], [450, 255, -830, 1.3], [320, 285, -1520, 1.5], [-330, 305, -1960, 1.5],
  [10, 345, -2380, 1.7], [0, 245, 520, 1.2], [-320, 235, 320, 1.1], [340, 265, 360, 1.2],
  [-520, 300, -1500, 1.5], [560, 320, -1300, 1.5],
];

export function buildClouds(tex) {
  const rnd = mulberry32(99);
  const base = new THREE.IcosahedronGeometry(1, 2);
  const bp = base.attributes.position;
  const bn = base.attributes.normal;
  const positions = [];
  const normals = [];
  const centers = [];
  const seeds = [];
  const v = new THREE.Vector3();

  for (const [cx, cy, cz, scale] of CLOUD_SITES) {
    const n = 6 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const dist = Math.sqrt(rnd()) * 44 * scale;
      const r = lerp(17, 33, rnd()) * scale;
      const bx = cx + Math.cos(a) * dist * 1.5;
      const bz = cz + Math.sin(a) * dist * 0.8;
      const by = cy + r * 0.42 + (1 - dist / (44 * scale)) * 16 * scale * rnd();
      const seed = rnd();
      const sx = r * 1.3;
      const sy = r * 0.82;
      const sz = r;
      for (let k = 0; k < bp.count; k++) {
        v.fromBufferAttribute(bp, k).normalize();
        const lump = 1 + 0.14 * Math.sin(v.x * 4.3 + seed * 9) * Math.cos(v.z * 3.9 + seed * 5) + 0.1 * Math.sin(v.y * 6.1 + seed * 3);
        const px = v.x * sx * lump;
        let py = v.y * sy * lump;
        const pz = v.z * sz * lump;
        if (py < -r * 0.3) py = -r * 0.3 + (py + r * 0.3) * 0.15; // flat base
        positions.push(bx + px, by + py, bz + pz);
        normals.push(v.x, v.y, v.z);
        centers.push(bx, by, bz);
        seeds.push(seed);
      }
    }
  }
  void bn;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('aCenter', new THREE.Float32BufferAttribute(centers, 3));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  const uniforms = {
    uStroke: { value: tex.strokeLong },
    uTime: { value: 0 },
    uSun: { value: SUN_DIR },
    uFogColor: { value: FOG_COLOR },
    uFogDensity: { value: FOG_DENSITY },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

// ---------------------------------------------------------------------------
// Pale rainbow arc at the end of the route
// ---------------------------------------------------------------------------
const RAINBOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const RAINBOW_FRAG = /* glsl */ `
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;
uniform vec3 uC4;
uniform vec3 uHaze;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float t = vUv.y;
  vec3 col = mix(uC0, uC1, smoothstep(0.05, 0.3, t));
  col = mix(col, uC2, smoothstep(0.3, 0.52, t));
  col = mix(col, uC3, smoothstep(0.52, 0.72, t));
  col = mix(col, uC4, smoothstep(0.72, 0.95, t));
  float edge = smoothstep(0.0, 0.14, t) * smoothstep(1.0, 0.86, t);
  float ends = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
  col = mix(col, uHaze, 0.18);
  gl_FragColor = vec4(col, uOpacity * edge * ends);
  #include <colorspace_fragment>
}`;

export function buildRainbow() {
  const seg = 72;
  const inner = RAINBOW.r - 55;
  const outer = RAINBOW.r + 55;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const a = Math.PI * (0.04 + 0.92 * t);
    const c = Math.cos(a);
    const s = Math.sin(a);
    pos.push(RAINBOW.x + c * inner, RAINBOW.y + s * inner, RAINBOW.z);
    uv.push(t, 0);
    pos.push(RAINBOW.x + c * outer, RAINBOW.y + s * outer, RAINBOW.z);
    uv.push(t, 1);
    if (i > 0) {
      const o = (i - 1) * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const uniforms = {
    uC0: { value: new THREE.Color('#8f6be0') },
    uC1: { value: new THREE.Color('#4a86f2') },
    uC2: { value: new THREE.Color('#58d68a') },
    uC3: { value: new THREE.Color('#f7e26a') },
    uC4: { value: new THREE.Color('#f47b55') },
    uHaze: { value: new THREE.Color('#dbe9f6') },
    uOpacity: { value: 0.46 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: RAINBOW_VERT,
    fragmentShader: RAINBOW_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return { mesh, uniforms };
}
