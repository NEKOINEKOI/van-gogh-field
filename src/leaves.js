import * as THREE from 'three';
import { FOG_COLOR, FOG_DENSITY } from './world.js';

const MAX = 1600;
const LIFE = 3.8;

const VERT = /* glsl */ `
attribute vec3 aStart;
attribute vec3 aVel;
attribute vec2 aTime;
attribute vec3 aColor;
uniform float uTime;
varying vec3 vColor;
varying float vFade;
varying float vFogDepth;
varying float vShade;
void main() {
  float t = uTime - aTime.x;
  float k = t / ${LIFE.toFixed(1)};
  float seed = aTime.y;
  float alive = step(0.0, t) * step(k, 1.0);
  // the launch speed dies away in the first metre, then the leaf flutters down
  vec3 p = aStart + aVel * (1.0 - exp(-t * 2.4)) / 2.4;
  float fall = (1.5 + seed * 1.3) * t * t / (t + 0.5);
  p.y -= fall;
  float sway = 0.75 * smoothstep(0.0, 1.2, t);
  p.x += sin(t * 2.1 + seed * 40.0) * sway;
  p.z += cos(t * 1.7 + seed * 23.0) * sway;

  float size = (0.5 + 0.34 * seed) * alive * smoothstep(0.0, 0.08, k);
  float a = t * (2.0 + seed * 3.2) + seed * 20.0;
  vec2 q = vec2(position.x * cos(a) - position.y * sin(a), position.x * sin(a) + position.y * cos(a)) * size;
  float tilt = 1.1 * sin(t * 3.1 + seed * 12.0);
  vec3 world = p + vec3(q.x, q.y * cos(tilt), q.y * sin(tilt));
  vec4 mv = viewMatrix * vec4(world, 1.0);
  vFogDepth = -mv.z;
  vColor = aColor;
  vFade = alive * (1.0 - smoothstep(0.72, 1.0, k)) * smoothstep(1.5, 5.0, -mv.z);
  vShade = 0.82 + 0.3 * abs(cos(tilt));
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec3 vColor;
varying float vFade;
varying float vFogDepth;
varying float vShade;
void main() {
  if (vFade < 0.01) discard;
  vec3 col = vColor * vShade;
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
  col = mix(col, uFogColor, fog);
  gl_FragColor = vec4(col, vFade);
  #include <colorspace_fragment>
}`;

function leafGeometry() {
  const pts = [0, 0, 0, 0, -0.5, 0, 0.26, -0.12, 0, 0.2, 0.26, 0, 0, 0.5, 0, -0.2, 0.26, 0, -0.26, -0.12, 0];
  const idx = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 1];
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setIndex(idx);
  return g;
}

/** Leaves shaken loose when the craft brushes a canopy. */
export class LeafFall {
  constructor() {
    const g = leafGeometry();
    this.start = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.vel = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.time = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2).fill(-100), 2);
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    g.setAttribute('aStart', this.start);
    g.setAttribute('aVel', this.vel);
    g.setAttribute('aTime', this.time);
    g.setAttribute('aColor', this.color);
    g.instanceCount = MAX;
    this.uniforms = {
      uTime: { value: 0 },
      uFogColor: { value: FOG_COLOR },
      uFogDensity: { value: FOG_DENSITY },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.cursor = 0;
    this._c = new THREE.Color();
  }

  /** Shake `n` leaves out of a canopy centred at (x, y, z) with radius r. */
  burst(x, y, z, r, h, push, colors, n, time) {
    for (let i = 0; i < n; i++) {
      const k = this.cursor;
      this.cursor = (k + 1) % MAX;
      const a = Math.random() * Math.PI * 2;
      const rr = r * (0.55 + 0.5 * Math.random());
      this.start.setXYZ(k, x + Math.cos(a) * rr, y + (Math.random() - 0.5) * h, z + Math.sin(a) * rr);
      this.vel.setXYZ(
        k,
        push.x * 0.45 + Math.cos(a) * (1.2 + Math.random() * 2.2),
        push.y * 0.2 + 0.6 + Math.random() * 1.8,
        push.z * 0.45 + Math.sin(a) * (1.2 + Math.random() * 2.2),
      );
      this.time.setXY(k, time, Math.random());
      this._c.set(colors[(Math.random() * colors.length) | 0]);
      this.color.setXYZ(k, this._c.r, this._c.g, this._c.b);
    }
    this.start.needsUpdate = true;
    this.vel.needsUpdate = true;
    this.time.needsUpdate = true;
    this.color.needsUpdate = true;
  }

  update(time) {
    this.uniforms.uTime.value = time;
  }
}
