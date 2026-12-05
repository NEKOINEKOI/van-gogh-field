import * as THREE from 'three';
import { clamp, damp, wrapAngle } from './util.js';
import { groundHeight, waterY, riverDist, ROUTE, routeProgress, BRIDGE } from './world.js';
import { bridgeHit } from './bridge.js';

export const TUNE = {
  cruise: 21,
  boost: 34,
  slow: 12,
  maxYaw: 1.05,
  maxPitch: 0.6,
  maxRoll: 0.85,
  clear: 2.3,
  ceiling: 190,
  startS: 65,
  finishS: 1372,
  kick: 15,
  stun: 0.8,
  grace: 0.7,
};

const key = (gx, gz) => (gx + 2048) * 4096 + (gz + 2048);
const _c = { nx: 0, ny: 0, nz: 0, depth: 0 };

export class Colliders {
  constructor() {
    this.cell = 24;
    this.grid = new Map();
    this.boxes = [];
  }
  addSpheres(list) {
    for (const s of list) {
      const k = key(Math.floor(s.x / this.cell), Math.floor(s.z / this.cell));
      let a = this.grid.get(k);
      if (!a) this.grid.set(k, (a = []));
      a.push(s);
    }
  }
  addBoxes(list) { this.boxes.push(...list); }
  probe(x, y, z, r, out) {
    let depth = 0;
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const a = this.grid.get(key(cx + i, cz + j));
        if (!a) continue;
        for (let n = 0; n < a.length; n++) {
          const s = a[n];
          const dx = x - s.x, dy = y - s.y, dz = z - s.z, rr = s.r + r;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2) || 1e-4;
          if (rr - d <= depth) continue;
          depth = rr - d;
          out.nx = dx / d;
          out.ny = dy / d;
          out.nz = dz / d;
        }
      }
    }
    for (const b of this.boxes) {
      const dx = x - b.cx, dy = y - b.cy, dz = z - b.cz;
      if (Math.abs(dy) > b.hy + r || Math.abs(dx) > b.hx + b.hz + r || Math.abs(dz) > b.hx + b.hz + r) continue;
      const lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos;
      const ox = Math.abs(lx) - b.hx, oy = Math.abs(dy) - b.hy, oz = Math.abs(lz) - b.hz;
      const qx = Math.max(ox, 0), qy = Math.max(oy, 0), qz = Math.max(oz, 0);
      const d2 = qx * qx + qy * qy + qz * qz;
      if (d2 >= r * r) continue;
      let nx, ny, nz, dep;
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        nx = (Math.sign(lx) * qx) / d;
        ny = (Math.sign(dy) * qy) / d;
        nz = (Math.sign(lz) * qz) / d;
        dep = r - d;
      } else if (ox >= oy && ox >= oz) {
        nx = Math.sign(lx) || 1; ny = 0; nz = 0; dep = -ox + r;
      } else if (oy >= oz) {
        nx = 0; ny = Math.sign(dy) || 1; nz = 0; dep = -oy + r;
      } else {
        nx = 0; ny = 0; nz = Math.sign(lz) || 1; dep = -oz + r;
      }
      if (dep <= depth) continue;
      depth = dep;
      out.nx = nx * b.cos + nz * b.sin;
      out.ny = ny;
      out.nz = -nx * b.sin + nz * b.cos;
    }
    if (bridgeHit(x, y, z, r)) {
      const e = 0.7;
      let nx = (bridgeHit(x - e, y, z, r) ? 1 : 0) - (bridgeHit(x + e, y, z, r) ? 1 : 0);
      let ny = (bridgeHit(x, y - e, z, r) ? 1 : 0) - (bridgeHit(x, y + e, z, r) ? 1 : 0);
      let nz = (bridgeHit(x, y, z - e, r) ? 1 : 0) - (bridgeHit(x, y, z + e, r) ? 1 : 0);
      if (!nx && !ny && !nz) nz = z > BRIDGE.z ? 1 : -1;
      const l = Math.hypot(nx, ny, nz) || 1;
      if (r > depth) {
        depth = r;
        out.nx = nx / l;
        out.ny = ny / l;
        out.nz = nz / l;
      }
    }
    if (depth <= 0) return null;
    out.depth = depth;
    return out;
  }
  hit(x, y, z, r) {
    return !!this.probe(x, y, z, r, _c);
  }
}

