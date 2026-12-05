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

const W = Number(process.env.W || 960);
const H = Number(process.env.H || 540);
const FRAMES = Number(process.env.FRAMES || 24);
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
await page.waitForFunction(() => window.__vg, { timeout: 180000 });
await page.evaluate((start) => {
  __vg.dbg.autoPause = false;
  __vg.dbg.speed = 1;
  if (start) return;
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp', bubbles: true }));
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowUp', bubbles: true }));
}, process.env.NOSTART === '1');

// argv: "s:name" or "s:name:dx,dy,dz[:lx,ly,lz]" (camera offset from the glider, world axes)
const jobs = process.argv.slice(2).map((a) => {
  const [s, name, off, look] = a.split(':');
  return {
    s: Number(s),
    name: name || `s${s}.png`,
    off: off ? off.split(',').map(Number) : null,
    look: look ? look.split(',').map(Number) : null,
    frames: FRAMES,
  };
});
if (!jobs.length) jobs.push({ s: 150, name: 'probe.png' });

for (const job of jobs) {
  const t = Date.now();
  await page.evaluate((job) => new Promise((res) => {
    const route = __vg.route;
    let best = route[0];
    for (const r of route) if (Math.abs(r.s - job.s) < Math.abs(best.s - job.s)) best = r;
    __vg.flight.place({ x: best.p[0], y: best.p[1], z: best.p[2] }, best.yaw, 0);
    __vg.flight.invuln = 0;
    __vg.cam.snap = !job.off;
    __vg.dbg.freeze = !!job.off;
    if (job.off) {
      const p = __vg.flight.pos;
      __vg.cam.pos.set(p.x + job.off[0], p.y + job.off[1], p.z + job.off[2]);
      const l = job.look || [0, 0, 0];
      __vg.cam.look.set(p.x + l[0], p.y + l[1], p.z + l[2]);
    }
    let n = job.frames;
    const f = () => (n-- > 0 ? requestAnimationFrame(f) : res());
    requestAnimationFrame(f);
  }), job);
  await page.screenshot({ path: resolve(outDir, job.name) });
  console.log(`${job.name}  s=${job.s}  ${((Date.now() - t) / 1000).toFixed(1)}s`);
}
console.log('errors', errors.length ? errors.slice(0, 5) : 'none');
await browser.close();
