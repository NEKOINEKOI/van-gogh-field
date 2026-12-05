import * as THREE from 'three';
import { MANOR, groundHeight, routeDistXZ, zoneAt, riverSamples, roadMain, roadHill, waterY } from './world.js';
import { kitGeometry, kitInstances, kitSize, kitParts, kitMaterial } from './kit.js';
import { mulberry32 } from './util.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));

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

/** Daylight pass: slightly brighter, warmer and more saturated than the raw kit colours. */
function warm(c) {
  const l = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
  c.r = clamp01((l + (c.r - l) * 1.1) * 1.1);
  c.g = clamp01((l + (c.g - l) * 1.1) * 1.04);
  c.b = clamp01((l + (c.b - l) * 1.1) * 0.9);
}

function leaf(c) {
  const l = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
  if (c.g > c.r * 0.95 && c.g > c.b * 1.1) {
    c.r = clamp01(c.r * 1.35 + 0.02);
    c.g = clamp01(c.g * 1.28 + 0.02);
    c.b = clamp01(c.b * 1.05);
  } else if (l < 0.25) {
    c.r = clamp01(c.r * 1.2);
    c.g = clamp01(c.g * 1.15);
  }
}

const ROOFED = new Set([
  'thatched-cottage', 'two-story-house', 'village-tavern', 'timber-barn', 'blacksmith-forge',
  'stilted-granary', 'watchtower', 'village-gatehouse', 'windmill', 'water-mill',
]);

/** Warm pass plus terracotta tiles on every sloped face in the upper part of the building. */
function roofTint(h) {
  return (c, nx, ny, nz, y) => {
    warm(c);
    if (ny > 0.3 && y > h * 0.34) {
      const t = 0.86 + 0.26 * Math.min(1, y / h);
      const k = 0.92 + 0.16 * (0.5 + 0.5 * nz);
      c.setRGB(0.80 * t * k, 0.33 * t, 0.17 * t);
    }
  };
}

const SCALE = {
  'thatched-cottage': 2.0,
  'two-story-house': 1.6,
  'village-tavern': 1.35,
  'timber-barn': 2.0,
  'blacksmith-forge': 1.9,
  'stilted-granary': 2.2,
  'watchtower': 1.7,
  'village-gatehouse': 1.8,
  windmill: 1.6,
  'water-mill': 1.6,
  'market-stall': 2.0,
  'village-well': 1.8,
  haystack: 2.2,
  'wooden-cart': 1.8,
  'four-wheel-wagon': 1.6,
  barrel: 1.8,
  'wooden-crate': 1.9,
  'grain-sack': 2.0,
  wheelbarrow: 1.8,
  'water-trough': 1.8,
  'lamp-post': 1.9,
  signpost: 1.8,
  'village-chicken': 2.4,
  'draft-horse': 1.5,
  'flower-planter': 2.0,
  'wooden-fence': 1.8,
  'low-stone-wall': 1.8,
  'path-stone-a': 2.2,
  'path-stone-b': 2.2,
  'dirt-terrain-blob': 1.6,
  'grass-terrain-blob': 1.6,
  bush: 3.0,
  'grass-tuft': 2.6,
  'wheat-plant': 2.2,
  'small-rock': 2.0,
  'tree-stump': 1.8,
  'oak-tree': 1.8,
  'orchard-apple-tree': 1.8,
};

// [asset, dx, dz, ry] relative to the manor terrace centre
const VILLAGE = [
  ['two-story-house', 19, -4, 0.3],
  ['thatched-cottage', 12, 16, -0.4],
  ['blacksmith-forge', 24, 20, 2.6],
  ['watchtower', 26, -22, 0.2],
  ['market-stall', 6, 4, 0.5],
  ['market-stall', 10, 9, -0.3],
  ['village-well', -4, 8, 0.4],
  ['village-tavern', -24, -8, 0.25],
  ['timber-barn', -20, 16, 1.2],
  ['stilted-granary', -9, 27, 0.7],
  ['village-gatehouse', -6, -34, 0.05],
  ['thatched-cottage', 30, -40, 0.9],
  ['thatched-cottage', 32, 38, -0.6],
  ['thatched-cottage', -32, 38, 2.2],
  ['windmill', -38, -46, 0.6],
];

