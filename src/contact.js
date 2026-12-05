import * as THREE from 'three';
import { kitSize } from './kit.js';

// World rectangle covered by the contact-shadow map.
export const AO_REGION = { x0: -345, z0: -1260, w: 660, d: 1390 };

/**
 * Blobs are drawn into a canvas once and sampled by the terrain shader, so the
 * dark ring under every object is independent of the terrain grid resolution
 * and can never z-fight with it.
 */
export function collectBlobs(plan, layout) {
  const blobs = plan.shadows.map((s) => ({ x: s.x, z: s.z, r: s.r * 1.15, a: Math.min(0.9, s.a * 1.7) }));
  for (const it of layout.items) {
    const k = kitSize(it.id, it.s);
    const span = Math.max(k.w, k.d);
    if (span < 0.5) continue;
    const tall = k.h > 1.6;
    blobs.push({
      x: it.x + (k.cx * Math.cos(it.ry) + k.cz * Math.sin(it.ry)),
      z: it.z + (-k.cx * Math.sin(it.ry) + k.cz * Math.cos(it.ry)),
      w: k.w * (tall ? 1.16 : 1.5),
      d: k.d * (tall ? 1.16 : 1.5),
      ry: it.ry,
      a: tall ? 0.72 : 0.5,
    });
  }
  return blobs;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

export function buildContactMap(blobs) {
  const W = 1024;
  const H = 2048;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const sx = W / AO_REGION.w;
  const sz = H / AO_REGION.d;
  for (const b of blobs) {
    const px = (b.x - AO_REGION.x0) * sx;
    const py = (b.z - AO_REGION.z0) * sz;
    if (b.r !== undefined) {
      const r = b.r * sx;
      const g = ctx.createRadialGradient(px, py, r * 0.2, px, py, r);
      g.addColorStop(0, `rgba(255,255,255,${b.a})`);
      g.addColorStop(0.55, `rgba(255,255,255,${b.a * 0.55})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const soft = Math.max(0.5, Math.min(b.w, b.d) * 0.3);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-b.ry);
      ctx.fillStyle = '#fff';
      for (let i = 0; i < 5; i++) {
        const grow = (i / 4) * soft * 2;
        ctx.globalAlpha = b.a * 0.24;
        roundRect(ctx, (-b.w / 2 - grow) * sx, (-b.d / 2 - grow) * sz, (b.w + grow * 2) * sx, (b.d + grow * 2) * sz, Math.min(b.w, b.d) * 0.3 * sx);
        ctx.fill();
      }
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
