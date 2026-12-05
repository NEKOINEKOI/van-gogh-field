// Converts the Polyfork "Medieval Village Kit" GLB parts (CC BY 4.0) into a compact
// JS module: positions quantised to Uint16 inside each part's bounding box,
// linear vertex colours as Uint8, no normals (the game renders flat facets).
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = resolve(root, 'assets/kit');
const OUT = resolve(root, 'src/kit-data.js');

const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function readGlb(file) {
  const b = readFileSync(file);
  const jl = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jl).toString('utf8'));
  const binStart = 20 + jl + 8;
  const bin = b.subarray(binStart);
  return { json, bin };
}

function accessor(g, index) {
  const a = g.json.accessors[index];
  const bv = g.json.bufferViews[a.bufferView];
  const T = COMP[a.componentType];
  const n = NUM[a.type];
  const off = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const stride = bv.byteStride || T.BYTES_PER_ELEMENT * n;
  const out = new Float64Array(a.count * n);
  const dv = new DataView(g.bin.buffer, g.bin.byteOffset + off);
  for (let i = 0; i < a.count; i++) {
    for (let k = 0; k < n; k++) {
      const o = i * stride + k * T.BYTES_PER_ELEMENT;
      let v;
      switch (a.componentType) {
        case 5126: v = dv.getFloat32(o, true); break;
        case 5125: v = dv.getUint32(o, true); break;
        case 5123: v = dv.getUint16(o, true); break;
        case 5122: v = dv.getInt16(o, true); break;
        case 5121: v = dv.getUint8(o); break;
        default: v = dv.getInt8(o);
      }
      if (a.normalized) v /= T === Int8Array || T === Uint8Array ? 127 : 65535;
      out[i * n + k] = v;
    }
  }
  return { data: out, n, count: a.count };
}

function matMul(a, b) {
  const o = new Array(16).fill(0);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  }
  return o;
}

function nodeMatrix(n) {
  if (n.matrix) return n.matrix.slice();
  const t = n.translation || [0, 0, 0];
  const q = n.rotation || [0, 0, 0, 1];
  const s = n.scale || [1, 1, 1];
  const [x, y, z, w] = q;
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

const b64 = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');

function convert(file) {
  const g = readGlb(file);
  const parts = [];
  const walk = (ni, parent) => {
    const n = g.json.nodes[ni];
    const m = matMul(parent, nodeMatrix(n));
    if (n.mesh !== undefined) {
      const pos = [], col = [], idx = [];
      for (const prim of g.json.meshes[n.mesh].primitives) {
        if (prim.mode !== undefined && prim.mode !== 4) continue;
        const P = accessor(g, prim.attributes.POSITION);
        const C = prim.attributes.COLOR_0 !== undefined ? accessor(g, prim.attributes.COLOR_0) : null;
        const mat = g.json.materials?.[prim.material];
        const f = mat?.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1, 1];
        const base = pos.length / 3;
        for (let i = 0; i < P.count; i++) {
          const x = P.data[i * 3], y = P.data[i * 3 + 1], z = P.data[i * 3 + 2];
          pos.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
          if (C) col.push(C.data[i * C.n] * f[0], C.data[i * C.n + 1] * f[1], C.data[i * C.n + 2] * f[2]);
          else col.push(f[0], f[1], f[2]);
        }
        if (prim.indices !== undefined) {
          const I = accessor(g, prim.indices);
          for (let i = 0; i < I.count; i++) idx.push(base + I.data[i]);
        } else {
          for (let i = 0; i < P.count; i++) idx.push(base + i);
        }
      }
      parts.push({ name: n.name, pivot: [m[12], m[13], m[14]], pos, col, idx });
    }
    for (const c of n.children || []) walk(c, m);
  };
  for (const r of g.json.scenes[g.json.scene || 0].nodes) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

  const out = [];
  for (const p of parts) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.pos.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], p.pos[i + k]);
        max[k] = Math.max(max[k], p.pos[i + k]);
      }
    }
    const q = new Uint16Array(p.pos.length);
    for (let i = 0; i < p.pos.length; i++) {
      const k = i % 3;
      const span = max[k] - min[k] || 1;
      q[i] = Math.round(((p.pos[i] - min[k]) / span) * 65535);
    }
    const c = new Uint8Array(p.col.length);
    for (let i = 0; i < p.col.length; i++) c[i] = Math.max(0, Math.min(255, Math.round(p.col[i] * 255)));
    const idx = p.pos.length / 3 > 65535 ? new Uint32Array(p.idx) : new Uint16Array(p.idx);
    out.push({
      name: p.name,
      pivot: p.pivot.map((v) => +v.toFixed(4)),
      min: min.map((v) => +v.toFixed(4)),
      max: max.map((v) => +v.toFixed(4)),
      tris: p.idx.length / 3,
      p: b64(q),
      c: b64(c),
      i: b64(idx),
    });
  }
  return out;
}

const files = readdirSync(SRC).filter((f) => f.endsWith('.glb')).sort();
const kit = {};
let total = 0;
for (const f of files) {
  const id = f.replace(/-[0-9a-f]{6}\.glb$/, '');
  kit[id] = convert(resolve(SRC, f));
  const tris = kit[id].reduce((s, p) => s + p.tris, 0);
  total += tris;
  const bb = kit[id].reduce((a, p) => [Math.min(a[0], p.min[0]), Math.min(a[1], p.min[1]), Math.min(a[2], p.min[2]), Math.max(a[3], p.max[0]), Math.max(a[4], p.max[1]), Math.max(a[5], p.max[2])], [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]);
  console.log(id.padEnd(24), String(tris).padStart(6), 'tris', 'parts', kit[id].length, 'size', bb.map((v) => v.toFixed(1)).join(' '));
}
console.log('total tris', total, 'parts', files.length);

const body = `// Generated by tools/kit-import.mjs from assets/kit/*.glb
// Polyfork "Medieval Village Kit" (https://polyfork.dev/kit/medieval-village-kit-ca0b43), CC BY 4.0.
export const KIT = ${JSON.stringify(kit)};
`;
writeFileSync(OUT, body);
console.log('wrote', OUT, (body.length / 1024).toFixed(0) + ' KB');
