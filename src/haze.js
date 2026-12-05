import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/** Sun-side light scatter: a warm glow with faint shafts around the sun, fading when the sun is behind. */
export function buildHaze() {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uSun: { value: new THREE.Vector2(0.5, 0.5) },
      uStrength: { value: 0 },
      uAspect: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uSun;
      uniform float uStrength;
      uniform float uAspect;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
        float r = length(d);
        float glow = exp(-r * 2.4) * 0.5 + exp(-r * 6.5) * 0.4;
        float a = atan(d.y, d.x);
        // three broad lobes, not a fan of thin streaks: the eye reads a wide soft shaft,
        // and nothing in it can read as a flicker when the sun slides across the frame
        float shafts = 0.86 + 0.14 * sin(a * 3.0 + 1.3) * sin(a * 2.0 + 0.4);
        vec3 warm = vec3(1.0, 0.86, 0.6);
        c.rgb += warm * glow * shafts * uStrength;
        c.rgb += warm * 0.045 * smoothstep(0.15, 1.0, vUv.y);
        vec2 q = (vUv - 0.5) * vec2(1.0, 0.92);
        c.rgb *= 1.0 - 0.15 * smoothstep(0.4, 0.95, length(q));
        gl_FragColor = c;
      }`,
  });
}
