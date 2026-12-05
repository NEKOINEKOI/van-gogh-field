import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shots = resolve(root, 'shots');
mkdirSync(shots, { recursive: true });

const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) throw new Error('No Chrome/Edge found. Set CHROME_PATH.');

const W = Number(process.env.W || 480);
const H = Number(process.env.H || 270);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

const browser = await puppeteer.launch({
  executablePath,
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--window-size=${W},${H}`],
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

const url = pathToFileURL(resolve(root, 'dist/index.html')).href;
await page.goto(url);
await page.waitForFunction(() => window.__vg, { timeout: 240000 });
await page.evaluate(() => { __vg.dbg.autoPause = false; });
const frames = (n = 2) => page.evaluate((k) => new Promise((r) => {
  const f = () => (k-- > 0 ? requestAnimationFrame(f) : r());
  requestAnimationFrame(f);
}), n);

const before = await page.evaluate(() => __vg.probe());
check('scene renders before the context loss', before.centres.length === 4 && before.max - before.min > 20, JSON.stringify(before));
await page.screenshot({ path: resolve(shots, 'ctx-0-before.png') });

await page.evaluate(() => __vg.loseContext());
await frames(3);
const lost = await page.evaluate(() => ({ lost: __vg.info().lost, shown: !document.getElementById('lost').classList.contains('hide') }));
check('context loss is caught and the overlay shows', lost.lost === 1 && lost.shown, JSON.stringify(lost));
await page.screenshot({ path: resolve(shots, 'ctx-1-lost.png') });

await page.evaluate(() => __vg.restoreContext());
await sleep(1500);
await frames(3);
const after = await page.evaluate(() => ({ px: __vg.probe(), lost: __vg.info().lost, shown: !document.getElementById('lost').classList.contains('hide'), fail: document.getElementById('fail').style.display }));
check('context restore hides the overlay', !after.shown && after.fail !== 'flex', JSON.stringify({ shown: after.shown, fail: after.fail }));
check('scene renders again after the restore', after.px.centres.length === 4 && after.px.max - after.px.min > 20, JSON.stringify(after.px));
await page.screenshot({ path: resolve(shots, 'ctx-2-restored.png') });

const raw = await page.goto(url + '?raw');
await raw;
await page.waitForFunction(() => window.__vg, { timeout: 240000 });
await page.evaluate(() => { __vg.dbg.autoPause = false; });
await frames(3);
const rawProbe = await page.evaluate(() => ({ px: __vg.probe(), post: __vg.info().post }));
check('the no-post-processing fallback renders the scene', rawProbe.post === false && rawProbe.px.centres.length === 4 && rawProbe.px.max - rawProbe.px.min > 20, JSON.stringify(rawProbe));
await page.screenshot({ path: resolve(shots, 'ctx-3-raw.png') });

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nall context checks passed');
process.exit(failed ? 1 : 0);