const VILLAGE_TREES = [
  ['oak-tree', 8, -14, 1.9],
  ['oak-tree', -12, -20, 1.7],
  ['oak-tree', 33, 6, 1.7],
  ['oak-tree', -34, 4, 1.8],
  ['oak-tree', 4, 30, 1.6],
  ['orchard-apple-tree', 15, 28, 1.9],
  ['orchard-apple-tree', -16, 4, 1.8],
  ['orchard-apple-tree', 22, -34, 1.8],
  ['orchard-apple-tree', -28, -26, 1.9],
  ['orchard-apple-tree', -14, -44, 1.8],
];

const VILLAGE_PROPS = [
  ['haystack', 30, 8, 0.3], ['haystack', -30, 10, 1.1], ['haystack', -14, 30, 2.0], ['haystack', 36, -14, 0.7],
  ['wooden-cart', 14, -12, 0.9], ['four-wheel-wagon', -12, 2, 2.1],
  ['barrel', -17, -3, 0.2], ['barrel', -16.2, -3.9, 1.2], ['barrel', -18.1, -4.3, 2.2],
  ['wooden-crate', 7.4, 6, 0.4], ['wooden-crate', 8.2, 5.1, 1.3],
  ['grain-sack', -16, 12, 0.3], ['grain-sack', -15.1, 12.8, 1.5], ['grain-sack', -16.7, 13.4, 2.4],
  ['wheelbarrow', 22, 17, 0.8], ['water-trough', -18, 21, 0.2],
  ['lamp-post', 4, 14, 0], ['lamp-post', -6, -2, 1.6], ['lamp-post', 14, -6, 3.1], ['lamp-post', -10, 14, 4.7],
  ['signpost', 5, 36, 0.1],
  ['village-chicken', 10, 20, 0.4], ['village-chicken', 11.2, 21.1, 2.1], ['village-chicken', 9.4, 21.7, 4.0],
  ['draft-horse', -17, 23, 0.6],
  ['flower-planter', 17, -1, 0.3], ['flower-planter', 20.4, -1.6, 0.3], ['flower-planter', -21, -4.6, 0.25], ['flower-planter', -26.5, -4, 0.25],
  ['tree-stump', 28, 26, 0.4], ['tree-stump', -26, 28, 1.9], ['tree-stump', 38, -4, 2.6],
];

// outlying farms, absolute world coordinates
const FARMS = [
  { x: -78, z: -250, items: [['thatched-cottage', 0, 0, 0.4], ['timber-barn', -14, -12, 1.0], ['haystack', 9, -6, 0.5], ['haystack', 12, -2, 1.7], ['haystack', -6, 12, 2.4], ['wooden-cart', 6, 8, 1.2], ['oak-tree', -8, 8, 1.8], ['oak-tree', 14, 10, 1.6]] },
  { x: 190, z: -300, items: [['windmill', 0, 0, -0.5], ['thatched-cottage', 14, 8, 0.9], ['haystack', -10, 6, 0.4], ['haystack', -13, 10, 1.9], ['wooden-fence', -6, -8, 0.2], ['wooden-fence', -2.4, -8.6, 0.2], ['oak-tree', 8, -12, 1.7]] },
  { x: 78, z: -706, items: [['thatched-cottage', 0, 0, -0.6], ['timber-barn', 15, -8, 0.3], ['haystack', -9, 6, 1.0], ['haystack', -12, 2, 2.2], ['water-trough', 7, 9, 0.4], ['wooden-cart', -6, -9, 0.7], ['orchard-apple-tree', 10, 12, 1.8]] },
  { x: 52, z: -215, items: [['thatched-cottage', 0, 0, 0.4], ['timber-barn', 15, -11, 1.0], ['haystack', -9, -6, 0.5], ['haystack', -12, -1, 1.7], ['haystack', 6, 12, 2.4], ['wooden-cart', 8, 7, 1.2], ['oak-tree', -6, 10, 1.8], ['oak-tree', 19, 8, 1.6], ['wooden-fence', -4, 15, 0.1], ['wooden-fence', -0.3, 15.3, 0.1]] },
  { x: 75, z: -520, items: [['stilted-granary', 0, 0, 0.3], ['thatched-cottage', 14, -12, 1.9], ['haystack', -10, 8, 0.8], ['haystack', -13, 3, 2.1], ['wheelbarrow', 6, 9, 0.5], ['grain-sack', 4, -6, 0.2], ['oak-tree', -8, -12, 1.7]] },
  { x: -45, z: -600, items: [['timber-barn', 0, 0, 2.2], ['haystack', 10, -6, 0.4], ['haystack', 12, -1, 1.5], ['wooden-cart', -8, 7, 0.9], ['low-stone-wall', -6, 12, 0.3], ['low-stone-wall', -2.3, 12.4, 0.3], ['oak-tree', -10, -9, 1.7]] },
];

