// Sanity check for the layout: route clearance over terrain, bridge arch clearance, river profile.
import { ROUTE, groundHeight, bakeHeights, heightAt, riverDist, waterY, MANOR, BRIDGE } from '../src/world.js';

bakeHeights();
let minClear = Infinity;
let minAt = null;
const rows = [];
for (let i = 0; i < ROUTE.samples.length; i += 8) {
  const s = ROUTE.samples[i];
  const g = groundHeight(s.p.x, s.p.z);
  const c = s.p.y - Math.max(g, waterY(s.p.z));
  if (c < minClear) {
    minClear = c;
    minAt = s;
  }
  rows.push(
    `${String(i).padStart(3)} s=${s.s.toFixed(0).padStart(5)} x=${s.p.x.toFixed(1).padStart(7)} z=${s.p.z
      .toFixed(1)
      .padStart(7)} y=${s.p.y.toFixed(1).padStart(6)} ground=${g.toFixed(1).padStart(6)} clear=${c.toFixed(1).padStart(5)} slope=${(
      s.dir.y * 57.3
    ).toFixed(0).padStart(4)}`
  );
}
console.log(rows.join('\n'));
console.log('route length', ROUTE.length.toFixed(0), 'min clearance', minClear.toFixed(2), 'at z', minAt.p.z.toFixed(0));
console.log('manor ground', heightAt(MANOR.x, MANOR.z).toFixed(2));
console.log('bridge baseY', BRIDGE.baseY, 'arch top', BRIDGE.baseY + BRIDGE.spring + BRIDGE.archR, 'deck', BRIDGE.baseY + BRIDGE.deck);
// river cross-section at the bridge
for (const dx of [-30, -25, -20, -17, -13, -9, -5, -2, 0, 2, 5, 9, 13, 17, 20, 25, 30]) {
  console.log('river x=' + dx, 'h=' + heightAt(dx, BRIDGE.z).toFixed(2), 'rd=' + riverDist(dx, BRIDGE.z).toFixed(1));
}
