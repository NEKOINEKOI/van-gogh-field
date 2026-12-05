import * as THREE from 'three';
import { ROUTE } from './world.js';

export const SEED_RADIUS = 4.2;

// [arc length along the route, lateral offset (right +), vertical offset]
const SEED_PLAN = [
  [95, 0, 0], [135, -2.5, 0.5], [175, 2.5, 0.8], [215, 0, 0], [255, -2, 0.6],
  [330, 3, 0], [372, -3, 0.5], [414, 3, 1], [456, -3, 0.5], [498, 2, 0],
  [545, 0, 0], [585, 2, -1], [625, 0, -1.5],
  [712, 0, 0], [732, 0, 0], [752, 0, 0],
  [800, 0, 0], [840, 2.5, 0.5], [880, -2.5, 0.5], [920, 0, 0],
  [1005, 0, 0], [1040, 3, -1], [1075, 0, 0],
  [1140, -3, 0], [1200, 3, 0], [1260, 0, 0],
];

function sampleAt(s) {
  const arr = ROUTE.samples;
  let best = 0;
  for (let i = 1; i < arr.length; i++) {
    if (Math.abs(arr[i].s - s) < Math.abs(arr[best].s - s)) best = i;
  }
  return arr[best];
}

/** One plump grain with a crease, crowned by a tuft of awns that reads as a small sun. */
function grainGeometry() {
  const g = new THREE.SphereGeometry(1, 28, 20);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const cA = new THREE.Color('#d8850f'), cB = new THREE.Color('#ffd245'), cG = new THREE.Color('#6f3709');
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const groove = Math.exp(-Math.pow(Math.atan2(x, -z) / 0.3, 2));
    const r = (1 - 0.36 * groove) * (1 - 0.2 * y);
    x *= r;
    z *= r;
    pos.setXYZ(i, x * 0.44, y * 0.74, z * 0.44);
    tmp.lerpColors(cA, cB, (y + 1) / 2).lerp(cG, groove * 0.8);
    col[i * 3] = tmp.r;
    col[i * 3 + 1] = tmp.g;
    col[i * 3 + 2] = tmp.b;
  }
  const P = Array.from(pos.array);
  const Cc = Array.from(col);
  const I = Array.from(g.index.array);
  const cAwn = new THREE.Color('#ffe07a');
  const cAwnTip = new THREE.Color('#fff6c8');
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + 0.3;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const px = -dz * 0.03;
    const pz = dx * 0.03;
    const base = P.length / 3;
    const y0 = 0.56;
    const spread = 0.34;
    P.push(dx * 0.08 - px, y0, dz * 0.08 - pz, dx * 0.08 + px, y0, dz * 0.08 + pz, dx * spread, 1.28, dz * spread);
    Cc.push(cAwn.r, cAwn.g, cAwn.b, cAwn.r, cAwn.g, cAwn.b, cAwnTip.r, cAwnTip.g, cAwnTip.b);
    I.push(base, base + 1, base + 2);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
  out.setIndex(I);
  out.computeVertexNormals();
  return out;
}

