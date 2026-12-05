import * as THREE from 'three';
import { KIT } from './kit-data.js';
import { CLOUD_GLSL, CLOUD_OFF } from './light.js';

const cache = new Map();

function bytes(b64) {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

/** Merge the named parts of a kit asset into one flat-shaded, vertex-coloured geometry. */
export function kitGeometry(id, { parts = null, recolor = null, scale = 1, tag = '' } = {}) {
  const key = `${id}|${parts ? parts.join(',') : '*'}|${scale}|${tag}`;
  if (cache.has(key)) return cache.get(key);
  const list = KIT[id];
  if (!list) throw new Error(`unknown kit asset: ${id}`);
  const sel = parts ? list.filter((p) => parts.includes(p.name)) : list;
  let nv = 0, ni = 0;
  for (const p of sel) {
    nv += bytes(p.p).length / 6;
    ni += bytes(p.i).length / 2;
  }
  const pos = new Float32Array(nv * 3);
  const col = new Float32Array(nv * 3);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const p of sel) {
    const q = new Uint16Array(bytes(p.p).buffer);
    const c = bytes(p.c);
    const ii = bytes(p.i);
    const wide = p.tris * 3 > 65535 && ii.length / 2 > 65535;
    const ix = wide ? new Uint32Array(ii.buffer) : new Uint16Array(ii.buffer);
    const n = q.length / 3;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        const span = p.max[k] - p.min[k] || 1;
        pos[(vo + i) * 3 + k] = (p.min[k] + (q[i * 3 + k] / 65535) * span) * scale;
        col[(vo + i) * 3 + k] = c[i * 3 + k] / 255;
      }
    }
    for (let i = 0; i < ix.length; i++) idx[io + i] = vo + ix[i];
    vo += n;
    io += ix.length;
  }

  if (recolor) {
    const nrm = new Float32Array(nv * 3);
    for (let t = 0; t < ni; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      for (const k of [a, b, c]) { nrm[k] = nx; nrm[k + 1] = ny; nrm[k + 2] = nz; }
    }
    const tmp = new THREE.Color();
    for (let i = 0; i < nv; i++) {
      tmp.setRGB(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]);
      recolor(tmp, nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2], pos[i * 3 + 1] / scale);
      col[i * 3] = tmp.r;
      col[i * 3 + 1] = tmp.g;
      col[i * 3 + 2] = tmp.b;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  cache.set(key, g);
  return g;
}

export function kitParts(id) {
  return KIT[id].map((p) => ({ name: p.name, pivot: p.pivot, min: p.min, max: p.max }));
}

export function kitSize(id, scale = 1) {
  const b = new THREE.Box3();
  for (const p of KIT[id]) {
    b.expandByPoint(new THREE.Vector3(p.min[0], p.min[1], p.min[2]));
    b.expandByPoint(new THREE.Vector3(p.max[0], p.max[1], p.max[2]));
  }
  const s = b.getSize(new THREE.Vector3()).multiplyScalar(scale);
  return { w: s.x, h: s.y, d: s.z, cx: (b.min.x + b.max.x) / 2 * scale, cz: (b.min.z + b.max.z) / 2 * scale };
}

let kitMat = null;
export function kitMaterial() {
  if (!kitMat) {
    kitMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.86, metalness: 0 });
    kitMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCloudOff = CLOUD_OFF;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vKitWorld;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 kitWp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            kitWp = instanceMatrix * kitWp;
          #endif
          vKitWorld = (modelMatrix * kitWp).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vKitWorld;\n${CLOUD_GLSL}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.78, 0.94), cloudShade(vKitWorld.xz));`);
    };
  }
  return kitMat;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

/**
 * placements: [{ x, y, z, ry, s, tint: [r,g,b] }]
 * Returns an InstancedMesh; the geometry is shared through the cache.
 */
export function kitInstances(id, placements, opts = {}) {
  const geo = kitGeometry(id, opts);
  const mesh = new THREE.InstancedMesh(geo, kitMaterial(), placements.length);
  placements.forEach((pl, i) => {
    _e.set(pl.rx || 0, pl.ry || 0, pl.rz || 0, 'YXZ');
    _q.setFromEuler(_e);
    _p.set(pl.x, pl.y, pl.z);
    _s.setScalar(pl.s || 1);
    mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
    const t = pl.tint;
    mesh.setColorAt(i, t ? _c.setRGB(t[0], t[1], t[2]) : _c.setRGB(1, 1, 1));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}
