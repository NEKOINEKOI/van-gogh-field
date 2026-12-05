import * as THREE from 'three';
import { mulberry32, lerp, clamp } from './util.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const gray = (v) => {
  const g = Math.round(clamp(v, 0, 1) * 255);
  return `rgb(${g},${g},${g})`;
};

/** Draw something at (x,y) and at every wrapped copy so the result tiles seamlessly. */
function wrapDraw(ctx, size, x, y, r, fn) {
  for (let ox = -size; ox <= size; ox += size) {
    for (let oy = -size; oy <= size; oy += size) {
      const px = x + ox;
      const py = y + oy;
      if (px + r < 0 || px - r > size || py + r < 0 || py - r > size) continue;
      ctx.save();
      ctx.translate(px, py);
      fn();
      ctx.restore();
    }
  }
}

function finish(canvas, { srgb = false, repeat = true, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Grayscale brush-stroke field used as a brightness multiplier. Strokes run along U. */
export function makeStrokeTexture({
  size = 512,
  count = 1100,
  len = [26, 96],
  width = [5, 15],
  lo = 0.6,
  hi = 1.0,
  bg = 0.8,
  seed = 7,
  vertical = false,
} = {}) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = gray(bg);
  ctx.fillRect(0, 0, size, size);
  const rnd = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const L = lerp(len[0], len[1], rnd());
    const w = lerp(width[0], width[1], rnd());
    const ang = (rnd() - 0.5) * 0.55 + (vertical ? Math.PI / 2 : 0);
    const v = lerp(lo, hi, rnd());
    const bend = (rnd() - 0.5) * L * 0.35;
    wrapDraw(ctx, size, x, y, L, () => {
      ctx.rotate(ang);
      ctx.lineCap = 'round';
      ctx.strokeStyle = gray(v);
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(-L / 2, 0);
      ctx.quadraticCurveTo(0, bend, L / 2, 0);
      ctx.stroke();
      // bristle ridges: a light and a dark thread along the stroke
      ctx.lineWidth = Math.max(1, w * 0.16);
      ctx.strokeStyle = gray(v + 0.11);
      ctx.beginPath();
      ctx.moveTo(-L / 2 + 2, -w * 0.24);
      ctx.quadraticCurveTo(0, bend - w * 0.24, L / 2 - 2, -w * 0.24);
      ctx.stroke();
      ctx.strokeStyle = gray(v - 0.12);
      ctx.beginPath();
      ctx.moveTo(-L / 2 + 2, w * 0.22);
      ctx.quadraticCurveTo(0, bend + w * 0.22, L / 2 - 2, w * 0.22);
      ctx.stroke();
    });
  }
  return finish(c, { aniso: 8 });
}

function overlayStrokes(ctx, size, rnd, count, colors, len = [14, 46], width = [3, 8], vertical = false) {
  for (let i = 0; i < count; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const L = lerp(len[0], len[1], rnd());
    const w = lerp(width[0], width[1], rnd());
    const ang = (rnd() - 0.5) * 0.7 + (vertical ? Math.PI / 2 : 0);
    const col = colors[Math.floor(rnd() * colors.length)];
    const bend = (rnd() - 0.5) * L * 0.4;
    wrapDraw(ctx, size, x, y, L, () => {
      ctx.rotate(ang);
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.55 + rnd() * 0.4;
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(-L / 2, 0);
      ctx.quadraticCurveTo(0, bend, L / 2, 0);
      ctx.stroke();
    });
  }
  ctx.globalAlpha = 1;
}

export function makeStoneTexture() {
  const size = 512;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(31);
  ctx.fillStyle = '#8d7350';
  ctx.fillRect(0, 0, size, size);
  const rows = 8;
  const rh = size / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rnd() * 60;
    const startX = x;
    while (x < size + startX) {
      const w = 70 + rnd() * 70;
      const tone = rnd();
      const col =
        tone < 0.3 ? '#d8bf8e' : tone < 0.6 ? '#cdb07a' : tone < 0.85 ? '#e3cfa2' : '#c39a62';
      ctx.fillStyle = col;
      const pad = 3;
      ctx.beginPath();
      ctx.roundRect(x + pad, r * rh + pad, w - pad * 2, rh - pad * 2, 7);
      ctx.fill();
      // draw the wrapped copy on the left edge
      if (x + w > size) {
        ctx.beginPath();
        ctx.roundRect(x - size + pad, r * rh + pad, w - pad * 2, rh - pad * 2, 7);
        ctx.fill();
      }
      x += w;
    }
  }
  overlayStrokes(ctx, size, rnd, 500, ['#f0e2ba', '#b8935c', '#d9b877', '#a88454', '#f6ecd0'], [12, 40], [3, 8]);
  return finish(c, { srgb: true, aniso: 8 });
}

