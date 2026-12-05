import * as THREE from 'three';
import { BRIDGE } from './world.js';
import { bridgeTopAt } from './terrain.js';

const L = 33;

export function buildBridge(tex) {
  const B = BRIDGE;
  const g = new THREE.Group();
  g.position.set(B.x, B.baseY, B.z);
  const R = B.archR, ax = B.archX, sp = B.spring, bot = -3.6;
  const topEnd = bridgeTopAt(B.x + L) - B.baseY;

  const shape = new THREE.Shape();
  shape.moveTo(-L, bot);
  shape.lineTo(-ax - R, bot);
  shape.lineTo(-ax - R, sp);
  shape.absarc(-ax, sp, R, Math.PI, 0, true);
  shape.lineTo(-ax + R, bot);
  shape.lineTo(ax - R, bot);
  shape.lineTo(ax - R, sp);
  shape.absarc(ax, sp, R, Math.PI, 0, true);
  shape.lineTo(ax + R, bot);
  shape.lineTo(L, bot);
  shape.lineTo(L, topEnd);
  shape.lineTo(19, B.deck);
  shape.lineTo(-19, B.deck);
  shape.lineTo(-L, topEnd);
  shape.closePath();

  const stone = tex.stone.clone();
  stone.repeat.set(0.22, 0.22);
  stone.needsUpdate = true;
  const stoneMat = new THREE.MeshStandardMaterial({ map: stone, color: '#f3e2bd', roughness: 0.92 });

  const body = new THREE.ExtrudeGeometry(shape, { depth: B.halfWidth * 2, bevelEnabled: false, curveSegments: 26 });
  body.translate(0, 0, -B.halfWidth);
  g.add(new THREE.Mesh(body, stoneMat));

  const light = tex.stone.clone();
  light.repeat.set(0.5, 0.5);
  light.needsUpdate = true;
  const trimMat = new THREE.MeshStandardMaterial({ map: light, color: '#fff0cf', roughness: 0.9 });
  const par = new THREE.Shape();
  par.moveTo(-L, topEnd);
  par.lineTo(-19, B.deck);
  par.lineTo(19, B.deck);
  par.lineTo(L, topEnd);
  par.lineTo(L, topEnd + B.parapet);
  par.lineTo(19, B.deck + B.parapet);
  par.lineTo(-19, B.deck + B.parapet);
  par.lineTo(-L, topEnd + B.parapet);
  par.closePath();
  const parGeo = new THREE.ExtrudeGeometry(par, { depth: 0.62, bevelEnabled: false });
  for (const z of [-B.halfWidth, B.halfWidth - 0.62]) {
    const m = new THREE.Mesh(parGeo, stoneMat);
    m.position.z = z;
    g.add(m);
  }

  const cop = new THREE.Shape();
  cop.moveTo(-L, topEnd - 0.12);
  cop.lineTo(-19, B.deck - 0.12);
  cop.lineTo(19, B.deck - 0.12);
  cop.lineTo(L, topEnd - 0.12);
  cop.lineTo(L, topEnd + 0.24);
  cop.lineTo(19, B.deck + 0.24);
  cop.lineTo(-19, B.deck + 0.24);
  cop.lineTo(-L, topEnd + 0.24);
  cop.closePath();
  const cap = new THREE.ExtrudeGeometry(cop, { depth: 0.9, bevelEnabled: false });
  for (const z of [-B.halfWidth - 0.14, B.halfWidth - 0.76]) {
    const m = new THREE.Mesh(cap, trimMat);
    m.position.z = z;
    g.add(m);
  }

  const vous = new THREE.TorusGeometry(R + 0.28, 0.5, 6, 30, Math.PI);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const m = new THREE.Mesh(vous, trimMat);
      m.position.set(sx * ax, sp, sz * (B.halfWidth + 0.02));
      m.scale.z = 0.55;
      g.add(m);
    }
  }
  const pierCap = new THREE.BoxGeometry(2.2, 0.7, B.halfWidth * 2 + 1.1);
  for (const y of [sp - 0.1, bot + 3.3]) {
    const m = new THREE.Mesh(pierCap, trimMat);
    m.position.set(0, y, 0);
    g.add(m);
  }

  const lampGeo = new THREE.CylinderGeometry(0.07, 0.09, 1.7, 6);
  const lampMat = new THREE.MeshLambertMaterial({ color: '#3d4a57' });
  const glowMat = new THREE.MeshBasicMaterial({ color: '#fff3c4' });
  for (const x of [-18, 18]) {
    for (const z of [-B.halfWidth + 0.3, B.halfWidth - 0.3]) {
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(x, B.deck + B.parapet + 0.8, z);
      g.add(lamp);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), glowMat);
      bulb.position.set(x, B.deck + B.parapet + 1.75, z);
      g.add(bulb);
    }
  }

  return { group: g };
}

export function bridgeHit(x, y, z, r) {
  const B = BRIDGE;
  if (Math.abs(z - B.z) > B.halfWidth + r) return false;
  const lx = x - B.x;
  if (Math.abs(lx) > L + r) return false;
  if (y > bridgeTopAt(x) + B.parapet + r) return false;
  const ly = y - B.baseY;
  for (const s of [-1, 1]) {
    const dx = lx - s * B.archX;
    if (ly <= B.spring) {
      if (Math.abs(dx) < B.archR - r) return false;
    } else {
      const dy = ly - B.spring;
      if (dx * dx + dy * dy < (B.archR - r) * (B.archR - r)) return false;
    }
  }
  return true;
}
