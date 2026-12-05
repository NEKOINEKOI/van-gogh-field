// Verifies the synthesised music actually produces signal: taps the master bus with an analyser
// while the game runs, reports RMS / peak per second and any page errors.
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
const SECONDS = Number(process.env.SECONDS || 12);

const browser = await puppeteer.launch({
  executablePath,
  headless: 'new',
  protocolTimeout: 900000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--window-size=320,180'],
});
const page = await browser.newPage();
await page.setViewport({ width: 320, height: 180 });
const errors = [];
page.on('pageerror', (e) => { errors.push(String(e)); console.log('PAGEERROR', String(e)); });
page.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.log('CONSOLE', m.text()); } });
await page.evaluateOnNewDocument(() => {
  window.__master = null;
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (dest === this.context.destination) window.__master = this;
    return connect.call(this, dest, ...rest);
  };
});
await page.goto(pathToFileURL(resolve(root, 'dist/index.html')).href);
try {
  await page.waitForFunction(() => window.__vg, { timeout: 180000 });
} catch (e) {
  console.log('no __vg; fail overlay:', await page.evaluate(() => document.getElementById('fail')?.textContent || '(empty)'));
  await browser.close();
  process.exit(1);
}
await page.evaluate(() => {
  __vg.dbg.autoPause = false;
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp', bubbles: true }));
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowUp', bubbles: true }));
  const an = __master.context.createAnalyser();
  an.fftSize = 2048;
  __master.connect(an);
  window.__an = an;
});
const rows = [];
for (let s = 0; s < SECONDS; s++) {
  const r = await page.evaluate(() => new Promise((res) => {
    const an = window.__an;
    const buf = new Float32Array(an.fftSize);
    let peak = 0;
    let sum = 0;
    let n = 0;
    const t0 = performance.now();
    const tick = () => {
      an.getFloatTimeDomainData(buf);
      for (let i = 0; i < buf.length; i++) {
        const v = buf[i];
        if (!Number.isFinite(v)) continue;
        const a = Math.abs(v);
        if (a > peak) peak = a;
        sum += v * v;
        n++;
      }
      if (performance.now() - t0 < 900) return requestAnimationFrame(tick);
      res({ rms: Math.sqrt(sum / Math.max(1, n)), peak, state: __master.context.state, t: +__master.context.currentTime.toFixed(1) });
    };
    requestAnimationFrame(tick);
  }));
  rows.push(r);
}
for (const [i, r] of rows.entries()) console.log(`t=${r.t}s  rms=${r.rms.toFixed(4)}  peak=${r.peak.toFixed(3)}  ${r.state}`);
const loud = rows.filter((r) => r.rms > 0.003).length;
const clipped = rows.filter((r) => r.peak >= 0.999).length;
console.log(`seconds with signal: ${loud}/${rows.length}, clipped: ${clipped}`);
console.log('errors', errors.length ? errors.slice(0, 5) : 'none');
await browser.close();
process.exit(loud >= rows.length * 0.6 && clipped === 0 && !errors.length ? 0 : 1);
