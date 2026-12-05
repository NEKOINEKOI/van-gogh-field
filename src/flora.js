import * as THREE from 'three';
import { mulberry32 } from './util.js';
import { ROUTE, zoneAt, groundHeight, MANOR, roadHill, roadMain, routeDistXZ, SUN_DIR, FOG_COLOR, FOG_DENSITY } from './world.js';
import { kitGeometry, kitSize } from './kit.js';
import { CLOUD_GLSL, CLOUD_OFF } from './light.js';

const BUSH = ['#5c8a3a', '#6f9c42', '#4f7a34', '#7fa64a'];
const CYPRESS = ['#2f5a35', '#285030', '#38663c', '#2b5438'];
const LEAF = ['#6f9c42', '#5c8a3a', '#8fb043', '#a8c256'];
const OLIVE = ['#7a8f52', '#8fa05c', '#6b7f47'];
const ORCHARD = ['#6f9c42', '#8fb043', '#5c8a3a', '#e3b94a'];

const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length) % arr.length];

function sampleAtS(poly, s) {
  const pts = poly.pts;
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    if (acc + l >= s) {
      const t = (s - acc) / (l || 1);
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx: (b.x - a.x) / (l || 1), tz: (b.z - a.z) / (l || 1) };
    }
    acc += l;
  }
  const last = pts[pts.length - 1];
  return { x: last.x, z: last.z, tx: 0, tz: -1 };
}

function sampleRouteS(s) {
  const arr = ROUTE.samples;
  for (let i = 0; i < arr.length; i++) if (arr[i].s >= s) return arr[i];
  return arr[arr.length - 1];
}

/**
 * Deterministic placement of every tree. Pure data, so the terrain can bake
 * soft ground shadows underneath before the meshes exist.
 */
