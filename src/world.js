import * as THREE from 'three';
import { clamp, lerp, smoothstep, fbm2, ridge2, hash2, distToSegment, wrapAngle } from './util.js';

// ---------------------------------------------------------------------------
// Layout constants. X = east, Z = south, flight heads toward -Z.
// ---------------------------------------------------------------------------
export const SUN_DIR = new THREE.Vector3(0.42, 0.74, 0.52).normalize();
export const FOG_COLOR = new THREE.Color(0xc6ddf0);
export const FOG_DENSITY = 0.00042;

export const WORLD = { cx: -20, cz: -650, hx: 460, hz: 850 };
export const MANOR = { x: -92, z: -938, y: 40, rot: 0.32 };
export const ORCHARD = { x: 46, z: -370, rx: 70, rz: 95 };
export const RAINBOW = { x: -110, y: -30, z: -2100, r: 620 };

/** Water surface height; flat near the bridge, rising gently upstream (north). */
export const waterY = (z) => -1.0 + Math.max(0, -700 - z) * 0.022;

export const BRIDGE = {
  x: 0,
  z: -640,
  baseY: waterY(-640),
  halfLen: 25,
  halfWidth: 4.6,
  archR: 7.5,
  archX: 9.5,
  spring: 1.0, // arch springing height above baseY
  deck: 10.5, // deck top above baseY
  parapet: 1.3,
};

const RIVER_CTRL = [
  [160, -1230], [125, -1090], [95, -950], [50, -830], [18, -745], [2, -680],
  [0, -640], [0, -600], [10, -545], [45, -490], [110, -450], [220, -430],
  [380, -440], [600, -470], [900, -500],
];

const ROAD_MAIN_CTRL = [
  [-8, 130], [-14, 40], [-17, -40], [-27, -130], [-20, -215], [2, -285],
  [26, -345], [38, -410], [22, -470], [-8, -535], [-25, -590], [-30, -628],
  [-25, -640], [25, -640], [48, -650], [92, -690], [150, -755], [240, -810], [420, -860],
];

const ROAD_HILL_CTRL = [
  [-26, -641], [-44, -672], [-58, -730], [-66, -790], [-80, -850], [-96, -892], [-94, -912],
];

// Flight route: [x, y, z]. Free flight, this is only the suggested line.
const ROUTE_CTRL = [
  [0, 6.2, 70],
  [0, 6.0, 0],
  [-12, 5.6, -105],
  [2, 6.6, -225],
  [34, 12.0, -315],
  [55, 13.6, -405],
  [36, 9.5, -505],
  [11, 4.6, -590],
  [9.5, 3.9, -640],
  [11, 4.6, -700],
  [-8, 17, -758],
  [-40, 34, -830],
  [-74, 47, -890],
  [-92, 60, -938],
  [-105, 64, -1010],
  [-110, 68, -1100],
  [-100, 72, -1250],
  [-96, 75, -1390],
];

// ---------------------------------------------------------------------------
// Polyline helpers with a spatial hash (fast nearest-distance queries).
// ---------------------------------------------------------------------------
const CELL = 48;

function buildPolyline(ctrl, samples, pad) {
  const curve = new THREE.CatmullRomCurve3(
    ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    'centripetal'
  );
  const pts = curve.getSpacedPoints(samples);
  const segs = [];
  const grid = new Map();
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, s, len });
    s += len;
    const x0 = Math.floor((Math.min(a.x, b.x) - pad) / CELL);
    const x1 = Math.floor((Math.max(a.x, b.x) + pad) / CELL);
    const z0 = Math.floor((Math.min(a.z, b.z) - pad) / CELL);
    const z1 = Math.floor((Math.max(a.z, b.z) + pad) / CELL);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const k = gx * 4096 + gz;
        let arr = grid.get(k);
        if (!arr) grid.set(k, (arr = []));
        arr.push(i);
      }
    }
  }
  const total = s;
  const query = (x, z) => {
    const arr = grid.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
    if (!arr) return Infinity;
    let best = Infinity;
    for (let n = 0; n < arr.length; n++) {
      const g = segs[arr[n]];
      const d = distToSegment(x, z, g.ax, g.az, g.bx, g.bz);
      if (d < best) best = d;
    }
    return best;
  };
  return { pts, segs, query, total };
}

export const river = buildPolyline(RIVER_CTRL, 320, 48);
export const roadMain = buildPolyline(ROAD_MAIN_CTRL, 520, 10);
export const roadHill = buildPolyline(ROAD_HILL_CTRL, 160, 10);

export const riverDist = (x, z) => river.query(x, z);
export const roadDist = (x, z) => Math.min(roadMain.query(x, z), roadHill.query(x, z));

/** River centre samples with tangent + water height, used to build the water ribbon. */
export const riverSamples = river.pts.map((p, i) => {
  const a = river.pts[Math.max(0, i - 1)];
  const b = river.pts[Math.min(river.pts.length - 1, i + 1)];
  const tx = b.x - a.x;
  const tz = b.z - a.z;
  const l = Math.hypot(tx, tz) || 1;
  return { x: p.x, z: p.z, y: waterY(p.z), tx: tx / l, tz: tz / l };
});

