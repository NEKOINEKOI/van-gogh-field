import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find((p) => existsSync(p));

const browser = await puppeteer.launch({
  executablePath,
  headless: 'new',
  protocolTimeout: 900000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--window-size=320,180'],
});
const page = await browser.newPage();
await page.setViewport({ width: 320, height: 180 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(pathToFileURL(resolve(root, 'dist/index.html')).href);
await page.waitForFunction(() => window.__vg, { timeout: 180000 });
await page.evaluate(() => {
  __vg.dbg.autoPause = false;
  __vg.dbg.speed = 1;
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp', bubbles: true }));
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowUp', bubbles: true }));
});

for (const s of [65, 150, 420, 700, 1000, 1330]) {
  const row = await page.evaluate((target) => new Promise((res) => {
    const route = __vg.route;
    let best = route[0];
    for (const r of route) if (Math.abs(r.s - target) < Math.abs(best.s - target)) best = r;
    __vg.flight.place({ x: best.p[0], y: best.p[1], z: best.p[2] }, best.yaw, 0);
    let n = 20;
    const f = () => {
      if (n-- > 0) return requestAnimationFrame(f);
      const i = __vg.info();
      res({ s: target, tris: i.tris, calls: i.calls });
    };
    requestAnimationFrame(f);
  }), s);
  console.log(`s=${row.s}  tris=${row.tris}  calls=${row.calls}`);
}
console.log('errors', errors.length ? errors.slice(0, 5) : 'none');
await browser.close();