export function planFlora() {
  const rnd = mulberry32(4242);
  const trees = [];
  const blobs = [];
  const shadows = [];
  const colliders = [];
  const canopies = [];

  const tree = (model, x, z, s, variant = 'leaf') => {
    const y = groundHeight(x, z);
    const k = kitSize(model, s);
    trees.push({ model, variant, x, y, z, s, rot: rnd() * 6.28 });
    shadows.push({ x, z, r: Math.max(k.w, k.d) * 0.56, a: 0.34 });
    colliders.push({ x, y: y + k.h * 0.18, z, r: 0.55 * s });
    colliders.push({ x, y: y + k.h * 0.62, z, r: Math.max(k.w, k.d) * 0.39 });
    const colors = variant === 'olive' ? OLIVE : model === 'orchard-apple-tree' ? ORCHARD : LEAF;
    canopies.push({ x, y: y + k.h * 0.66, z, r: Math.max(k.w, k.d) * 0.5, h: k.h * 0.5, colors });
  };

  const cypress = (x, z, s) => {
    const y = groundHeight(x, z);
    const h = (9 + rnd() * 4.5) * s;
    const r = (1.35 + rnd() * 0.45) * s;
    trees.push({ model: 'cypress', x, y, z, s, h, r, color: pick(rnd, CYPRESS) });
    shadows.push({ x: x + 2.2, z: z - 1.4, r: 3.4 * s, a: 0.3 });
    colliders.push({ x, y: y + h * 0.22, z, r: r * 0.95 });
    colliders.push({ x, y: y + h * 0.5, z, r: r * 0.8 });
    colliders.push({ x, y: y + h * 0.78, z, r: r * 0.52 });
    canopies.push({ x, y: y + h * 0.55, z, r: r * 1.15, h: h * 0.7, colors: CYPRESS });
  };

  const bush = (x, z, s) => {
    const y = groundHeight(x, z);
    const r = (0.8 + rnd() * 0.9) * s;
    blobs.push({ x, y: y + r * 0.55, z, r, color: pick(rnd, BUSH) });
    shadows.push({ x, z, r: r * 1.5, a: 0.22 });
  };

  // --- orchard rows flanking the route -------------------------------------
  const s0 = ROUTE.samples.find((s) => s.p.z < -268).s;
  const s1 = ROUTE.samples.find((s) => s.p.z < -478).s;
  for (const side of [-1, 1]) {
    for (const off of [14, 27, 41]) {
      let next = s0 + rnd() * 6;
      for (const smp of ROUTE.samples) {
        if (smp.s < next) continue;
        next = smp.s + 12 + rnd() * 3.5;
        if (smp.s > s1) break;
        const nx = -smp.dir.z;
        const nz = smp.dir.x;
        const x = smp.p.x + nx * off * side + (rnd() - 0.5) * 2.4;
        const z = smp.p.z + nz * off * side + (rnd() - 0.5) * 2.4;
        const zn = zoneAt(x, z);
        if (zn.orchard < 0.4 || zn.rd < 30 || zn.pathD < 6.5) continue;
        tree('orchard-apple-tree', x, z, 1.5 + rnd() * 0.45);
      }
    }
  }
  // big oaks framing the dive through the orchard
  for (const s of [352, 398, 444, 490]) {
    for (const side of [-1, 1]) {
      const smp = sampleRouteS(s);
      const nx = -smp.dir.z;
      const nz = smp.dir.x;
      const x = smp.p.x + nx * 13 * side;
      const z = smp.p.z + nz * 13 * side;
      if (zoneAt(x, z).rd < 30) continue;
      tree('oak-tree', x, z, 2.3);
    }
  }

  // --- the big oak beside the take-off ---------------------------------------
  tree('oak-tree', -17, -19, 2.9);

  // --- trees along the road on the plain ------------------------------------
  {
    let side = 1;
    for (let s = 70; s < 560; s += 52 + rnd() * 20) {
      const p = sampleAtS(roadMain, s);
      const x = p.x - p.tz * 8 * side;
      const z = p.z + p.tx * 8 * side;
      side = -side;
      if (routeDistXZ(x, z) < 11) continue;
      const zn = zoneAt(x, z);
      if (zn.rd < 30) continue;
      tree('oak-tree', x, z, 1.5 + rnd() * 0.45);
    }
    tree('oak-tree', -38, -655, 1.8);
    tree('oak-tree', 36, -628, 1.7);
  }

  // --- grey-green trees scattered over the hills ----------------------------
  for (let i = 0; i < 260; i++) {
    const x = -330 + rnd() * 600;
    const z = -1180 + rnd() * 620;
    const zn = zoneAt(x, z);
    if (zn.wheat > 0.25 || zn.lavender > 0.25 || zn.rd < 28 || zn.pathD < 7 || zn.far > 0) continue;
    if (routeDistXZ(x, z) < 12) continue;
    if (Math.hypot(x - MANOR.x, z - MANOR.z) < 40) continue;
    tree('oak-tree', x, z, 0.85 + rnd() * 0.45, 'olive');
  }

  // --- cypresses -------------------------------------------------------------
  {
    let side = 1;
    for (let s = 24; s < roadHill.total - 20; s += 19 + rnd() * 6) {
      const p = sampleAtS(roadHill, s);
      const x = p.x - p.tz * 6.2 * side;
      const z = p.z + p.tx * 6.2 * side;
      side = -side;
      if (routeDistXZ(x, z) < 8.5) continue;
      cypress(x, z, 0.9 + rnd() * 0.35);
    }
    for (let s = 520; s < 760; s += 26 + rnd() * 10) {
      const p = sampleAtS(roadMain, s);
      cypress(p.x - p.tz * 6.5, p.z + p.tx * 6.5, 0.9 + rnd() * 0.4);
    }
    for (const [dx, dz] of [[-30, -30], [30, -28], [34, 12], [-34, 16]]) {
      cypress(MANOR.x + dx, MANOR.z + dz, 1.0 + rnd() * 0.3);
    }
    for (let i = 0; i < 40; i++) {
      const x = -300 + rnd() * 560;
      const z = -1150 + rnd() * 500;
      const zn = zoneAt(x, z);
      if (zn.rd < 30 || zn.pathD < 8 || routeDistXZ(x, z) < 12 || zn.far > 0) continue;
      if (Math.hypot(x - MANOR.x, z - MANOR.z) < 46) continue;
      cypress(x, z, 0.85 + rnd() * 0.5);
    }
  }

  // --- bushes along the banks and around the village -------------------------
  for (let i = 0; i < 520; i++) {
    const x = -300 + rnd() * 560;
    const z = -1200 + rnd() * 1250;
    const zn = zoneAt(x, z);
    if (zn.rd < 19 || zn.rd > 31 || zn.pathD < 5) continue;
    if (routeDistXZ(x, z) < 7) continue;
    bush(x, z, 0.8 + rnd() * 0.9);
  }
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 30 + rnd() * 12;
    bush(MANOR.x + Math.cos(a) * r, MANOR.z + Math.sin(a) * r, 0.9 + rnd() * 0.7);
  }
  for (let i = 0; i < 210; i++) {
    const x = -260 + rnd() * 500;
    const z = -900 + rnd() * 900;
    const zn = zoneAt(x, z);
    if (zn.wheat > 0.3 || zn.lavender > 0.3 || zn.pathD < 6 || zn.rd < 24 || zn.far > 0) continue;
    if (routeDistXZ(x, z) < 9) continue;
    bush(x, z, 0.7 + rnd() * 0.8);
  }

  return { trees, blobs, shadows, colliders, canopies };
}

