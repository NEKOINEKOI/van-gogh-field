import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, damp, lerp, smoothstep } from './util.js';
import { DOG } from './dog-data.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const DEG = Math.PI / 180;
export const GLIDER_SCALE = 0.95;

// One arm per wing, hinged on a hub on the pod's flank; the feathers fan back from the arm.
const HUB_X = 0.78;
const ARM = 3.55;
const FEATHERS = [
  { at: 0.36, phi: 70, L: 1.28, W: 0.86 },
  { at: 0.86, phi: 58, L: 1.48, W: 0.96 },
  { at: 1.4, phi: 46, L: 1.6, W: 1.02 },
  { at: 1.95, phi: 34, L: 1.58, W: 1.0 },
  { at: 2.5, phi: 21, L: 1.3, W: 0.92 },
];

function bytes(b64) {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

/** Rebuilds the Blender-authored dog pilot: one group per GLB node, pivots preserved. */
function dogNodes(mats) {
  const groups = new Map();
  for (const def of DOG) {
    const g = new THREE.Group();
    g.name = def.name;
    g.position.fromArray(def.pivot);
    for (const pr of def.prims) {
      const q = new Uint16Array(bytes(pr.p).buffer);
      const n = q.length / 3;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) pos[i * 3 + k] = pr.min[k] + (q[i * 3 + k] / 65535) * (pr.max[k] - pr.min[k]);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bytes(pr.n).buffer), 3, true));
      geo.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(pr.i).buffer), 1));
      g.add(new THREE.Mesh(geo, mats[pr.mat]));
    }
    groups.set(def.name, g);
  }
  for (const def of DOG) if (def.parent) groups.get(def.parent).add(groups.get(def.name));
  return groups;
}

function capsuleBetween(a, b, r, mat) {
  const d = b.clone().sub(a);
  const len = d.length();
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
  return m;
}

function ellipsoid(rx, ry, rz, mat, x = 0, y = 0, z = 0, seg = 16) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, seg, Math.max(8, seg - 4)), mat);
  m.scale.set(rx, ry, rz);
  m.position.set(x, y, z);
  return m;
}

function hullSection(t) {
  const z = lerp(1.3, -1.55, t);
  let w, d;
  if (t < 0.45) {
    const k = Math.sin((Math.PI / 2) * (t / 0.45));
    w = 0.62 * Math.pow(k, 0.6);
    d = 0.44 * Math.pow(k, 0.65);
  } else {
    const k = Math.cos((Math.PI / 2) * ((t - 0.45) / 0.55));
    w = 0.62 * Math.pow(k, 0.72);
    d = 0.52 * Math.pow(k, 0.8);
  }
  const yRim = 0.2 * Math.pow(2 * t - 1, 2);
  return { z, w, d, yRim };
}

function openingAngle(t) {
  const a = lerp(1.85, Math.PI, smoothstep(0.7, 0.86, t));
  return lerp(a, Math.PI, smoothstep(0.24, 0.1, t));
}

function hullGeometry() {
  const NT = 36, NV = 18;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= NT; i++) {
    const t = i / NT;
    const s = hullSection(t);
    const A = openingAngle(t);
    const yc = s.yRim + s.d * Math.cos(A);
    for (let j = 0; j <= NV; j++) {
      const a = -A + (2 * A * j) / NV;
      pos.push(Math.sin(a) * s.w, yc - Math.cos(a) * s.d, s.z);
      uv.push(t * 3.2, (j / NV) * 2);
    }
  }
  for (let i = 0; i < NT; i++) {
    for (let j = 0; j < NV; j++) {
      const a = i * (NV + 1) + j, b = a + 1, c = a + NV + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Arm centre line measured from the hub: dihedral rise plus sweep back toward the tip. */
function armPoint(x, out = new THREE.Vector3()) {
  const t = x / ARM;
  return out.set(x, 0.46 * Math.pow(t, 1.7), 0.34 * Math.pow(t, 1.6));
}

function armRadius(x) {
  return lerp(0.088, 0.03, Math.pow(clamp(x / ARM, 0, 1), 0.8));
}

function armSlope(x) {
  return (0.46 * 1.7 * Math.pow(x / ARM, 0.7)) / ARM;
}

/** Tube along a curve whose radius follows `radius(u)`; keeps TubeGeometry's analytic normals. */
function taperedTube(pts, radius, radial = 8) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const seg = (pts.length - 1) * 4;
  const g = new THREE.TubeGeometry(curve, seg, 1, radial, false);
  const pos = g.attributes.position;
  const n = radial + 1;
  const c = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(i / seg, c);
    const r = radius(i / seg);
    for (let j = 0; j < n; j++) {
      const k = i * n + j;
      pos.setXYZ(k, c.x + (pos.getX(k) - c.x) * r, c.y + (pos.getY(k) - c.y) * r, c.z + (pos.getZ(k) - c.z) * r);
    }
  }
  return g;
}