export function makeRoofTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(57);
  ctx.fillStyle = '#c9501f';
  ctx.fillRect(0, 0, size, size);
  const rows = 8;
  const rh = size / rows;
  const cols = 8;
  const cw = size / cols;
  for (let r = -1; r <= rows; r++) {
    for (let q = -1; q <= cols; q++) {
      const ox = (r % 2) * cw * 0.5;
      const x = q * cw + ox;
      const y = r * rh;
      const tone = rnd();
      ctx.fillStyle =
        tone < 0.25 ? '#e8692c' : tone < 0.55 ? '#d9571f' : tone < 0.8 ? '#f0803a' : tone < 0.92 ? '#c4441a' : '#f39a52';
      ctx.beginPath();
      ctx.moveTo(x + 2, y + rh * 0.2);
      ctx.lineTo(x + cw - 2, y + rh * 0.2);
      ctx.lineTo(x + cw - 2, y + rh * 1.25);
      ctx.quadraticCurveTo(x + cw / 2, y + rh * 1.75, x + 2, y + rh * 1.25);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,40,10,0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,214,150,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + cw * 0.3, y + rh * 0.4);
      ctx.lineTo(x + cw * 0.3, y + rh * 1.2);
      ctx.stroke();
    }
  }
  return finish(c, { srgb: true, aniso: 4 });
}

export function makeWoodTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(91);
  ctx.fillStyle = '#c8762a';
  ctx.fillRect(0, 0, size, size);
  overlayStrokes(
    ctx,
    size,
    rnd,
    260,
    ['#e08a34', '#b5641f', '#d47b28', '#f0a04a', '#a8571a', '#e99a44'],
    [40, 130],
    [3, 9]
  );
  // plank seams
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = '#7a3d12';
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    const y = (i + 0.5) * (size / 4);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return finish(c, { srgb: true, aniso: 4 });
}

export function makeStuccoTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(133);
  ctx.fillStyle = '#efd9a4';
  ctx.fillRect(0, 0, size, size);
  overlayStrokes(
    ctx,
    size,
    rnd,
    420,
    ['#f8e8bc', '#e3c684', '#f3dfae', '#d9b872', '#fff3d2', '#e9cf96'],
    [14, 44],
    [4, 10]
  );
  return finish(c, { srgb: true, aniso: 4 });
}

export function makeBarkTexture() {
  const size = 128;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(177);
  ctx.fillStyle = '#6b4a2c';
  ctx.fillRect(0, 0, size, size);
  overlayStrokes(ctx, size, rnd, 220, ['#8a6238', '#4f3620', '#7a5632', '#a67c4a', '#5c3f24'], [18, 60], [3, 8], true);
  return finish(c, { srgb: true, aniso: 2 });
}

/** Dabbed petals/leaves for tree canopies; tinted per instance. */
export function makeCanopyTexture(palette, seed = 201) {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(seed);
  ctx.fillStyle = palette[0];
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 900; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const L = 8 + rnd() * 18;
    const w = 4 + rnd() * 8;
    const ang = rnd() * Math.PI * 2;
    const col = palette[Math.floor(rnd() * palette.length)];
    wrapDraw(ctx, size, x, y, L, () => {
      ctx.rotate(ang);
      ctx.globalAlpha = 0.75 + rnd() * 0.25;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(0, 0, L / 2, w / 2, 0, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.globalAlpha = 1;
  return finish(c, { srgb: true, aniso: 2 });
}

/** Streaks along U for wing feathers; multiplied with vertex colours. */
export function makeFeatherTexture() {
  const w = 512;
  const h = 128;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(251);
  ctx.fillStyle = gray(0.9);
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 150; i++) {
    const y = rnd() * h;
    const x = rnd() * w;
    const L = 60 + rnd() * 220;
    ctx.globalAlpha = 0.25 + rnd() * 0.4;
    ctx.strokeStyle = gray(rnd() < 0.5 ? 0.72 : 1.0);
    ctx.lineWidth = 1 + rnd() * 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - L / 2, y);
    ctx.lineTo(x + L / 2, y + (rnd() - 0.5) * 6);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const t = finish(c, { aniso: 4 });
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export function makeGlowTexture() {
  const size = 128;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.14)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeShadowTexture() {
  const size = 128;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(40,30,60,0.75)');
  g.addColorStop(0.55, 'rgba(40,30,60,0.35)');
  g.addColorStop(1, 'rgba(40,30,60,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft-edged road ribbon: opaque centre, feathered edges. */
export function makeRoadTexture() {
  const w = 256;
  const h = 64;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(311);
  ctx.clearRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const x = rnd() * w;
    const y = 6 + rnd() * (h - 12);
    const L = 20 + rnd() * 50;
    const tone = rnd();
    ctx.globalAlpha = 0.35 + rnd() * 0.5;
    ctx.strokeStyle = tone < 0.4 ? '#ecd6a2' : tone < 0.7 ? '#d9bc82' : tone < 0.9 ? '#f6e8c0' : '#c9a468';
    ctx.lineWidth = 3 + rnd() * 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - L / 2, y);
    ctx.lineTo(x + L / 2, y + (rnd() - 0.5) * 4);
    ctx.stroke();
    if (x - L / 2 < 0) {
      ctx.beginPath();
      ctx.moveTo(x - L / 2 + w, y);
      ctx.lineTo(x + L / 2 + w, y);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  // feathered edges via destination-in gradient
  ctx.globalCompositeOperation = 'destination-in';
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.22, 'rgba(0,0,0,1)');
  g.addColorStop(0.78, 'rgba(0,0,0,1)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  const t = finish(c, { srgb: true, aniso: 8 });
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