// ---------------------------------------------------------------------------
// Flight route samples (used for seed placement, checkpoints, progress).
// ---------------------------------------------------------------------------
const routeCurve = new THREE.CatmullRomCurve3(
  ROUTE_CTRL.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  false,
  'centripetal'
);
export const ROUTE = (() => {
  const pts = routeCurve.getSpacedPoints(560);
  let s = 0;
  const samples = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const dir = new THREE.Vector3().subVectors(b, a).normalize();
    if (i > 0) s += p.distanceTo(pts[i - 1]);
    return { p: p.clone(), dir, s, yaw: Math.atan2(dir.x, -dir.z) };
  });
  return { samples, length: s, curve: routeCurve };
})();

/** Cheap 2D distance from a point to the flight route (spatial hash over every 3rd sample). */
const ROUTE_GRID = (() => {
  const cell = 48;
  const map = new Map();
  ROUTE.samples.forEach((sm, i) => {
    if (i % 3) return;
    for (let gx = Math.floor((sm.p.x - 48) / cell); gx <= Math.floor((sm.p.x + 48) / cell); gx++) {
      for (let gz = Math.floor((sm.p.z - 48) / cell); gz <= Math.floor((sm.p.z + 48) / cell); gz++) {
        const k = gx * 8192 + gz;
        let a = map.get(k);
        if (!a) map.set(k, (a = []));
        a.push(sm.p);
      }
    }
  });
  return { cell, map };
})();