// Feather cross-section: [u across the vane, thickness factor]. The two extra points near the
// edges exist only to carry the thin gold rim.
const VANE = [
  [-1, 0], [-0.9, 0.55], [-0.45, 0.9], [0, 1], [0.45, 0.9], [0.9, 0.55], [1, 0], [0.45, -0.55], [0, -0.7], [-0.45, -0.55],
];

function featherShape(L, W, t) {
  const rise = 0.34 + 0.66 * smoothstep(0.0, 0.38, t);
  const u = clamp((t - 0.58) / 0.42, 0, 1);
  const hw = (W / 2) * rise * Math.pow(Math.max(0, 1 - u * u), 0.5);
  const th = 0.036 * (1 - 0.55 * t) * (0.4 + 0.6 * rise);
  return { hw, th };
}

/** One flight feather: shaft along +x (mirrored by sgn), vane across z, blue at the root and cream at the tip. */
function featherGeometry(L, W, sgn) {
  const NT = 26;
  const NR = VANE.length;
  const pos = [], uv = [], col = [], idx = [];
  const cA = new THREE.Color('#1f4fc0'), cB = new THREE.Color('#4f8bea'), cC = new THREE.Color('#c4d9f6'), cD = new THREE.Color('#fff4d8');
  const rim = new THREE.Color('#9a6a2c');
  const c = new THREE.Color();
  for (let i = 0; i <= NT; i++) {
    const t = i / NT;
    const s = featherShape(L, W, t);
    if (t < 0.22) c.lerpColors(cA, cB, t / 0.22);
    else if (t < 0.55) c.lerpColors(cB, cC, (t - 0.22) / 0.33);
    else c.lerpColors(cC, cD, Math.min(1, (t - 0.55) / 0.3));
    for (const [u, k] of VANE) {
      pos.push(sgn * t * L, s.th * k + 0.05 * s.hw * (1 - u * u), u >= 0 ? u * s.hw * 1.16 : u * s.hw * 0.84);
      uv.push(t * 2.2, (u + 1) / 2);
      const e = Math.pow(Math.abs(u), 6) * 0.55;
      col.push(c.r + (rim.r - c.r) * e, c.g + (rim.g - c.g) * e, c.b + (rim.b - c.b) * e);
    }
  }
  for (let i = 0; i < NT; i++) {
    for (let k = 0; k < NR; k++) {
      const a = i * NR + k, b = i * NR + ((k + 1) % NR), d = (i + 1) * NR + k, e = (i + 1) * NR + ((k + 1) % NR);
      if (sgn > 0) idx.push(a, b, d, b, e, d);
      else idx.push(a, d, b, b, d, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function shaftGeometry(L, sgn, lift = 0.014, r0 = 0.026) {
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const t = (i / 12) * 0.94;
    pts.push(V(sgn * t * L, featherShape(L, 1, t).th + lift, 0));
  }
  return taperedTube(pts, (u) => lerp(r0, 0.006, u), 6);
}

/** Orientation for a leaf-shaped part: local +x along `dir`, vane across `wide`, face normal toward -z. */
function leafFrame(dir, wide) {
  const x = dir.clone().normalize();
  const z = wide.clone().addScaledVector(x, -wide.dot(x)).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  if (y.z > 0) {
    z.negate();
    y.negate();
  }
  return new THREE.Matrix4().makeBasis(x, y, z);
}

export class Glider {
  constructor(tex) {
    const root = (this.root = new THREE.Group());
    const body = (this.body = new THREE.Group());
    root.add(body);
    root.scale.setScalar(GLIDER_SCALE);

    const M = (this.mats = {
      wood: new THREE.MeshStandardMaterial({ map: tex.wood, roughness: 0.5, side: THREE.DoubleSide }),
      dark: new THREE.MeshStandardMaterial({ map: tex.wood, color: '#a8622c', roughness: 0.58, side: THREE.DoubleSide }),
      brass: new THREE.MeshStandardMaterial({ color: '#e8b24c', roughness: 0.26, metalness: 0.9 }),
      arm: new THREE.MeshStandardMaterial({ map: tex.feather, color: '#2c58b8', roughness: 0.5 }),
      feather: new THREE.MeshStandardMaterial({ vertexColors: true, map: tex.feather, roughness: 0.6, side: THREE.DoubleSide }),
      leather: new THREE.MeshStandardMaterial({ color: '#7a4a26', roughness: 0.52 }),
      cap: new THREE.MeshStandardMaterial({ color: '#2f4a44', roughness: 0.55 }),
      strap: new THREE.MeshStandardMaterial({ color: '#3b2a1d', roughness: 0.6 }),
      fur: new THREE.MeshStandardMaterial({ color: '#e6bd86', roughness: 0.95 }),
      ear: new THREE.MeshStandardMaterial({ color: '#f0dfbc', roughness: 0.95 }),
      cream: new THREE.MeshStandardMaterial({ color: '#fff2dc', roughness: 0.9 }),
      jacket: new THREE.MeshStandardMaterial({ color: '#eaa01e', roughness: 0.78 }),
      black: new THREE.MeshStandardMaterial({ color: '#1d1a18', roughness: 0.32 }),
      lens: new THREE.MeshStandardMaterial({ color: '#1d3d63', roughness: 0.08, metalness: 0.6 }),
    });

    body.add(new THREE.Mesh(hullGeometry(), M.wood));

    const rimPts = [];
    for (let i = 0; i <= 18; i++) {
      const t = lerp(0.1, 0.86, i / 18);
      const s = hullSection(t), A = openingAngle(t);
      rimPts.push(V(-Math.sin(A) * s.w, s.yRim + 0.01, s.z));
    }
    for (let i = 18; i >= 0; i--) {
      const t = lerp(0.1, 0.86, i / 18);
      const s = hullSection(t), A = openingAngle(t);
      rimPts.push(V(Math.sin(A) * s.w, s.yRim + 0.01, s.z));
    }
    body.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts, true), 72, 0.045, 6, true), M.brass));

    for (const t of [0.3, 0.66]) {
      const s = hullSection(t), A = openingAngle(t);
      const band = new THREE.TorusGeometry(1, 0.05, 6, 30, 2 * A);
      band.rotateZ(-Math.PI / 2 - A);
      band.scale(s.w * 1.01, s.d * 1.01, 1.6);
      const m = new THREE.Mesh(band, M.brass);
      m.position.set(0, s.yRim + s.d * Math.cos(A), s.z);
      body.add(m);
    }

    const studs = [];
    for (const sgn of [-1, 1]) {
      for (let i = 0; i <= 11; i++) {
        const t = lerp(0.17, 0.8, i / 11);
        const s = hullSection(t), A = openingAngle(t);
        const a = A - 0.2;
        const g = new THREE.SphereGeometry(0.024, 6, 5);
        g.translate(sgn * Math.sin(a) * (s.w + 0.012), s.yRim + s.d * Math.cos(A) - Math.cos(a) * (s.d + 0.012), s.z);
        studs.push(g);
      }
    }
    body.add(new THREE.Mesh(mergeGeometries(studs, false), M.brass));

    const nose = hullSection(1);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.36, 12), M.brass);
    cap.rotation.x = -Math.PI / 2;
    cap.position.set(0, nose.yRim, nose.z - 0.12);
    body.add(cap);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.04, 1.25), M.dark);
    floor.position.set(0, -0.34, -0.06);
    body.add(floor);

    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.026, 6, 20, Math.PI), M.brass);
    hoop.position.set(0, 0.0, -0.72);
    hoop.rotation.x = -0.45;
    body.add(hoop);

    const stick = (this.stick = new THREE.Group());
    stick.position.set(0, -0.34, -0.27);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.56, 8), M.brass);
    rod.position.y = 0.28;
    stick.add(rod);
    stick.add(ellipsoid(0.07, 0.07, 0.07, M.dark, 0, 0.58, 0, 10));
    body.add(stick);

    const nodes = dogNodes({
      jacket: M.jacket, fur: M.fur, cream: M.ear, pale: M.cream, cap: M.cap, strap: M.strap,
      leather: M.leather, brass: M.brass, lens: M.lens, black: M.black,
    });
    const dog = (this.dog = nodes.get('dog'));
    body.add(dog);
    this.head = nodes.get('head');
    this.ears = [nodes.get('earL'), nodes.get('earR')];

    this.wings = [];
    for (const sgn of [-1, 1]) {
      // Shoulder: a leather blister on the flank, braced to the keel, carrying the hub the arm plugs into.
      body.add(ellipsoid(0.26, 0.17, 0.38, M.leather, sgn * 0.6, -0.06, -0.06, 18));
      body.add(capsuleBetween(V(sgn * HUB_X, -0.04, -0.06), V(sgn * 0.4, -0.45, -0.46), 0.032, M.brass));
      body.add(capsuleBetween(V(sgn * HUB_X, -0.04, -0.06), V(sgn * 0.4, -0.45, 0.32), 0.032, M.brass));

      const wing = new THREE.Group();
      wing.position.set(sgn * HUB_X, 0, -0.06);
      wing.add(new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 14), M.brass));
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.135, 0.22, 16), M.brass);
      collar.rotation.z = (-sgn * Math.PI) / 2;
      collar.position.x = sgn * 0.2;
      wing.add(collar);

      const armPts = [];
      for (let i = 0; i <= 14; i++) {
        const p = armPoint((i / 14) * ARM);
        p.x *= sgn;
        armPts.push(p);
      }
      wing.add(new THREE.Mesh(taperedTube(armPts, (u) => armRadius(u * ARM), 10), M.arm));

      const fittings = [];
      for (const f of FEATHERS) {
        const ring = new THREE.TorusGeometry(armRadius(f.at) + 0.012, 0.024, 6, 16);
        const at = armPoint(f.at);
        at.x *= sgn;
        const tan = armPoint(f.at + 0.05).sub(armPoint(f.at - 0.05));
        tan.x *= sgn;
        ring.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), tan.normalize()));
        ring.translate(at.x, at.y, at.z);
        fittings.push(ring);
      }
      const tip = armPoint(ARM);
      const knob = new THREE.SphereGeometry(0.05, 10, 8);
      knob.translate(sgn * tip.x, tip.y, tip.z);
      fittings.push(knob);
      wing.add(new THREE.Mesh(mergeGeometries(fittings, false), M.brass));

      const blades = [];
      FEATHERS.forEach((f, k) => {
        const pivot = new THREE.Group();
        pivot.rotation.order = 'YZX';
        const at = armPoint(f.at);
        pivot.position.set(sgn * at.x, at.y - armRadius(f.at) * 0.35 - (FEATHERS.length - 1 - k) * 0.012, at.z);
        pivot.add(new THREE.Mesh(featherGeometry(f.L, f.W, sgn), M.feather));
        pivot.add(new THREE.Mesh(shaftGeometry(f.L, sgn), M.brass));
        wing.add(pivot);
        blades.push({ pivot, phi: f.phi * DEG, slope: armSlope(f.at), k });
      });
      body.add(wing);
      this.wings.push({ group: wing, blades, sgn });
    }

    const tail = (this.tail = new THREE.Group());
    tail.position.set(0, -0.36, 1.0);
    body.add(tail);
    tail.add(capsuleBetween(V(0, 0.1, -0.12), V(0, 0, 0), 0.04, M.brass));
    tail.add(new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), M.brass));
    this.fins = [];
    for (const sgn of [-1, 1]) {
      const fin = new THREE.Group();
      fin.position.set(sgn * 0.1, -0.02, 0.02);
      const leaf = new THREE.Group();
      leaf.applyMatrix4(leafFrame(V(sgn * 0.42, -0.8, 0.42), V(sgn * 0.85, 0.42, 0)));
      leaf.add(new THREE.Mesh(featherGeometry(0.88, 0.4, 1), M.feather));
      leaf.add(new THREE.Mesh(shaftGeometry(0.88, 1, 0, 0.026), M.brass));
      fin.add(leaf);
      tail.add(fin);
      tail.add(capsuleBetween(V(0, 0, 0), V(sgn * 0.1, -0.02, 0.02), 0.03, M.brass));
      this.fins.push({ group: fin, sgn });
    }

    this.spread = 1;
    this.sweep = 0;
    this.earSweep = 0;
    this.time = 0;
  }

  update(dt, s) {
    this.time += dt;
    const t = this.time;
    const spreadT = clamp(1 + 0.3 * s.climb - 0.45 * Math.max(0, -s.climb), 0.4, 1.35);
    this.spread = damp(this.spread, spreadT, 3.5, dt);
    this.sweep = damp(this.sweep, 0.04 + 0.22 * Math.max(0, -s.climb), 3, dt);
    const fan = lerp(0.86, 1.1, (this.spread - 0.4) / 0.95);
    const flap = Math.sin(t * 2.1) * 0.012;
    for (const w of this.wings) {
      const sgn = w.sgn;
      w.group.rotation.z = sgn * (0.05 + 0.07 * (this.spread - 1) + flap);
      w.group.rotation.y = -sgn * this.sweep;
      for (const b of w.blades) {
        const phi = b.phi * fan + Math.sin(t * 2.3 + b.k * 0.9) * 0.012;
        b.pivot.rotation.set(0.11, -sgn * phi, sgn * b.slope);
      }
    }
    for (const f of this.fins) {
      f.group.rotation.x = -s.climb * 0.3 + Math.sin(t * 3.1 + f.sgn) * 0.03;
      f.group.rotation.z = f.sgn * (0.05 * (this.spread - 1));
    }
    this.stick.rotation.z = -s.turn * 0.32;
    this.stick.rotation.x = s.climb * 0.28;
    this.head.rotation.y = -s.turn * 0.38;
    this.head.rotation.x = s.climb * 0.16;
    this.dog.rotation.z = s.roll * 0.28;
    // long ears: they hang at rest, and with speed they swing back and flare out so the
    // trailing shape reads from the chase camera, not only from the side
    const wind = clamp((s.speedN - 0.5) / 0.9, 0, 1);
    this.earSweep = damp(this.earSweep, wind, 4, dt);
    const e = this.earSweep;
    const back = lerp(0.1, -1.15, e);
    const out = lerp(0, 0.55, e * e);
    const flutter = 0.05 + 0.19 * e;
    this.ears[0].rotation.x = back + Math.sin(t * 9.1) * flutter + Math.sin(t * 4.3) * 0.03;
    this.ears[1].rotation.x = back + Math.sin(t * 8.3 + 1.1) * flutter + Math.sin(t * 3.7) * 0.03;
    this.ears[0].rotation.z = -out;
    this.ears[1].rotation.z = out;
    this.body.position.y = Math.sin(t * 2.1 + 0.6) * 0.02;
  }
}
