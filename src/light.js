import * as THREE from 'three';

// Linear-space light rig shared by the hand-written shaders so they match the
// PBR materials lit by the scene's SunLight + hemisphere + environment.
// Cool sky fill against a warm sun: shadowed ground drifts blue, lit ground gold.
export const AMB_SKY = new THREE.Color(0.33, 0.46, 0.78);
export const AMB_GROUND = new THREE.Color(0.42, 0.34, 0.2);
export const SUN_COL = new THREE.Color(1.0, 0.9, 0.7).multiplyScalar(0.82);

/** Drift of the cloud-shadow pattern, in metres; shared by every material so the shade moves as one. */
export const CLOUD_OFF = { value: new THREE.Vector2() };

export const SHADOW_PARS_VERT = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
`;

export const SHADOW_PARS_FRAG = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
`;

export function litUniforms(extra = {}) {
  return {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
    uSkyAmb: { value: AMB_SKY },
    uGroundAmb: { value: AMB_GROUND },
    uSunCol: { value: SUN_COL },
    uCloudOff: CLOUD_OFF,
    ...extra,
  };
}

export const CLOUD_GLSL = /* glsl */ `
uniform vec2 uCloudOff;
// Soft, very large drifting cloud shade: broad light and dark patches sliding over the
// fields. Cheap enough to evaluate per vertex, and it never flickers because it is smooth.
float cloudShade(vec2 p) {
  vec2 q = (p + uCloudOff) * 0.0031;
  float a = sin(q.x * 1.7 + sin(q.y * 1.3) * 1.1) + sin(q.y * 2.1 + sin(q.x * 0.9) * 1.4);
  float b = sin(q.x * 3.7 - q.y * 2.9 + 1.7) + sin(q.y * 4.3 + q.x * 1.1);
  return smoothstep(-0.25, 1.15, a * 0.5 + b * 0.2);
}
`;

export const LIGHT_GLSL = CLOUD_GLSL + /* glsl */ `
uniform vec3 uSkyAmb;
uniform vec3 uGroundAmb;
uniform vec3 uSunCol;
vec3 lightAt(vec3 n, float ndl, float shadow) {
  vec3 amb = mix(uGroundAmb, uSkyAmb, n.y * 0.5 + 0.5);
  return amb * mix(vec3(0.72, 0.82, 1.08), vec3(1.0), shadow) + uSunCol * ndl * shadow;
}
`;