function blobGeometry(detail) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const k =
      1 +
      0.16 * Math.sin(v.x * 5.1 + 1.3) * Math.cos(v.z * 4.7 - 0.6) +
      0.1 * Math.sin(v.y * 7.3 + v.x * 3.1) +
      0.07 * Math.sin(v.z * 11.0 + v.y * 6.0);
    v.multiplyScalar(k);
    p.setXYZ(i, v.x, v.y, v.z);
    n.setXYZ(i, v.x, v.y, v.z);
  }
  n.needsUpdate = true;
  return g;
}

function cypressGeometry() {
  const g = new THREE.ConeGeometry(1, 1, 10, 8, false);
  g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const t = v.y;
    const flame = Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08)), 0.55);
    const wob = 1 + 0.16 * Math.sin(t * 14.0 + Math.atan2(v.z, v.x) * 2.0);
    const k = (0.35 + 0.65 * flame) * wob;
    p.setXYZ(i, v.x * k, v.y, v.z * k);
  }
  g.computeVertexNormals();
  return g;
}

const BLOB_VERT = /* glsl */ `
${CLOUD_GLSL}
varying vec3 vN;
varying vec3 vL;
varying vec3 vCol;
varying float vSeed;
varying float vCloud;
varying float vFogDepth;
void main() {
  #ifdef USE_INSTANCING
    mat4 im = instanceMatrix;
  #else
    mat4 im = mat4(1.0);
  #endif
  vec3 s2 = vec3(dot(im[0].xyz, im[0].xyz), dot(im[1].xyz, im[1].xyz), dot(im[2].xyz, im[2].xyz));
  vec4 wp = modelMatrix * im * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * mat3(im) * (normal / s2));
  vL = normalize(position);
  vCol = vec3(1.0);
  #ifdef USE_INSTANCING_COLOR
    vCol = instanceColor;
  #endif
  vSeed = fract(im[3].x * 0.371 + im[3].z * 0.513);
  vCloud = cloudShade(im[3].xz);
  vec4 mv = viewMatrix * wp;
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const BLOB_FRAG = /* glsl */ `
uniform sampler2D uStroke;
uniform vec3 uSun;
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec3 vN;
varying vec3 vL;
varying vec3 vCol;
varying float vSeed;
varying float vCloud;
varying float vFogDepth;
void main() {
  vec3 n = normalize(vL);
  float ang = atan(n.z, n.x);
  float rad = acos(clamp(n.y, -1.0, 1.0));
  vec2 uv = vec2(rad * 0.55 + vSeed * 5.0, ang * 0.6366 + vSeed * 3.0);
  float s1 = texture2D(uStroke, uv).r;
  float s2 = texture2D(uStroke, uv * 2.3 + 0.41).r;
  float dab = smoothstep(0.62, 0.97, s1 * 0.7 + s2 * 0.3);
  vec3 col = vCol * mix(0.76, 1.16, dab);
  float ndl = dot(normalize(vN), uSun);
  float lit = smoothstep(-0.55, 0.8, ndl) * (1.0 - 0.36 * vCloud);
  col *= mix(vec3(0.58, 0.56, 0.78), vec3(1.08, 1.05, 1.0), lit);
  col += vec3(1.0, 0.95, 0.82) * smoothstep(0.7, 1.0, dab) * lit * 0.15;
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
  col = mix(col, uFogColor, fog);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Standard material with the same brush-stroke dabs the bushes and the meadow use, so kit trees sit in the same paint. */
function strokeMaterial(tex, params) {
  const mat = new THREE.MeshStandardMaterial(params);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uStroke = { value: tex.stroke };
    shader.uniforms.uCloudOff = CLOUD_OFF;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTreeWorld;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 treeWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          treeWp = instanceMatrix * treeWp;
        #endif
        vTreeWorld = (modelMatrix * treeWp).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uStroke;\nvarying vec3 vTreeWorld;\n${CLOUD_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 tuv = vTreeWorld.xz * 0.085 + vec2(vTreeWorld.y * 0.06, vTreeWorld.y * 0.035);
        float ts1 = texture2D(uStroke, tuv).r;
        float ts2 = texture2D(uStroke, tuv * 2.3 + 0.41).r;
        float dab = smoothstep(0.62, 0.97, ts1 * 0.7 + ts2 * 0.3);
        diffuseColor.rgb *= mix(0.76, 1.2, dab);
        diffuseColor.rgb += vec3(0.05, 0.045, 0.0) * dab;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.78, 0.94), cloudShade(vTreeWorld.xz));`);
  };
  return mat;
}

function leafTint(c) {
  if (c.g > c.r * 0.95 && c.g > c.b * 1.1) {
    c.r = clamp01(c.r * 1.35 + 0.02);
    c.g = clamp01(c.g * 1.28 + 0.02);
    c.b = clamp01(c.b * 1.05);
  }
}

function oliveTint(c) {
  const l = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
  if (c.g > c.b * 1.1) {
    c.r = clamp01(l + (c.r - l) * 0.45 + 0.05);
    c.g = clamp01(l + (c.g - l) * 0.45 + 0.06);
    c.b = clamp01(l + (c.b - l) * 0.45 + 0.03);
  }
}

/** Build the tree and bush meshes for a plan. Returns { group, colliders }. */
export function buildFlora(plan, tex) {
  const group = new THREE.Group();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();

  const blobMat = new THREE.ShaderMaterial({
    uniforms: {
      uStroke: { value: tex.stroke },
      uSun: { value: SUN_DIR },
      uFogColor: { value: FOG_COLOR },
      uFogDensity: { value: FOG_DENSITY },
      uCloudOff: CLOUD_OFF,
    },
    vertexShader: BLOB_VERT,
    fragmentShader: BLOB_FRAG,
  });
  if (plan.blobs.length) {
    const mesh = new THREE.InstancedMesh(blobGeometry(1), blobMat, plan.blobs.length);
    plan.blobs.forEach((b, i) => {
      e.set(b.x * 0.37, b.z * 0.51, b.y * 0.29);
      q.setFromEuler(e);
      pos.set(b.x, b.y, b.z);
      scl.set(b.r, b.r * 0.86, b.r);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, col.set(b.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  const kitTrees = plan.trees.filter((t) => t.model !== 'cypress');
  const groups = new Map();
  for (const t of kitTrees) {
    const k = `${t.model}|${t.variant}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const treeMat = strokeMaterial(tex, { vertexColors: true, flatShading: true, roughness: 0.86, metalness: 0 });
  for (const [k, list] of groups) {
    const [model, variant] = k.split('|');
    const geo = kitGeometry(model, { recolor: variant === 'olive' ? oliveTint : leafTint, tag: variant });
    const mesh = new THREE.InstancedMesh(geo, treeMat, list.length);
    list.forEach((t, i) => {
      e.set(0, t.rot, 0);
      q.setFromEuler(e);
      pos.set(t.x, t.y - 0.15, t.z);
      scl.setScalar(t.s);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(i, m);
      const v = 0.92 + ((i * 37) % 17) / 100;
      mesh.setColorAt(i, col.setRGB(v, v, v * 0.97));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  const cyp = plan.trees.filter((t) => t.model === 'cypress');
  if (cyp.length) {
    const cypMesh = new THREE.InstancedMesh(cypressGeometry(), strokeMaterial(tex, { map: tex.canopyGreen, roughness: 0.82 }), cyp.length);
    cyp.forEach((t, i) => {
      e.set(0, t.x * 1.7, 0);
      q.setFromEuler(e);
      pos.set(t.x, t.y - 0.2, t.z);
      scl.set(t.r, t.h, t.r);
      m.compose(pos, q, scl);
      cypMesh.setMatrixAt(i, m);
      cypMesh.setColorAt(i, col.set(t.color));
    });
    cypMesh.instanceMatrix.needsUpdate = true;
    if (cypMesh.instanceColor) cypMesh.instanceColor.needsUpdate = true;
    cypMesh.frustumCulled = false;
    group.add(cypMesh);
  }

  return { group, colliders: plan.colliders };
}