export function routeDistXZ(x, z) {
  const a = ROUTE_GRID.map.get(Math.floor(x / ROUTE_GRID.cell) * 8192 + Math.floor(z / ROUTE_GRID.cell));
  if (!a) return Infinity;
  let best = Infinity;
  for (let i = 0; i < a.length; i++) {
    const dx = a[i].x - x;
    const dz = a[i].z - z;
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/** Same query with a wider reach, also returning the route height at the nearest point. */
const ROUTE_GRID_WIDE = (() => {
  const cell = 64;
  const map = new Map();
  ROUTE.samples.forEach((sm, i) => {
    if (i % 3) return;
    for (let gx = Math.floor((sm.p.x - 128) / cell); gx <= Math.floor((sm.p.x + 128) / cell); gx++) {
      for (let gz = Math.floor((sm.p.z - 128) / cell); gz <= Math.floor((sm.p.z + 128) / cell); gz++) {
        const k = gx * 8192 + gz;
        let a = map.get(k);
        if (!a) map.set(k, (a = []));
        a.push(sm.p);
      }
    }
  });
  return { cell, map };
})();

export function routeReach(x, z) {
  const a = ROUTE_GRID_WIDE.map.get(Math.floor(x / ROUTE_GRID_WIDE.cell) * 8192 + Math.floor(z / ROUTE_GRID_WIDE.cell));
  if (!a) return null;
  let best = Infinity;
  let y = 0;
  for (let i = 0; i < a.length; i++) {
    const dx = a[i].x - x;
    const dz = a[i].z - z;
    const d = dx * dx + dz * dz;
    if (d < best) {
      best = d;
      y = a[i].y;
    }
  }
  return { d: Math.sqrt(best), y };
}

export function routeProgress(pos) {
  let best = 0;
  let bestD = Infinity;
  const arr = ROUTE.samples;
  for (let i = 0; i < arr.length; i++) {
    const dx = arr[i].p.x - pos.x;
    const dy = arr[i].p.y - pos.y;
    const dz = arr[i].p.z - pos.z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return { index: best, dist: Math.sqrt(bestD), s: arr[best].s };
}

// ---------------------------------------------------------------------------
// Terrain height (analytic, defined everywhere).
// ---------------------------------------------------------------------------
function sdBox(px, pz, hx, hz) {
  const dx = Math.abs(px) - hx;
  const dz = Math.abs(pz) - hz;
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
}

const RAINBOW_ANG = Math.atan2(RAINBOW.z - WORLD.cz, RAINBOW.x - WORLD.cx);

export function heightAt(x, z) {
  // rolling ground
  let h =
    2.2 * Math.sin(x * 0.011 + 1.3) * Math.cos(z * 0.012 - 0.4) +
    1.3 * Math.sin(x * 0.027 + z * 0.019 + 0.7) +
    0.6 * Math.sin(x * 0.061 - z * 0.047) +
    0.22 * Math.sin(x * 0.13 + z * 0.11);

  // the manor hill
  {
    const dx = (x - MANOR.x) / 240;
    const dz = (z - MANOR.z) / 170;
    h += 42 * Math.exp(-(dx * dx + dz * dz));
  }
  // secondary hills for a layered middle distance
  {
    const dx = (x - 190) / 170;
    const dz = (z + 300) / 190;
    h += 15 * Math.exp(-(dx * dx + dz * dz));
    const ex = (x + 270) / 200;
    const ez = (z + 520) / 220;
    h += 20 * Math.exp(-(ex * ex + ez * ez));
    const fx = (x - 260) / 210;
    const fz = (z + 930) / 200;
    h += 30 * Math.exp(-(fx * fx + fz * fz));
  }
  // flat terrace for the manor
  {
    const d = Math.hypot(x - MANOR.x, z - MANOR.z);
    h = lerp(MANOR.y, h, smoothstep(36, 74, d));
  }
  // river channel
  const rd = riverDist(x, z);
  if (rd < 40) {
    const wi = waterY(z);
    const t = smoothstep(9, 30, rd);
    const natural = Math.max(h, wi + 0.5 + 2.5 * t);
    h = wi - 1.8 + (natural - (wi - 1.8)) * t;
  }
  // far mountains, with a valley left open toward the rainbow
  const d = sdBox(x - WORLD.cx, z - WORLD.cz, WORLD.hx - 60, WORLD.hz - 60);
  if (d > 140) {
    const far = smoothstep(140, 2000, d);
    const ang = Math.atan2(z - WORLD.cz, x - WORLD.cx);
    const da = wrapAngle(ang - RAINBOW_ANG);
    const gap = 1 - 0.78 * Math.exp(-(da * da) / (0.24 * 0.24));
    h += gap * (far * (70 + 430 * ridge2(x * 0.0011 + 3.1, z * 0.0011 - 1.7)) + far * far * 260);
  }
  return h;
}

const _n = new THREE.Vector3();
export function normalAt(x, z, out = _n) {
  const e = 1.4;
  const hx = heightAt(x + e, z) - heightAt(x - e, z);
  const hz = heightAt(x, z + e) - heightAt(x, z - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}

// ---------------------------------------------------------------------------
// Baked height grid for fast gameplay queries (bilinear).
// ---------------------------------------------------------------------------
const BAKE = { x0: -420, z0: -1500, step: 2.5, nx: 337, nz: 681 };
let baked = null;

export function bakeHeights() {
  if (baked) return baked;
  const { x0, z0, step, nx, nz } = BAKE;
  const data = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      data[j * nx + i] = heightAt(x0 + i * step, z0 + j * step);
    }
  }
  baked = data;
  return data;
}

export function groundHeight(x, z) {
  const { x0, z0, step, nx, nz } = BAKE;
  const fx = (x - x0) / step;
  const fz = (z - z0) / step;
  if (fx < 0 || fz < 0 || fx >= nx - 1 || fz >= nz - 1) return heightAt(x, z);
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const u = fx - i;
  const v = fz - j;
  const d = baked || bakeHeights();
  const a = d[j * nx + i];
  const b = d[j * nx + i + 1];
  const c = d[(j + 1) * nx + i];
  const e = d[(j + 1) * nx + i + 1];
  return lerp(lerp(a, b, u), lerp(c, e, u), v);
}

// ---------------------------------------------------------------------------
// Ground cover zones.
// ---------------------------------------------------------------------------
const LAVENDER_FIELDS = [
  { x: 78, z: -110, rx: 58, rz: 44 },
  { x: -160, z: -170, rx: 60, rz: 40 },
  { x: -200, z: -760, rx: 70, rz: 55 },
  { x: 120, z: -640, rx: 60, rz: 44 },
];

export function zoneAt(x, z) {
  const rd = riverDist(x, z);
  const pathD = roadDist(x, z);
  const od = Math.hypot((x - ORCHARD.x) / ORCHARD.rx, (z - ORCHARD.z) / ORCHARD.rz);
  const n = fbm2(x * 0.0075 + 11.3, z * 0.0075 - 4.2, 3);

  const plain = smoothstep(-270, -190, z) * smoothstep(340, 250, Math.abs(x));
  const orchard = smoothstep(1.12, 0.92, od);
  let wheat = Math.max(smoothstep(0.37, 0.45, n), plain) * (1 - orchard);
  let lavender = smoothstep(0.35, 0.28, n) * (1 - plain) * (1 - orchard);
  for (const f of LAVENDER_FIELDS) {
    const k = Math.hypot((x - f.x) / f.rx, (z - f.z) / f.rz);
    const m = smoothstep(1.0, 0.86, k);
    lavender = Math.max(lavender, m);
    wheat *= 1 - m;
  }
  const bank = smoothstep(40, 22, rd);
  const path = smoothstep(4.4, 2.2, pathD);
  wheat *= (1 - bank) * (1 - path);
  lavender *= (1 - bank) * (1 - path);
  lavender *= smoothstep(46, 74, Math.hypot(x - MANOR.x, z - MANOR.z));
  const far = sdBox(x - WORLD.cx, z - WORLD.cz, WORLD.hx - 60, WORLD.hz - 60);
  return { wheat, lavender, orchard, bank, path, rd, pathD, far, plain };
}

/** Field bands on the middle-distance hills: gold / green / lavender strips with hedgerows. */
export function fieldBand(x, z) {
  const a = x * 0.82 + z * 0.57;
  const w = 46;
  const idx = Math.floor(a / w);
  const f = a / w - idx;
  const r = hash2(idx, 73);
  return { r, edge: f < 0.07 || f > 0.95 ? 1 : 0 };
}

export const clamp01 = (v) => clamp(v, 0, 1);