function leafGeometry() {
  const n = 9;
  const pos = [], col = [], idx = [];
  const edge = new THREE.Color('#1a4cc2'), mid = new THREE.Color('#6ea0f2');
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const w = 0.34 * Math.sin(Math.PI * Math.pow(t, 0.75)) + 0.012;
    const bend = 0.3 * t * t;
    pos.push(-w, t, bend, 0, t, bend - 0.05 * Math.sin(Math.PI * t), w, t, bend);
    col.push(edge.r, edge.g, edge.b, mid.r, mid.g, mid.b, edge.r, edge.g, edge.b);
  }
  for (let i = 0; i < n; i++) {
    const a = i * 3;
    idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const PILLAR_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  float sc = length(instanceMatrix[1].xyz);
  vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 toCam = cameraPosition - root;
  float dist = length(toCam);
  vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x));
  float w = max(0.5, dist * 0.011) * sc;
  vec3 wp = root + right * position.x * w + vec3(0.0, (position.y + 0.5) * dist * 0.11 * sc, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

const PILLAR_FRAG = /* glsl */ `
varying vec2 vUv;
void main() {
  float x = abs(vUv.x - 0.5) * 2.0;
  float a = pow(1.0 - x, 2.4) * pow(1.0 - vUv.y, 1.8) * 0.34;
  gl_FragColor = vec4(vec3(1.0, 0.8, 0.34) * a, 1.0);
}`;

export class Seeds {
  constructor(tex) {
    const n = SEED_PLAN.length;
    this.group = new THREE.Group();
    this.items = SEED_PLAN.map(([s, lat, vert], i) => {
      const sm = sampleAt(s);
      const p = sm.p.clone();
      p.x += Math.cos(sm.yaw) * lat;
      p.z += Math.sin(sm.yaw) * lat;
      p.y += vert;
      return { p, s, phase: i * 1.7, taken: false };
    });
    this.collected = 0;

    const grainMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.32, roughness: 0.34, emissive: '#7a4600', emissiveIntensity: 0.6, envMapIntensity: 1.4 });
    const leafMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: '#0a2a80', emissiveIntensity: 0.45 });
    this.grains = new THREE.InstancedMesh(grainGeometry(), grainMat, n);
    this.leaves = new THREE.InstancedMesh(leafGeometry(), leafMat, n * 2);
    this.rings = new THREE.InstancedMesh(
      new THREE.TorusGeometry(1.18, 0.035, 8, 56),
      new THREE.MeshBasicMaterial({ color: '#ffd66b', fog: true }),
      n,
    );
    this.pillars = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        vertexShader: PILLAR_VERT,
        fragmentShader: PILLAR_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
      n,
    );
    for (const m of [this.grains, this.leaves, this.rings, this.pillars]) {
      m.frustumCulled = false;
      this.group.add(m);
    }

    const glowMat = new THREE.SpriteMaterial({ map: tex.glow, color: '#ffc84a', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.glows = this.items.map(() => {
      const sp = new THREE.Sprite(glowMat);
      this.group.add(sp);
      return sp;
    });

    this.bursts = [];
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color: '#fff3b0', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      sp.visible = false;
      this.group.add(sp);
      this.bursts.push({ sp, t: 1 });
    }

    this._m = new THREE.Matrix4();
    this._m2 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this.update(0, 0, null);
  }

  get total() { return this.items.length; }

  reset() {
    this.collected = 0;
    for (const it of this.items) it.taken = false;
    for (const b of this.bursts) { b.t = 1; b.sp.visible = false; }
    this.update(0, 0, null);
  }

  collect(pos, radius = SEED_RADIUS) {
    const r2 = radius * radius;
    let hit = -1;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      if (it.taken) continue;
      if (it.p.distanceToSquared(pos) < r2) {
        it.taken = true;
        this.collected++;
        hit = i;
        const b = this.bursts[this.collected % this.bursts.length];
        b.t = 0;
        b.sp.position.copy(it.p);
        b.sp.visible = true;
        break;
      }
    }
    return hit;
  }

  update(dt, time, camera) {
    const m = this._m, m2 = this._m2, q = this._q, e = this._e, s = this._s, p = this._p;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const sc = it.taken ? 0 : 1.5;
      p.copy(it.p);
      p.y += Math.sin(time * 1.6 + it.phase) * 0.32;
      e.set(0.12 * Math.sin(time * 1.1 + it.phase), time * 0.9 + it.phase, 0);
      q.setFromEuler(e);
      s.setScalar(sc);
      m.compose(p, q, s);
      this.grains.setMatrixAt(i, m);
      for (let k = 0; k < 2; k++) {
        const sgn = k ? 1 : -1;
        e.set(0.25, sgn * 0.5, -sgn * 0.72 + 0.06 * Math.sin(time * 2.3 + it.phase + k), 'YXZ');
        m2.makeRotationFromEuler(e);
        m2.setPosition(0, 0.66, 0);
        m2.scale(s.setScalar(0.72));
        m2.premultiply(m);
        this.leaves.setMatrixAt(i * 2 + k, m2);
      }
      e.set(Math.PI / 2 + 0.32 * Math.sin(time * 0.7 + it.phase), time * 1.3 + it.phase, 0.2);
      q.setFromEuler(e);
      m.compose(p, q, s.setScalar(sc));
      this.rings.setMatrixAt(i, m);
      this.pillars.setMatrixAt(i, m.compose(it.p, q.identity(), s.setScalar(it.taken ? 0 : 1)));

      const g = this.glows[i];
      g.visible = !it.taken;
      g.position.copy(p);
      // keep the halo a steady size on screen so distant seeds read as soft beacons
      const dist = camera ? camera.position.distanceTo(p) : 60;
      g.scale.setScalar(Math.max(4.4, dist * 0.045));
    }
    this.grains.instanceMatrix.needsUpdate = true;
    this.leaves.instanceMatrix.needsUpdate = true;
    this.rings.instanceMatrix.needsUpdate = true;
    this.pillars.instanceMatrix.needsUpdate = true;
    for (const b of this.bursts) {
      if (b.t >= 1) continue;
      b.t = Math.min(1, b.t + dt / 0.5);
      const k = b.t;
      b.sp.scale.setScalar(2 + 9 * k);
      b.sp.material.opacity = (1 - k) * (1 - k);
      if (b.t >= 1) b.sp.visible = false;
    }
  }
}
