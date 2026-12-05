import { ROUTE } from '../src/world.js';
import { planFlora } from '../src/flora.js';
import { villageLayout } from '../src/village.js';
import { bridgeHit } from '../src/bridge.js';

const plan = planFlora();
const village = villageLayout();
const boxes = village.boxes;

function boxDist(b, x, y, z) {
  const dx = x - b.cx, dy = y - b.cy, dz = z - b.cz;
  const lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos;
  const qx = Math.max(Math.abs(lx) - b.hx, 0), qy = Math.max(Math.abs(dy) - b.hy, 0), qz = Math.max(Math.abs(lz) - b.hz, 0);
  return Math.hypot(qx, qy, qz);
}

const probes = [[0, 1.35], [2.2, 0.5], [-2.2, 0.5]];
let worst = { d: Infinity };const perKind = {};
let bridgeHits = 0;
const spheres = [...plan.colliders, ...village.spheres];
for (const sm of ROUTE.samples) {
  if (sm.s < 65 || sm.s > 1372) continue;
  const rx = Math.cos(sm.yaw), rz = Math.sin(sm.yaw);
  for (const [lat, r] of probes) {
    const x = sm.p.x + rx * lat, y = sm.p.y, z = sm.p.z + rz * lat;
    for (const c of spheres) {
      const d = Math.hypot(c.x - x, c.y - y, c.z - z) - c.r - r;
      if (d < (perKind.tree ?? Infinity)) perKind.tree = d;
      if (d < worst.d) worst = { d, s: sm.s, kind: 'tree', p: sm.p.toArray(), lat };
    }
    for (const b of boxes) {
      const d = boxDist(b, x, y, z) - r;
      if (d < (perKind.building ?? Infinity)) perKind.building = d;
      if (d < worst.d) worst = { d, s: sm.s, kind: 'building', p: sm.p.toArray(), lat };
    }
    if (bridgeHit(x, y, z, r)) bridgeHits++;
  }
}
console.log('tree colliders:', plan.colliders.length, 'village spheres:', village.spheres.length, 'boxes:', boxes.length);
console.log('worst clearance along the route:', worst.d.toFixed(2), 'at s=' + worst.s?.toFixed(0), worst.kind, 'lat', worst.lat);
console.log('closest tree:', perKind.tree?.toFixed(2), ' closest building:', perKind.building?.toFixed(2));
console.log('bridge hit samples on the route:', bridgeHits);
