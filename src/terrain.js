import * as THREE from 'three';
import { WORLD, heightAt, zoneAt, SUN_DIR, FOG_COLOR, FOG_DENSITY, roadMain, roadHill, BRIDGE } from './world.js';
import { fbm2, valueNoise2, lerp, smoothstep, clamp } from './util.js';
import { SHADOW_PARS_VERT, SHADOW_PARS_FRAG, LIGHT_GLSL, litUniforms } from './light.js';

const C = (h) => new THREE.Color(h);
const PAL = {
  wheatA: C('#f0b024'),
  wheatB: C('#df9218'),
  wheatC: C('#f9d24c'),
  grassA: C('#8fb043'),
  grassB: C('#5c8c31'),
  lavA: C('#7a68c8'),
  lavB: C('#a898e6'),
  furrow: C('#7d8a4a'),
  path: C('#e4c98f'),
  bank: C('#6c9e42'),
  bed: C('#2f6478'),
  orch: C('#93b34c'),
  petal: C('#f2bfc8'),
  hedge: C('#3a6630'),
  farA: C('#4f5cc0'),
  farB: C('#7c8cdb'),
  farC: C('#b9c8ef'),
  paleGold: C('#f3d77a'),
  farLav: C('#9d92d2'),
  wood: C('#3d6b3a'),
  haze: C('#a9c3e2'),
  hazeWarm: C('#f0d8b4'),
};

export const WIND = new THREE.Vector2(0.83, -0.56).normalize();

const _c = new THREE.Color();
const _t = new THREE.Color();

function terrainColor(x, z, h, zn, out) {
  const n1 = fbm2(x * 0.021 + 3.3, z * 0.021 + 8.1, 3);
  out.copy(PAL.grassA).lerp(PAL.grassB, smoothstep(0.35, 0.7, n1));

  // wheat: streaky gold running with the wind
  if (zn.wheat > 0.01) {
    const along = x * WIND.x + z * WIND.y;
    const across = -x * WIND.y + z * WIND.x;
    const st = valueNoise2(along * 0.018, across * 0.11);
    const st2 = valueNoise2(along * 0.05 + 9.0, across * 0.3 + 4.0);
    _t.copy(PAL.wheatA).lerp(PAL.wheatB, smoothstep(0.35, 0.75, st));
    _t.lerp(PAL.wheatC, smoothstep(0.62, 0.9, st2) * 0.6);
    out.lerp(_t, zn.wheat);
  }
  // lavender rows are painted per pixel in the shader (the grid is too coarse for them)
  // orchard floor with fallen petals
  if (zn.orchard > 0.01) {
    out.lerp(PAL.orch, zn.orchard * 0.85);
    const p = valueNoise2(x * 0.33, z * 0.33);
    out.lerp(PAL.petal, zn.orchard * smoothstep(0.55, 0.8, p) * 0.55);
  }
  out.lerp(PAL.path, zn.path);
  out.lerp(PAL.bank, zn.bank * 0.9);
  if (zn.rd < 22) out.lerp(PAL.bed, smoothstep(22, 13, zn.rd));

  // middle distance: the field bands are painted per pixel in the shader so they
  // never alias; only the mountain colour is baked here
  if (zn.far > 40) {
    const m = smoothstep(520, 1700, zn.far);
    const mcol = _t.copy(PAL.farA).lerp(PAL.farB, smoothstep(40, 260, h)).lerp(PAL.farC, smoothstep(260, 620, h));
    out.lerp(mcol, m);
  }
  return out;
}

function buildShadowHash(shadows) {
  const cell = 14;
  const map = new Map();
  shadows.forEach((s) => {
    const x0 = Math.floor((s.x - s.r) / cell);
    const x1 = Math.floor((s.x + s.r) / cell);
    const z0 = Math.floor((s.z - s.r) / cell);
    const z1 = Math.floor((s.z + s.r) / cell);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const k = gx * 8192 + gz;
        let a = map.get(k);
        if (!a) map.set(k, (a = []));
        a.push(s);
      }
    }
  });
  return (x, z) => {
    const a = map.get(Math.floor(x / cell) * 8192 + Math.floor(z / cell));
    if (!a) return 0;
    let d = 0;
    for (let i = 0; i < a.length; i++) {
      const s = a[i];
      const dist = Math.hypot(x - s.x, z - s.z) / s.r;
      if (dist < 1) d = Math.max(d, s.a * (1 - dist * dist));
    }
    return d;
  };
}