function boxFor(id, x, y, z, ry, s) {
  const k = kitSize(id, s);
  const cos = Math.cos(ry), sin = Math.sin(ry);
  return {
    cx: x + k.cx * cos + k.cz * sin,
    cy: y + k.h / 2,
    cz: z - k.cx * sin + k.cz * cos,
    hx: k.w / 2,
    hy: k.h / 2,
    hz: k.d / 2,
    cos,
    sin,
  };
}

function treeSpheres(id, x, y, z, s) {
  const k = kitSize(id, s);
  const r = Math.max(k.w, k.d) / 2;
  return [
    { x, y: y + k.h * 0.2, z, r: 0.55 * s },
    { x, y: y + k.h * 0.62, z, r: r * 0.78 },
  ];
}

/** Pure data: every placed kit part plus its colliders. */
export function villageLayout() {
  const items = [];
  const boxes = [];
  const spheres = [];
  const add = (id, x, z, ry, s = SCALE[id] || 1, tint = null) => {
    const y = groundHeight(x, z) - 0.05;
    items.push({ id, x, y, z, ry, s, tint });
    if (SCALE[id] !== undefined && kitSize(id, 1).h > 2.4) boxes.push(boxFor(id, x, y, z, ry, s));
    if (id === 'oak-tree' || id === 'orchard-apple-tree') spheres.push(...treeSpheres(id, x, y, z, s));
    return y;
  };

  for (const [id, dx, dz, ry] of VILLAGE) add(id, MANOR.x + dx, MANOR.z + dz, ry);
  for (const [id, dx, dz, s] of VILLAGE_TREES) {
    const x = MANOR.x + dx, z = MANOR.z + dz;
    if (routeDistXZ(x, z) > 8) add(id, x, z, dx * 0.7 + dz * 0.3, s);
  }
  for (const [id, dx, dz, ry] of VILLAGE_PROPS) add(id, MANOR.x + dx, MANOR.z + dz, ry);

  for (const farm of FARMS) {
    for (const [id, dx, dz, ry] of farm.items) add(id, farm.x + dx, farm.z + dz, ry);
  }

  const rnd = mulberry32(9091);
  // plaza ground: dirt blobs, path stones, grass tufts, rocks
  for (let i = 0; i < 12; i++) {
    const a = rnd() * 6.28, r = 6 + rnd() * 20;
    add('dirt-terrain-blob', MANOR.x + Math.cos(a) * r, MANOR.z + Math.sin(a) * r, rnd() * 6.28, 1.3 + rnd() * 0.5);
  }
  for (let i = 0; i < 60; i++) {
    const a = rnd() * 6.28, r = 3 + rnd() * 30;
    add(rnd() < 0.5 ? 'path-stone-a' : 'path-stone-b', MANOR.x + Math.cos(a) * r, MANOR.z + Math.sin(a) * r, rnd() * 6.28, 1.8 + rnd() * 1.2);
  }
  for (let i = 0; i < 26; i++) {
    const a = rnd() * 6.28, r = 14 + rnd() * 26;
    const x = MANOR.x + Math.cos(a) * r, z = MANOR.z + Math.sin(a) * r;
    if (routeDistXZ(x, z) > 5) add('grass-tuft', x, z, rnd() * 6.28, 2.2 + rnd() * 1.2);
  }
  for (let i = 0; i < 14; i++) {
    const a = rnd() * 6.28, r = 16 + rnd() * 24;
    const x = MANOR.x + Math.cos(a) * r, z = MANOR.z + Math.sin(a) * r;
    if (routeDistXZ(x, z) > 6) add('bush', x, z, rnd() * 6.28, 2.4 + rnd() * 1.4);
  }
  for (let i = 0; i < 16; i++) {
    const a = rnd() * 6.28, r = 12 + rnd() * 28;
    const x = MANOR.x + Math.cos(a) * r, z = MANOR.z + Math.sin(a) * r;
    if (routeDistXZ(x, z) > 5) add('small-rock', x, z, rnd() * 6.28, 1.6 + rnd() * 1.6);
  }

  // stone wall + fences framing the village
  for (let i = -4; i <= 4; i++) {
    if (Math.abs(i) < 2) continue;
    add('low-stone-wall', MANOR.x - 6 + i * 3.7, MANOR.z - 34, 0.05, 1.85);
  }
  for (let i = 0; i < 9; i++) {
    const x = MANOR.x - 30 + i * 3.7, z = MANOR.z + 40;
    if (routeDistXZ(x, z) > 6) add('wooden-fence', x, z, 0.02, 1.85);
  }

  // haystacks standing in the wheat, well clear of the flight line
  for (let i = 0; i < 40; i++) {
    const x = -200 + rnd() * 420, z = -560 + rnd() * 620;
    const zn = zoneAt(x, z);
    if (zn.wheat < 0.5 || zn.pathD < 9 || zn.rd < 26) continue;
    if (routeDistXZ(x, z) < 14) continue;
    add('haystack', x, z, rnd() * 6.28, 1.8 + rnd() * 0.9);
  }

  // water mill on the bank closest to the flight line, wheel in the stream
  {
    let best = null;
    for (const p of riverSamples) {
      const nx = -p.tz;
      const nz = p.tx;
      const wi = waterY(p.z);
      for (const sgn of [-1, 1]) {
        let off = 0;
        for (; off < 34; off += 0.5) {
          if (groundHeight(p.x + nx * sgn * off, p.z + nz * sgn * off) >= wi + 0.15) break;
        }
        if (off >= 34) continue;
        const x = p.x + nx * sgn * off;
        const z = p.z + nz * sgn * off;
        const rd = routeDistXZ(x, z);
        if (rd < 45 || rd > 240) continue;
        if (!best || rd < best.rd) best = { x, z, g: groundHeight(x, z), sgn, nx, nz, rd };
      }
    }
    if (best) {
      const ry = Math.atan2(best.nz * best.sgn, -best.nx * best.sgn);
      const y = best.g - 0.8;
      items.push({ id: 'water-mill', x: best.x, y, z: best.z, ry, s: 1.6, tint: null });
      boxes.push(boxFor('water-mill', best.x, y, best.z, ry, 1.6));
    }
  }

  // fences along the plain road, dry-stone walls along the hill road
  for (let s = 80; s < 520; s += 3.7) {
    const p = sampleAtS(roadMain, s);
    const side = Math.floor(s / 74) % 2 ? 1 : -1;
    const x = p.x - p.tz * 5.6 * side;
    const z = p.z + p.tx * 5.6 * side;
    if (routeDistXZ(x, z) < 11 || zoneAt(x, z).rd < 26) continue;
    add('wooden-fence', x, z, Math.atan2(p.tx, p.tz) + Math.PI / 2, 1.85);
  }
  for (let s = 30; s < 300; s += 3.7) {
    const p = sampleAtS(roadHill, s);
    const x = p.x - p.tz * 5.2;
    const z = p.z + p.tx * 5.2;
    if (routeDistXZ(x, z) < 11) continue;
    add('low-stone-wall', x, z, Math.atan2(p.tx, p.tz) + Math.PI / 2, 1.85);
  }

  // boulders and rocks along the banks
  for (let i = 0; i < 70; i++) {
    const p = riverSamples[Math.floor(rnd() * riverSamples.length)];
    const nx = -p.tz;
    const nz = p.tx;
    const side = rnd() < 0.5 ? -1 : 1;
    const off = 16.5 + rnd() * 7;
    const x = p.x + nx * off * side;
    const z = p.z + nz * off * side;
    if (routeDistXZ(x, z) < 7) continue;
    add('small-rock', x, z, rnd() * 6.28, 1.6 + rnd() * 2.6);
  }

  return { items, boxes, spheres };
}