export const NODES = (() => {
  const out = [];
  const arr = ROUTE.samples;
  let next = TUNE.startS;
  for (const sm of arr) {
    if (sm.s >= next) {
      out.push({ p: sm.p.clone(), yaw: sm.yaw, s: sm.s });
      next += 105;
    }
  }
  return out;
})();

export function nodeFor(progress, pos) {
  let best = NODES[0];
  for (const n of NODES) {
    if (n.s <= progress.s - 18) best = n;
  }
  if (progress.dist > 70) {
    let bd = Infinity;
    for (const n of NODES) {
      if (n.s > progress.s + 60) continue;
      const d = n.p.distanceToSquared(pos);
      if (d < bd) { bd = d; best = n; }
    }
  }
  return best;
}

export class Flight {
  constructor(colliders) {
    this.col = colliders;
    this.pos = new THREE.Vector3();
    this.fwd = new THREE.Vector3(0, 0, -1);
    this.kick = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.yawRate = 0;
    this.speed = 0;
    this.turn = 0;
    this.climb = 0;
    this.invuln = 0;
    this.stun = 0;
    this.grace = 0;
    this.rollKick = 0;
    this.progress = { index: 0, dist: 0, s: TUNE.startS };
  }
  place(p, yaw, speed = 0) {
    this.pos.copy(p);
    this.yaw = yaw;
    this.pitch = 0;
    this.roll = 0;
    this.yawRate = 0;
    this.speed = speed;
    this.kick.set(0, 0, 0);
    this.stun = 0;
    this.grace = 0;
    this.rollKick = 0;
    this.updateForward();
  }
  updateForward() {
    const cp = Math.cos(this.pitch);
    this.fwd.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }
  floorAt(x, z) {
    const g = groundHeight(x, z);
    const rd = riverDist(x, z);
    return rd < 24 ? Math.max(g, waterY(z)) : g;
  }
  update(dt, turnIn, climbIn, hold = false, boost = 0) {
    const k = this.stun > 0 ? 0.28 : 1;
    this.turn = damp(this.turn, turnIn * k, 8, dt);
    this.climb = damp(this.climb, climbIn * k, 8, dt);
    this.yawRate = damp(this.yawRate, this.turn * TUNE.maxYaw, 4.6, dt);
    this.yaw = wrapAngle(this.yaw + this.yawRate * dt);
    this.pitch = damp(this.pitch, this.climb * TUNE.maxPitch, 3.8, dt);
    const bank = clamp(this.turn * 0.72 + (this.yawRate / TUNE.maxYaw) * 0.28, -1, 1) * TUNE.maxRoll;
    this.roll = damp(this.roll, bank + this.rollKick, 5.2, dt);
    this.rollKick = damp(this.rollKick, 0, 2.4, dt);
    const glide = TUNE.cruise * (1 - 0.2 * (this.pitch / TUNE.maxPitch));
    const speedT = hold ? 0 : boost > 0 ? TUNE.boost : boost < 0 ? TUNE.slow : glide;
    this.speed = damp(this.speed, speedT, hold ? 0.9 : boost ? 2.4 : 1.9, dt);
    this.updateForward();
    this.pos.addScaledVector(this.fwd, this.speed * dt);
    if (this.kick.lengthSq() > 0.02) {
      this.pos.addScaledVector(this.kick, dt);
      this.kick.multiplyScalar(Math.exp(-3.4 * dt));
    }

    const floor = this.floorAt(this.pos.x, this.pos.z) + TUNE.clear;
    if (this.pos.y < floor + 2.2 && this.pitch < 0.04) {
      this.pitch = damp(this.pitch, 0.04, 6, dt);
    }
    if (this.pos.y < floor) {
      this.pos.y = floor;
      if (this.pitch < 0) this.pitch = damp(this.pitch, 0.02, 14, dt);
    }
    if (this.pos.y > TUNE.ceiling) {
      this.pos.y = TUNE.ceiling;
      if (this.pitch > 0) this.pitch = damp(this.pitch, 0, 10, dt);
    }
    if (this.invuln > 0) this.invuln -= dt;
    if (this.stun > 0) this.stun -= dt;
    if (this.grace > 0) this.grace -= dt;
    this.progress = routeProgress(this.pos);
  }
  contact() {
    const p = this.pos, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const probes = [
      [p.x, p.y, p.z, 1.5],
      [p.x + cy * 2.6, p.y, p.z + sy * 2.6, 0.6],
      [p.x - cy * 2.6, p.y, p.z - sy * 2.6, 0.6],
      [p.x + this.fwd.x * 1.75, p.y + this.fwd.y * 1.75, p.z + this.fwd.z * 1.75, 0.65],
    ];
    let best = null;
    for (const [x, y, z, r] of probes) {
      const c = this.col.probe(x, y, z, r, _c);
      if (c && (!best || c.depth > best.depth)) best = { nx: c.nx, ny: c.ny, nz: c.nz, depth: c.depth };
    }
    return best;
  }
  hitTest() {
    return !!this.contact();
  }
  bump(c) {
    const push = c.depth + 0.4;
    this.pos.x += c.nx * push;
    this.pos.y += c.ny * push;
    this.pos.z += c.nz * push;
    this.kick.set(c.nx, c.ny, c.nz).multiplyScalar(TUNE.kick);

    const cp = Math.cos(this.pitch);
    const fx = Math.sin(this.yaw) * cp, fy = Math.sin(this.pitch), fz = -Math.cos(this.yaw) * cp;
    const dot = fx * c.nx + fy * c.ny + fz * c.nz;
    const side = c.nx * Math.cos(this.yaw) + c.nz * Math.sin(this.yaw);
    let dx = fx, dy = fy, dz = fz;
    if (dot < 0) {
      const k = dot * 1.7;
      dx -= c.nx * k;
      dy -= c.ny * k;
      dz -= c.nz * k;
    }
    dy = clamp(dy + 0.16, -0.3, 0.55);
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    this.yaw = Math.atan2(dx, -dz);
    this.pitch = clamp(Math.asin(dy), -0.35, 0.5);
    this.yawRate = (side >= 0 ? 1 : -1) * 2.3;
    this.rollKick = (side >= 0 ? -1 : 1) * 0.9;
    this.speed *= 0.55;
    this.stun = TUNE.stun;
    this.grace = TUNE.grace;
    this.updateForward();
  }
}