const VERT = /* glsl */ `
${SHADOW_PARS_VERT}
attribute vec3 aColor;
attribute float aWheat;
attribute float aLav;
attribute float aFar;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
varying float vWheat;
varying float vLav;
varying float vFar;
varying float vFogDepth;
void main() {
  vWorld = position;
  vNormal = normal;
  vColor = aColor;
  vWheat = aWheat;
  vLav = aLav;
  vFar = aFar;
  vec4 worldPosition = vec4(position, 1.0);
  vec4 mvPosition = viewMatrix * worldPosition;
  vec3 transformedNormal = normalMatrix * normal;
  vFogDepth = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  #include <shadowmap_vertex>
}`;

const FRAG = /* glsl */ `
${SHADOW_PARS_FRAG}
uniform sampler2D uStroke;
uniform float uTime;
uniform vec3 uSun;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec2 uWind;
uniform vec3 uLavA;
uniform vec3 uLavB;
uniform vec3 uFurrow;
uniform sampler2D uAO;
uniform vec4 uAORegion;
uniform vec3 uBandA;
uniform vec3 uBandB;
uniform vec3 uBandC;
uniform vec3 uBandD;
uniform vec3 uHedge;
uniform vec3 uWood;
uniform vec3 uHazeColor;
uniform vec3 uHazeWarm;
${LIGHT_GLSL}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
varying float vWheat;
varying float vLav;
varying float vFar;
varying float vFogDepth;
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
void main() {
  vec3 n = normalize(vNormal);
  vec2 p = vWorld.xz;
  float slope = smoothstep(0.05, 0.2, length(n.xz));

  // flat ground: strokes run with the wind; slopes: strokes follow the contours
  float flow = vWheat * uTime * 0.03;
  vec2 uvFlat = vec2(dot(p, uWind) * 0.034 - flow, dot(p, vec2(-uWind.y, uWind.x)) * 0.05);
  float sFlat = texture2D(uStroke, uvFlat).r * 0.62 + texture2D(uStroke, uvFlat * 2.9 + 0.37).r * 0.38;
  float wA = smoothstep(0.0, 0.22, abs(n.x));
  float wB = smoothstep(0.0, 0.22, abs(n.z));
  float sA = texture2D(uStroke, vec2(p.x * 0.02, vWorld.y * 0.045)).r;
  float sB = texture2D(uStroke, vec2(p.y * 0.02, vWorld.y * 0.045)).r;
  float sSlope = (sA * wA + sB * wB) / max(wA + wB, 0.001);
  float stroke = mix(sFlat, sSlope, slope);
  // a finer octave on top, faded out by its own footprint before it can shimmer
  vec2 uvFine = uvFlat * 5.3 + 0.19;
  float fine = texture2D(uStroke, uvFine).r;
  float fk = clamp(1.0 - max(fwidth(uvFine.x), fwidth(uvFine.y)) * 2.2, 0.0, 1.0);
  stroke = mix(stroke, stroke * 0.62 + fine * 0.38, fk * 0.75);

  // wheat waves travelling across the field
  float w1 = sin(dot(p, uWind) * 0.085 - uTime * 1.7 + sFlat * 5.0);
  float w2 = sin(dot(p, vec2(uWind.y, -uWind.x)) * 0.05 + dot(p, uWind) * 0.21 - uTime * 2.4 + sFlat * 6.0);
  float wave = smoothstep(0.15, 0.95, w1 * 0.65 + w2 * 0.35 + 0.35);

  vec3 col = vColor;
  // middle distance: a patchwork of fields, each with its own size and colour, cut by
  // hedgerows and woods. Painted in the shader so it costs no triangles; a footprint
  // filter fades it to the average colour before it can shimmer.
  if (vFar > 0.001) {
    // irregular parcels: Voronoi cells rather than a grid, so no line runs across a whole hill
    vec2 w = p + 55.0 * vec2(sin(p.y * 0.0042 + 1.3), cos(p.x * 0.0037 - 0.7));
    vec2 q = w / 96.0;
    vec2 nq = floor(q);
    vec2 fq = fract(q);
    float f1 = 8.0;
    float f2 = 8.0;
    vec2 id = nq;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 r = g + hash22(nq + g) - fq;
        float d = dot(r, r);
        if (d < f1) {
          f2 = f1;
          f1 = d;
          id = nq + g;
        } else if (d < f2) {
          f2 = d;
        }
      }
    }
    float r = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
    vec3 band = r < 0.36 ? uBandA : (r < 0.64 ? uBandB : (r < 0.80 ? uBandC : uBandD));
    band *= 0.9 + 0.2 * fract(r * 7.31);
    band *= 0.93 + 0.14 * texture2D(uStroke, p * 0.011 + 0.47).r;
    vec3 avg = uBandA * 0.36 + uBandB * 0.28 + uBandC * 0.16 + uBandD * 0.20;
    float px = max(fwidth(q.x), fwidth(q.y));
    float k = clamp(1.0 - px * 2.6, 0.0, 1.0);
    float e = (sqrt(f2) - sqrt(f1)) * 96.0;
    float edge = 1.0 - smoothstep(1.5, 5.0, e);
    col = mix(col, mix(avg, band, k), vFar * 0.78);
    col = mix(col, uHedge, vFar * edge * 0.55 * k);
    // woods: big dark clumps that break the fields up, with a ragged tree-scale edge
    float wd = texture2D(uStroke, p * 0.0017 + 0.13).r * 0.65 + texture2D(uStroke, p * 0.0052 + 0.61).r * 0.35;
    float dots = texture2D(uStroke, p * 0.045).r;
    float dAmt = clamp(1.0 - px * 6.0, 0.0, 1.0);
    float wood = smoothstep(0.585, 0.625, wd + (dots - 0.5) * 0.09 * dAmt);
    col = mix(col, uWood * (0.86 + 0.28 * dots * dAmt), wood * vFar * 0.82 * clamp(1.0 - px * 5.0, 0.0, 1.0));
  }
  // lavender: purple ridges on olive furrows, same row phase as the planted stalks
  float rowPh = (vWorld.x * 0.8 - vWorld.z * 0.6) * 1.35;
  float row = 0.5 + 0.5 * sin(rowPh);
  row = mix(0.5, row, clamp(1.0 - fwidth(rowPh) * 0.7, 0.0, 1.0));
  vec3 lav = mix(uFurrow, mix(uLavA, uLavB, row), smoothstep(0.08, 0.6, row));
  col = mix(col, lav, vLav);
  // meadow: broad tonal patches so the grass does not read as a flat carpet
  float tone = texture2D(uStroke, p * 0.0045 + 0.21).r;
  float mottle = texture2D(uStroke, p * 0.031 + 0.57).r;
  float clump = texture2D(uStroke, p * 0.115 + 0.83).r;
  float open = (1.0 - vWheat) * (1.0 - vLav);
  col *= 1.0 + 0.26 * (tone - 0.5) * open;
  col = mix(col, col * vec3(0.8, 0.93, 0.74), smoothstep(0.52, 0.8, mottle) * 0.42 * open);
  col = mix(col, col * vec3(1.12, 1.1, 0.86), smoothstep(0.55, 0.85, clump) * 0.3 * open);
  // sown rows: the wheat is planted in lines, which only reads once you are above it
  float fph = dot(p, vec2(-uWind.y, uWind.x)) * 1.1;
  float furrow = 0.5 + 0.5 * sin(fph);
  furrow = mix(0.5, furrow, clamp(1.0 - fwidth(fph) * 0.8, 0.0, 1.0));
  col = mix(col, col * vec3(0.86, 0.8, 0.62), vWheat * (1.0 - furrow) * 0.34);
  float amp = mix(0.3, 0.5, vWheat);
  amp *= mix(0.3, 1.0, 1.0 - smoothstep(350.0, 1300.0, vFogDepth));
  col *= mix(0.8, 0.62, vWheat) + amp * stroke;
  col = mix(col, col * vec3(1.2, 1.15, 0.9) + vec3(0.05, 0.035, 0.0), vWheat * wave * 0.55);

  float shadow = getShadowMask() * (1.0 - 0.36 * cloudShade(p));
  col *= lightAt(n, max(dot(n, uSun), 0.0), shadow);

  // contact shadow: a soft cool ring baked under every object, so nothing floats
  float ao = texture2D(uAO, (p - uAORegion.xy) / uAORegion.zw).r;
  col *= 1.0 - ao * 0.55;
  col = mix(col, col * vec3(0.52, 0.6, 0.92), ao * 0.5);

  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
  col = mix(col, uFogColor, fog);
  // aerial perspective: the valley floor hazes more than the peaks and the haze warms
  // up toward the sun, so the ridges step back one behind another
  vec3 V = normalize(vWorld - cameraPosition);
  float hz = 1.0 - exp(-vFogDepth * 0.0007);
  hz *= mix(1.0, 0.35, smoothstep(40.0, 420.0, vWorld.y));
  col = mix(col, mix(uHazeColor, uHazeWarm, pow(max(dot(V, uSun), 0.0), 3.0)), hz * 0.46);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export function buildTerrain(tex, shadows = [], ao = null, aoRegion = null) {
  const NX = 360;
  const NZ = 640;
  const count = (NX + 1) * (NZ + 1);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const wheat = new Float32Array(count);
  const lav = new Float32Array(count);
  const far = new Float32Array(count);
  const shadowAt = buildShadowHash(shadows);

  const xs = new Float32Array(NX + 1);
  const zs = new Float32Array(NZ + 1);
  for (let i = 0; i <= NX; i++) {
    const u = -1 + (2 * i) / NX;
    xs[i] = WORLD.cx + WORLD.hx * u + 3400 * Math.pow(Math.abs(u), 9) * Math.sign(u);
  }
  for (let j = 0; j <= NZ; j++) {
    const v = -1 + (2 * j) / NZ;
    zs[j] = WORLD.cz + WORLD.hz * v + 3400 * Math.pow(Math.abs(v), 9) * Math.sign(v);
  }

  let k = 0;
  for (let j = 0; j <= NZ; j++) {
    const z = zs[j];
    for (let i = 0; i <= NX; i++) {
      const x = xs[i];
      const h = heightAt(x, z);
      pos[k * 3] = x;
      pos[k * 3 + 1] = h;
      pos[k * 3 + 2] = z;
      const zn = zoneAt(x, z);
      terrainColor(x, z, h, zn, _c);
      const sh = shadowAt(x, z) * 0.45;
      if (sh > 0) _c.multiplyScalar(1 - sh).lerp(_t.setRGB(0.12, 0.16, 0.3), sh * 0.35);
      col[k * 3] = _c.r;
      col[k * 3 + 1] = _c.g;
      col[k * 3 + 2] = _c.b;
      wheat[k] = zn.wheat * (1 - smoothstep(40, 400, zn.far));
      lav[k] = zn.lavender;
      far[k] = smoothstep(40, 380, zn.far) * (1 - smoothstep(700, 1500, zn.far));
      k++;
    }
  }

  const idx = new Uint32Array(NX * NZ * 6);
  let q = 0;
  for (let j = 0; j < NZ; j++) {
    for (let i = 0; i < NX; i++) {
      const a = j * (NX + 1) + i;
      const b = a + 1;
      const c = a + NX + 1;
      const d = c + 1;
      idx[q++] = a;
      idx[q++] = c;
      idx[q++] = b;
      idx[q++] = b;
      idx[q++] = c;
      idx[q++] = d;
    }
  }

  const attrs = {
    position: new THREE.BufferAttribute(pos, 3),
    aColor: new THREE.BufferAttribute(col, 3),
    aWheat: new THREE.BufferAttribute(wheat, 1),
    aLav: new THREE.BufferAttribute(lav, 1),
    aFar: new THREE.BufferAttribute(far, 1),
    normal: null,
  };
  const full = new THREE.BufferGeometry();
  full.setAttribute('position', attrs.position);
  full.setIndex(new THREE.BufferAttribute(idx, 1));
  full.computeVertexNormals();
  attrs.normal = full.attributes.normal;
  full.setIndex(null);

  const uniforms = litUniforms({
    uStroke: { value: tex.stroke },
    uTime: { value: 0 },
    uSun: { value: SUN_DIR },
    uFogColor: { value: FOG_COLOR },
    uFogDensity: { value: FOG_DENSITY },
    uWind: { value: WIND },
    uLavA: { value: PAL.lavA },
    uLavB: { value: PAL.lavB },
    uFurrow: { value: PAL.furrow },
    uAO: { value: ao },
    uAORegion: { value: new THREE.Vector4(aoRegion ? aoRegion.x0 : 0, aoRegion ? aoRegion.z0 : 0, aoRegion ? aoRegion.w : 1, aoRegion ? aoRegion.d : 1) },
    uBandA: { value: PAL.wheatA },
    uBandB: { value: PAL.grassA },
    uBandC: { value: PAL.farLav },
    uBandD: { value: PAL.paleGold },
    uHedge: { value: PAL.hedge },
    uWood: { value: PAL.wood },
    uHazeColor: { value: PAL.haze },
    uHazeWarm: { value: PAL.hazeWarm },
  });
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, lights: true });

  const group = new THREE.Group();
  const BX = 30;
  const BZ = 40;
  const box = new THREE.Box3();
  const v3 = new THREE.Vector3();
  for (let bj = 0; bj < NZ; bj += BZ) {
    for (let bi = 0; bi < NX; bi += BX) {
      const sub = [];
      box.makeEmpty();
      for (let j = bj; j < Math.min(NZ, bj + BZ); j++) {
        for (let i = bi; i < Math.min(NX, bi + BX); i++) {
          const a = j * (NX + 1) + i;
          const c = a + NX + 1;
          sub.push(a, c, a + 1, a + 1, c, c + 1);
        }
      }
      for (const vi of sub) box.expandByPoint(v3.fromBufferAttribute(attrs.position, vi));
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', attrs.position);
      geo.setAttribute('normal', attrs.normal);
      geo.setAttribute('aColor', attrs.aColor);
      geo.setAttribute('aWheat', attrs.aWheat);
      geo.setAttribute('aLav', attrs.aLav);
      geo.setAttribute('aFar', attrs.aFar);
      geo.setIndex(new THREE.BufferAttribute(new Uint32Array(sub), 1));
      geo.boundingBox = box.clone();
      geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }
  group.add(buildRoads(tex));

  return { group, uniforms };
}

/** Deck height (world) of the bridge at local x; flat in the middle, ramping down at the ends. */
export function bridgeTopAt(x) {
  const ax = Math.abs(x - BRIDGE.x);
  if (ax <= 19) return BRIDGE.baseY + BRIDGE.deck;
  const t = clamp((ax - 19) / 14, 0, 1);
  return BRIDGE.baseY + BRIDGE.deck - t * 4.3;
}

function roadRibbon(poly, width) {
  const pts = poly.pts;
  const pos = [];
  const uv = [];
  const idx = [];
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const tx = b.x - a.x;
    const tz = b.z - a.z;
    const l = Math.hypot(tx, tz) || 1;
    const nx = -tz / l;
    const nz = tx / l;
    if (i > 0) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    for (const side of [-1, 1]) {
      const x = pts[i].x + nx * width * side;
      const z = pts[i].z + nz * width * side;
      let y = heightAt(x, z) + 0.2;
      if (Math.abs(z - BRIDGE.z) < BRIDGE.halfWidth + 1 && Math.abs(x - BRIDGE.x) < 33) {
        y = Math.max(y, bridgeTopAt(x) + 0.12);
      }
      pos.push(x, y, z);
      uv.push(s / 9, side < 0 ? 0 : 1);
    }
    if (i > 0) {
      const o = (i - 1) * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildRoads(tex) {
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.95,
    map: tex.road,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const g = new THREE.Group();
  const a = new THREE.Mesh(roadRibbon(roadMain, 2.7), mat);
  const b = new THREE.Mesh(roadRibbon(roadHill, 2.4), mat);
  a.frustumCulled = false;
  b.frustumCulled = false;
  g.add(a, b);
  return g;
}
