import * as THREE from 'three';
import { ROUTE, groundHeight } from './world.js';
import { TUNE } from './flight.js';

const sm = ROUTE.samples.reduce((a, b) => (Math.abs(b.s - TUNE.finishS) < Math.abs(a.s - TUNE.finishS) ? b : a));
const R = 88;
const SPACING = 5.2;
const TUBE = 3.1;

export const GATE = {
  x: sm.p.x,
  y: Math.min(groundHeight(sm.p.x - R, sm.p.z), groundHeight(sm.p.x, sm.p.z), groundHeight(sm.p.x + R, sm.p.z)) - 1.5,
  z: sm.p.z,
  r: R,
  nx: Math.sin(sm.yaw),
  nz: -Math.cos(sm.yaw),
  s: sm.s,
};

const BANDS = ['#f08a6e', '#f7b765', '#fbe88a', '#9fdc9a', '#86b8f2', '#b79bea'];

const VEIL_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const VEIL_FRAG = /* glsl */ `
uniform float uTime;
uniform float uR;
varying vec2 vP;
void main() {
  float r = length(vP) / uR;
  float a = atan(vP.y, vP.x);
  float wave = 0.5 + 0.5 * sin(a * 9.0 + uTime * 1.4 - r * 6.0);
  float ring = smoothstep(0.03, 0.5, r) * smoothstep(1.0, 0.88, r);
  vec3 col = mix(vec3(1.0, 0.96, 0.78), vec3(0.78, 0.92, 1.0), wave);
  gl_FragColor = vec4(col, (0.05 + 0.11 * wave) * ring);
  #include <colorspace_fragment>
}`;

export function buildGate() {
  const group = new THREE.Group();
  group.position.set(GATE.x, GATE.y, GATE.z);
  group.rotation.y = Math.PI - sm.yaw;

  for (let i = 0; i < BANDS.length; i++) {
    const geo = new THREE.TorusGeometry(GATE.r + i * SPACING, TUBE, 10, 72, Math.PI);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: BANDS[i], fog: false }));
    m.scale.z = 1.5;
    group.add(m);
  }

  const veilUniforms = { uTime: { value: 0 }, uR: { value: GATE.r + 1 } };
  const veil = new THREE.Mesh(
    new THREE.CircleGeometry(GATE.r + 1, 64, 0, Math.PI),
    new THREE.ShaderMaterial({
      uniforms: veilUniforms,
      vertexShader: VEIL_VERT,
      fragmentShader: VEIL_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  veil.renderOrder = 6;
  group.add(veil);

  const halo = new THREE.Mesh(
    new THREE.RingGeometry(GATE.r - 3, GATE.r + SPACING * 5 + 8, 72, 1, 0, Math.PI),
    new THREE.MeshBasicMaterial({
      color: '#fff6d8',
      transparent: true,
      opacity: 0.13,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  halo.renderOrder = 5;
  group.add(halo);

  return { group, uniforms: veilUniforms };
}

export function gateCrossed(prev, cur) {
  const d0 = (prev.x - GATE.x) * GATE.nx + (prev.z - GATE.z) * GATE.nz;
  const d1 = (cur.x - GATE.x) * GATE.nx + (cur.z - GATE.z) * GATE.nz;
  if ((d0 > 0) === (d1 > 0)) return false;
  const t = d0 / (d0 - d1);
  const x = prev.x + (cur.x - prev.x) * t - GATE.x;
  const y = prev.y + (cur.y - prev.y) * t - GATE.y;
  return x * x + y * y < (GATE.r - TUBE) * (GATE.r - TUBE);
}