const _d = new THREE.Vector3();
const _l = new THREE.Vector3();

export class ChaseCam {
  constructor(camera) {
    this.cam = camera;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.fov = 62;
    this.snap = true;
    this.shake = 0;
  }
  update(dt, f) {
    const pp = f.pitch * 0.55;
    const cp = Math.cos(pp);
    const fx = Math.sin(f.yaw) * cp, fy = Math.sin(pp), fz = -Math.cos(f.yaw) * cp;
    _d.set(f.pos.x - fx * 6.0, f.pos.y - fy * 6.0 + 2.25, f.pos.z - fz * 6.0);
    const g = Math.max(groundHeight(_d.x, _d.z), riverDist(_d.x, _d.z) < 24 ? waterY(_d.z) : -99) + 1.4;
    if (_d.y < g) _d.y = g;
    _l.set(f.pos.x + f.fwd.x * 6, f.pos.y + f.fwd.y * 6 + 1.0, f.pos.z + f.fwd.z * 6);
    if (this.snap) {
      this.pos.copy(_d);
      this.look.copy(_l);
      this.snap = false;
    } else {
      this.pos.lerp(_d, 1 - Math.exp(-7.5 * dt));
      this.look.lerp(_l, 1 - Math.exp(-11 * dt));
    }
    this.cam.position.copy(this.pos);
    if (this.shake > 0.001) {
      const s = this.shake;
      this.cam.position.x += Math.sin(f.pos.x * 13 + s * 40) * s * 0.5;
      this.cam.position.y += Math.sin(f.pos.z * 17 + s * 31) * s * 0.4;
      this.shake = damp(this.shake, 0, 5, dt);
    }
    this.cam.lookAt(this.look);
    this.cam.rotateZ(-f.roll * 0.2);
    const fovT = 62 + 7 * clamp(-f.pitch / TUNE.maxPitch, 0, 1) + 4 * clamp((f.speed - TUNE.cruise) / 6, 0, 1);
    this.fov = damp(this.fov, fovT, 3, dt);
    if (Math.abs(this.cam.fov - this.fov) > 0.02) {
      this.cam.fov = this.fov;
      this.cam.updateProjectionMatrix();
    }
  }
}
