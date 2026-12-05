// Aircraft + leaves check: screenshots of the glider from several angles at slow/cruise/boost,
// and proof that leaves only appear after a collision.
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'shots');
mkdirSync(outDir, { recursive: true });
const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find((p) => existsSync(p));

const W = Number(process.env.W || 800);
const H = Number(process.env.H || 450);
// Software rendering is slow, so the pre-roll and the shot groups are both adjustable:
// PRE=26 ONLY=chase,ears node tools/check-glider.mjs
const PRE = Number(process.env.PRE || 45);
const ONLY = (process.env.ONLY || 'wing,chase,ears,leaves').split(',');
const want = (g) => ONLY.includes(g);
const browser = await puppeteer.launch({
  executablePath,
  headless: 'new',
  protocolTimeout: 900000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--window-size=${W},${H}`],
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(pathToFileURL(resolve(root, 'dist/index.html')).href);
await page.waitForFunction(() => window.__vg, { timeout: 240000 });

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

const frames = (n) => page.evaluate((k) => new Promise((r) => {
  const f = () => (k-- > 0 ? requestAnimationFrame(f) : r());
  requestAnimationFrame(f);
}), n);
const alive = () => page.evaluate(() => {
  const t = __vg.dbg.leaves.uniforms.uTime.value;
  const a = __vg.dbg.leaves.time.array;
  let n = 0;
  for (let i = 0; i < a.length; i += 2) {
    const dt = t - a[i];
    if (dt >= 0 && dt <= 3.8) n++;
  }
  return n;
});

await page.evaluate(() => {
  __vg.dbg.autoPause = false;
  __vg.dbg.speed = 1;
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp', bubbles: true }));
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowUp', bubbles: true }));
});
await frames(40);

const banner = await page.evaluate(() => ({
  note: !!document.getElementById('note'),
  text: document.body.innerText.includes('后期处理不出画面'),
}));
check('no post-processing banner in the page', !banner.note && !banner.text, JSON.stringify(banner));

const ambient = await alive();
check('no leaves in the air during a clean flight', ambient === 0, `alive=${ambient}`);

/** Fly at `speed` for a moment, then freeze and park the camera at (right, up, back) from the craft. */
async function pose(name, speed, key, off, look = [0, 0.2, 0], chase = false) {
  await page.evaluate(({ speed, key }) => {
    const route = __vg.route;
    const best = route.find((r) => r.s > 150) || route[0];
    __vg.flight.place({ x: best.p[0], y: best.p[1] + 20, z: best.p[2] }, best.yaw, speed);
    __vg.flight.invuln = 0;
    __vg.dbg.freeze = false;
    __vg.dbg.speed = 1;
    __vg.cam.snap = true;
    for (const code of ['Space', 'ShiftLeft']) window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
    if (key) window.dispatchEvent(new KeyboardEvent('keydown', { code: key, bubbles: true }));
  }, { speed, key });
  await frames(PRE);
  await page.evaluate(({ off, look, chase }) => {
    __vg.dbg.freeze = true;
    if (chase) return;
    const p = __vg.flight.pos;
    const yaw = __vg.flight.yaw;
    const fx = Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = Math.sin(yaw);
    __vg.cam.pos.set(p.x + rx * off[0] - fx * off[2], p.y + off[1], p.z + rz * off[0] - fz * off[2]);
    __vg.cam.look.set(p.x + rx * look[0] - fx * look[2], p.y + look[1], p.z + rz * look[0] - fz * look[2]);
  }, { off, look, chase });
  await frames(3);
  const speedNow = await page.evaluate(() => __vg.flight.speed);
  await page.screenshot({ path: resolve(outDir, name) });
  console.log(`shot ${name}  speed=${speedNow.toFixed(1)}`);
  return speedNow;
}

if (want('wing')) {
  await pose('g1-rear-cruise.png', 21, null, [0, 2.4, 6.5]);
  await pose('g2-close-cruise.png', 21, null, [2.6, 1.5, 3.6]);
  await pose('g3-side-cruise.png', 21, null, [5.2, 0.9, 0.6]);
  await pose('g4-top-cruise.png', 21, null, [0.01, 7.5, 2.5]);
  await pose('g5-rear-boost.png', 34, 'Space', [0, 2.4, 6.5]);
  await pose('g6-rear-slow.png', 12, 'ShiftLeft', [0, 2.4, 6.5]);
}
if (want('chase')) {
  await pose('g10-chase-cruise.png', 21, null, null, null, true);
  await pose('g11-chase-boost.png', 34, 'Space', null, null, true);
}

const ears = [];
if (want('ears')) {
  for (const [label, speed, key] of [['slow', 12, 'ShiftLeft'], ['cruise', 21, null], ['boost', 34, 'Space']]) {
    await page.evaluate(({ speed, key }) => {
      const route = __vg.route;
      const best = route.find((r) => r.s > 150) || route[0];
      __vg.flight.place({ x: best.p[0], y: best.p[1] + 20, z: best.p[2] }, best.yaw, speed);
      __vg.flight.invuln = 0;
      __vg.dbg.freeze = false;
      __vg.dbg.speed = 1;
      __vg.cam.snap = true;
      for (const code of ['Space', 'ShiftLeft']) window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
      if (key) window.dispatchEvent(new KeyboardEvent('keydown', { code: key, bubbles: true }));
    }, { speed, key });
    await frames(PRE);
    const d = await page.evaluate(() => new Promise((res) => {
      const acc = { down: 0, back: 0, out: 0 };
      let n = 0;
      const tick = () => {
        const m = __vg.glider.ears[0].matrixWorld.elements;
        const v = [-m[4], -m[5], -m[6]];
        const yaw = __vg.flight.yaw;
        const fx = Math.sin(yaw), fz = -Math.cos(yaw);
        const rx = Math.cos(yaw), rz = Math.sin(yaw);
        acc.down += v[1];
        acc.back += -(v[0] * fx + v[2] * fz);
        acc.out += -(v[0] * rx + v[2] * rz);
        if (++n < 20) requestAnimationFrame(tick);
        else res({ down: acc.down / n, back: acc.back / n, out: acc.out / n });
      };
      requestAnimationFrame(tick);
    }));
    await page.evaluate(({ off, look }) => {
      __vg.dbg.freeze = true;
      const p = __vg.flight.pos;
      const yaw = __vg.flight.yaw;
      const fx = Math.sin(yaw), fz = -Math.cos(yaw);
      const rx = Math.cos(yaw), rz = Math.sin(yaw);
      __vg.cam.pos.set(p.x + rx * off[0] - fx * off[2], p.y + off[1], p.z + rz * off[0] - fz * off[2]);
      __vg.cam.look.set(p.x + rx * look[0] - fx * look[2], p.y + look[1], p.z + rz * look[0] - fz * look[2]);
    }, { off: [3.4, 0.9, 1.6], look: [0, 0.6, 0] });
    await frames(3);
    await page.screenshot({ path: resolve(outDir, `ear-${label}.png`) });
    ears.push({ label, ...d });
    console.log(`ear ${label}: down=${d.down.toFixed(2)} back=${d.back.toFixed(2)} out=${d.out.toFixed(2)}`);
  }
  const sweep = (k) => ears[k].back - ears[0].back;
  check('ears swing back with speed', sweep(1) > 0.2 && sweep(2) > sweep(1) + 0.1,
    `back slow=${ears[0].back.toFixed(2)} cruise=${ears[1].back.toFixed(2)} boost=${ears[2].back.toFixed(2)}`);
  check('ears flare outward when boosting', ears[2].out > ears[0].out + 0.2,
    `out slow=${ears[0].out.toFixed(2)} boost=${ears[2].out.toFixed(2)}`);
}

const ear = await page.evaluate(() => {
  const e = __vg.flight.speed;
  return { speed: e };
});
if (want('leaves')) {
  await page.evaluate(() => {
    for (const code of ['Space', 'ShiftLeft']) window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
    const c = __vg.dbg.canopies[0];
    __vg.flight.place({ x: c.x, y: c.y, z: c.z }, 0, 21);
    __vg.flight.invuln = 5;
    __vg.dbg.freeze = false;
    __vg.dbg.bump();
  });
  await frames(4);
  const burst = await alive();
  check('leaves burst after a collision', burst > 0, `alive=${burst}`);
}
console.log('last speed', ear.speed.toFixed(1));
console.log('errors', errors.length ? errors.slice(0, 5) : 'none');
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
