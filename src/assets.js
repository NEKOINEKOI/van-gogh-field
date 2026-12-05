import {
  makeStrokeTexture, makeStoneTexture, makeRoofTexture, makeWoodTexture, makeStuccoTexture,
  makeBarkTexture, makeCanopyTexture, makeFeatherTexture, makeGlowTexture, makeShadowTexture,
  makeRoadTexture,
} from './textures.js';

export function makeTextures() {
  return {
    stroke: makeStrokeTexture({ seed: 7 }),
    strokeLong: makeStrokeTexture({ seed: 23, count: 520, len: [60, 190], width: [7, 20], lo: 0.62, hi: 1.0, bg: 0.82 }),
    stone: makeStoneTexture(),
    roof: makeRoofTexture(),
    wood: makeWoodTexture(),
    stucco: makeStuccoTexture(),
    bark: makeBarkTexture(),
    canopyPink: makeCanopyTexture(['#ffffff', '#f2e9ec', '#e2d9de', '#fff7f3', '#d4cad0'], 201),
    canopyGreen: makeCanopyTexture(['#ffffff', '#eef2e4', '#dfe7d0', '#f8fbee', '#d0dac2'], 307),
    feather: makeFeatherTexture(),
    glow: makeGlowTexture(),
    shadow: makeShadowTexture(),
    road: makeRoadTexture(),
  };
}
