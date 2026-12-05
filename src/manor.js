import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MANOR } from './world.js';

function box(w, h, d, uvs = 3.2) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, (uv.getX(k) * dims[f][0]) / uvs, (uv.getY(k) * dims[f][1]) / uvs);
    }
  }
  return g;
}

function flatTris(list, uvs = 2.4) {
  const pos = [], uv = [];
  for (const t of list) {
    for (const [p, u, v] of t) {
      pos.push(p[0], p[1], p[2]);
      uv.push(u / uvs, v / uvs);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function gableRoof(W, D, h) {
  const S = Math.hypot(D, h);
  const A = [-W, 0, -D], B = [W, 0, -D], C = [W, 0, D], Dv = [-W, 0, D], E = [-W, h, 0], F = [W, h, 0];
  return flatTris([
    [[Dv, 0, 0], [C, 2 * W, 0], [F, 2 * W, S], [Dv, 0, 0], [F, 2 * W, S], [E, 0, S]],
    [[B, 0, 0], [A, 2 * W, 0], [E, 2 * W, S], [B, 0, 0], [E, 2 * W, S], [F, 0, S]],
    [[A, 0, 0], [Dv, 2 * D, 0], [E, D, h]],
    [[C, 0, 0], [B, 2 * D, 0], [F, D, h]],
  ]);
}

function pyramidRoof(W, D, h) {
  const S = Math.hypot(W, D, h);
  const A = [-W, 0, -D], B = [W, 0, -D], C = [W, 0, D], Dv = [-W, 0, D], P = [0, h, 0];
  return flatTris([
    [[Dv, 0, 0], [C, 2 * W, 0], [P, W, S]],
    [[C, 0, 0], [B, 2 * D, 0], [P, D, S]],
    [[B, 0, 0], [A, 2 * W, 0], [P, W, S]],
    [[A, 0, 0], [Dv, 2 * D, 0], [P, D, S]],
  ]);
}

class Builder {
  constructor() { this.parts = {}; }
  add(key, geo, x = 0, y = 0, z = 0, ry = 0) {
    const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
    geo.applyMatrix4(m);
    (this.parts[key] ||= []).push(geo.index ? geo.toNonIndexed() : geo);
    return this;
  }
  build(mats) {
    const g = new THREE.Group();
    for (const k in this.parts) {
      const geo = mergeGeometries(this.parts[k], false);
      g.add(new THREE.Mesh(geo, mats[k]));
    }
    return g;
  }
}

function addWindows(b, face, c, size, cols, rows, opt = {}) {
  const { sw = 1.0, sh = 1.55, sp = 3.4, vy = 3.6, dy = -0.6, shutters = true, skip = null } = opt;
  const [cx, cy, cz] = c;
  const [w, h, d] = size;
  const sgn = face[0] === '+' ? 1 : -1;
  const onZ = face[1] === 'z';
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < cols; i++) {
      if (skip && skip(i, r)) continue;
      const a = (i - (cols - 1) / 2) * sp;
      const y = cy + dy + (r - (rows - 1) / 2) * vy;
      if (onZ) {
        const z = cz + sgn * (d / 2 + 0.04);
        b.add('glass', box(sw, sh, 0.16), cx + a, y, z);
        if (shutters) {
          for (const s of [-1, 1]) b.add('shutter', box(0.46, sh, 0.1), cx + a + s * (sw / 2 + 0.25), y, z + sgn * 0.03);
        }
      } else {
        const x = cx + sgn * (w / 2 + 0.04);
        b.add('glass', box(0.16, sh, sw), x, y, cz + a);
        if (shutters) {
          for (const s of [-1, 1]) b.add('shutter', box(0.1, sh, 0.46), x + sgn * 0.03, y, cz + a + s * (sw / 2 + 0.25));
        }
      }
    }
  }
}

export function buildManor(tex) {
  const b = new Builder();
  const mats = {
    wall: new THREE.MeshLambertMaterial({ map: tex.stucco, color: '#ffe9bf' }),
    roof: new THREE.MeshLambertMaterial({ map: tex.roof, color: '#e8652a' }),
    roof2: new THREE.MeshLambertMaterial({ map: tex.roof, color: '#c9481f' }),
    stone: new THREE.MeshLambertMaterial({ map: tex.stone, color: '#f0dfb8' }),
    brick: new THREE.MeshLambertMaterial({ map: tex.stone, color: '#d98a5a' }),
    glass: new THREE.MeshLambertMaterial({ color: '#2d4f66' }),
    shutter: new THREE.MeshLambertMaterial({ color: '#3f8f8c' }),
    door: new THREE.MeshLambertMaterial({ color: '#6b3d1f' }),
  };

  b.add('stone', box(50, 2.4, 38, 2.2), 0, -0.2, 0);
  b.add('stone', box(50, 0.9, 0.5), 0, 1.45, -18.75);
  b.add('stone', box(0.5, 0.9, 38), -24.75, 1.45, 0);
  b.add('stone', box(0.5, 0.9, 38), 24.75, 1.45, 0);
  b.add('stone', box(20.5, 0.9, 0.5), -14.75, 1.45, 18.75);
  b.add('stone', box(20.5, 0.9, 0.5), 14.75, 1.45, 18.75);
  b.add('stone', box(8, 0.5, 1.1), 0, 0.75, 19.55);
  b.add('stone', box(8.6, 0.5, 1.1), 0, 0.25, 20.5);
  for (const x of [-4.4, 4.4]) b.add('stone', box(0.9, 2.6, 0.9), x, 1.3, 21.4);

  const mc = [-4, 5.5, -3], ms = [20, 9, 10];
  b.add('wall', box(...ms), ...mc);
  b.add('roof', gableRoof(10.7, 5.7, 3.4), -4, 10, -3);
  b.add('brick', box(1.3, 3.8, 1.3), 2.5, 12.2, -4.4);
  b.add('brick', box(1.3, 3.8, 1.3), -11, 12.2, -1.6);
  b.add('stone', box(1.7, 0.3, 1.7), 2.5, 14.2, -4.4);
  b.add('stone', box(1.7, 0.3, 1.7), -11, 14.2, -1.6);
  b.add('door', box(2.0, 3.2, 0.25), -4, 2.6, 2.1);
  b.add('stone', box(3.2, 0.45, 0.6), -4, 4.45, 2.2);
  b.add('stone', box(3.4, 0.4, 1.3), -4, 1.2, 2.7);
  addWindows(b, '+z', mc, ms, 5, 2, { skip: (i, r) => i === 2 && r === 0 });
  addWindows(b, '-z', mc, ms, 5, 2);
  addWindows(b, '+x', mc, ms, 2, 2);
  addWindows(b, '-x', mc, ms, 2, 2);

  const tc = [-17, 9.5, -7], ts = [7, 17, 7];
  b.add('wall', box(...ts), ...tc);
  b.add('stone', box(7.9, 0.45, 7.9), -17, 17.6, -7);
  b.add('roof2', pyramidRoof(4.4, 4.4, 5.2), -17, 18, -7);
  for (const f of ['+z', '-z', '+x', '-x']) {
    addWindows(b, f, tc, ts, 1, 3, { vy: 4.2, dy: -0.8, sw: 0.9, sh: 1.7 });
  }

  const wc = [12, 4.25, 2], ws = [9, 6.5, 14];
  b.add('wall', box(...ws), ...wc);
  b.add('roof', gableRoof(7.6, 5.1, 2.8), 12, 7.5, 2, Math.PI / 2);
  addWindows(b, '+x', wc, ws, 4, 1, { dy: -0.2 });
  addWindows(b, '-x', wc, ws, 3, 1, { dy: -0.2, skip: (i) => i === 1 });
  addWindows(b, '+z', wc, ws, 2, 1, { dy: -0.2 });
  addWindows(b, '-z', wc, ws, 2, 1, { dy: -0.2 });

  const ac = [-3, 3.5, 7], as = [11, 5, 6];
  b.add('wall', box(...as), ...ac);
  b.add('roof', gableRoof(6.1, 3.6, 2.2), -3, 6, 7);
  addWindows(b, '+z', ac, as, 3, 1, { dy: 0 });
  addWindows(b, '+x', ac, as, 1, 1, { dy: 0 });
  addWindows(b, '-x', ac, as, 1, 1, { dy: 0 });

  const group = b.build(mats);
  group.position.set(MANOR.x, MANOR.y, MANOR.z);
  group.rotation.y = MANOR.rot;

  const cos = Math.cos(MANOR.rot), sin = Math.sin(MANOR.rot);
  const local = [
    [0, -0.2, 0, 25, 1.2, 19],
    [-4, 5.5, -3, 10, 4.5, 5],
    [-4, 11.0, -3, 10.7, 1.1, 5.7],
    [-4, 12.5, -3, 10.7, 0.8, 3.3],
    [-4, 13.3, -3, 10.7, 0.4, 1.3],
    [2.5, 12.4, -4.4, 0.8, 2.0, 0.8],
    [-11, 12.4, -1.6, 0.8, 2.0, 0.8],
    [-17, 9.5, -7, 3.5, 8.5, 3.5],
    [-17, 19.4, -7, 3.6, 1.5, 3.6],
    [-17, 21.6, -7, 2.0, 1.2, 2.0],
    [12, 4.25, 2, 4.5, 3.25, 7],
    [12, 8.3, 2, 5.1, 0.9, 7.6],
    [12, 9.7, 2, 2.8, 0.7, 7.6],
    [-3, 3.5, 7, 5.5, 2.5, 3],
    [-3, 6.7, 7, 6.1, 0.8, 3.6],
  ];
  const boxes = local.map(([x, y, z, hx, hy, hz]) => ({
    cx: MANOR.x + x * cos + z * sin,
    cy: MANOR.y + y,
    cz: MANOR.z - x * sin + z * cos,
    hx, hy, hz, cos, sin,
  }));

  return { group, boxes };
}