export function buildVillage(layout = villageLayout()) {
  const { items, boxes, spheres } = layout;
  const group = new THREE.Group();
  const mat = kitMaterial();
  const byId = new Map();
  for (const it of items) {
    if (it.id === 'windmill' || it.id === 'water-mill') continue;
    if (!byId.has(it.id)) byId.set(it.id, []);
    byId.get(it.id).push(it);
  }
  for (const [id, list] of byId) {
    const isTree = id === 'oak-tree' || id === 'orchard-apple-tree';
    if (ROOFED.has(id)) {
      group.add(kitInstances(id, list, { recolor: roofTint(kitSize(id, 1).h), tag: 'roof' }));
    } else {
      group.add(kitInstances(id, list, { recolor: isTree ? leaf : warm, tag: isTree ? 'leaf' : 'warm' }));
    }
  }

  const sails = [];
  const wheels = [];
  for (const it of items) {
    if (it.id === 'water-mill') {
      const pivot = kitParts('water-mill').find((p) => p.name === 'wheel-mesh').pivot;
      const root = new THREE.Group();
      root.position.set(it.x, it.y, it.z);
      root.rotation.y = it.ry;
      root.scale.setScalar(it.s);
      root.add(new THREE.Mesh(kitGeometry('water-mill', { parts: ['mill-shell'], recolor: roofTint(kitSize('water-mill', 1).h), tag: 'roof' }), mat));
      const hub = new THREE.Group();
      hub.position.set(pivot[0], pivot[1], pivot[2]);
      const g = kitGeometry('water-mill', { parts: ['wheel-mesh'], recolor: warm, tag: 'warm' }).clone();
      g.translate(-pivot[0], -pivot[1], -pivot[2]);
      hub.add(new THREE.Mesh(g, mat));
      root.add(hub);
      group.add(root);
      wheels.push(hub);
      continue;
    }
    if (it.id !== 'windmill') continue;
    const pivot = kitParts('windmill').find((p) => p.name === 'sails-mesh').pivot;
    const root = new THREE.Group();
    root.position.set(it.x, it.y, it.z);
    root.rotation.y = it.ry;
    root.scale.setScalar(it.s);
    root.add(new THREE.Mesh(kitGeometry('windmill', { parts: ['mill-shell', 'door-mesh'], recolor: roofTint(kitSize('windmill', 1).h), tag: 'roof' }), mat));
    const hub = new THREE.Group();
    hub.position.set(pivot[0], pivot[1], pivot[2]);
    const g = kitGeometry('windmill', { parts: ['sails-mesh'], recolor: warm, tag: 'warm' }).clone();
    g.translate(-pivot[0], -pivot[1], -pivot[2]);
    hub.add(new THREE.Mesh(g, mat));
    root.add(hub);
    group.add(root);
    sails.push(hub);
  }

  return {
    group,
    boxes,
    spheres,
    update(time) {
      for (let i = 0; i < sails.length; i++) sails[i].rotation.z = time * (0.5 + i * 0.07);
      for (const w of wheels) w.rotation.x = time * 0.9;
    },
  };
}
