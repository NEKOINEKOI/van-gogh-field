import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BRIDGE } from '../src/world.js';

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

const SPEED = Number(process.env.SPEED || 40);
const ASPEED = Number(process.env.ASPEED || 10);
const W = Number(process.env.W || 320);
const H = Number(process.env.H || 180);
const SW = Number(process.env.SHOT_W || 960);
const SH = Number(process.env.SHOT_H || 540);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t00 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t00) / 1000).toFixed(0)}s]`, ...a);

const results = { checks: [], notes: [] };
function check(name, ok, detail = '') {
  results.checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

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

await page.goto(pathToFileURL(resolve(root, 'dist/index.html')).href);
await page.waitForFunction(() => window.__vg, { timeout: 180000 });
await page.evaluate(() => { __vg.dbg.autoPause = false; });
const info = await page.evaluate(() => ({ total: __vg.state().total, meadow: __vg.state().meadow, nodes: __vg.nodes.length, info: __vg.info(), gate: __vg.gate }));
log('loaded', JSON.stringify(info));

const state = () => page.evaluate(() => __vg.state());
const frames = (n = 2) => page.evaluate((k) => new Promise((r) => {
  const f = () => (k-- > 0 ? requestAnimationFrame(f) : r());
  requestAnimationFrame(f);
}), n);

const canvasSize = (w) => page.waitForFunction((target) => document.querySelector('canvas').width === target, { timeout: 120000 }, w).catch(() => {});

async function shot(name) {
  const t = Date.now();
  await page.evaluate(() => { __vg.dbg.freeze = true; });
  await page.setViewport({ width: SW, height: SH });
  await canvasSize(SW);
  await frames(1);
  await page.screenshot({ path: resolve(shots, name) });
  await page.setViewport({ width: W, height: H });
  await canvasSize(W);
  await frames(1);
  await page.evaluate(() => { __vg.dbg.freeze = false; });
  log(`shot ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
}

async function clickCard(sel) {
  await page.evaluate(() => { __vg.dbg.freeze = true; });
  await page.setViewport({ width: SW, height: SH });
  await canvasSize(SW);
  await frames(1);
  const rect = await page.evaluate((s) => {
    const b = document.querySelector(s).getBoundingClientRect();
    return [b.x, b.y, b.width, b.height].map(Math.round);
  }, sel);
  log(`click ${sel} rect`, JSON.stringify(rect));
  await page.click(sel);
  await page.setViewport({ width: W, height: H });
  await canvasSize(W);
  await frames(1);
  await page.evaluate(() => { __vg.dbg.freeze = false; });
}

/** Click with the simulation frozen, so the click cannot be followed by an unknown amount of flight. */
async function clickFrozen(sel) {
  const t = Date.now();
  await page.evaluate(() => { __vg.dbg.freeze = true; });
  await frames(1);
  await page.click(sel);
  await frames(2);
  const s = await state();
  await page.evaluate(() => { __vg.dbg.freeze = false; });
  log(`click ${sel} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
  return s;
}

await frames(3);
await shot('00-ready.png');

// ---------- A: real (trusted) keyboard events drive the craft ----------
await page.evaluate((s) => { __vg.dbg.speed = s; }, ASPEED);
let a = await state();
// Holds are measured in game time, not wall time: software rendering runs slower than real time,
// so a wall-clock hold would press the key for fewer simulated seconds than a player would get.
const hold = async (key, ms) => {
  await page.keyboard.down(key);
  const wall = Date.now();
  let t0 = null;
  for (;;) {
    const s = await state();
    if (s.mode === 'flying') {
      if (t0 === null) t0 = s.clock;
      if (s.clock - t0 >= ms / 1000) break;
    }
    if (Date.now() - wall > 60000) break;
    await sleep(100);
  }
  const s = await state();
  await page.keyboard.up(key);
  return s;
};
let b = await hold('ArrowUp', 2500);
check('ArrowUp takes off and climbs', b.mode === 'flying' && b.pitch > 0.08 && b.pos[1] > a.pos[1] + 0.2, `mode=${b.mode} pitch=${b.pitch.toFixed(2)} y ${a.pos[1].toFixed(2)} -> ${b.pos[1].toFixed(2)}`);
let c = await hold('ArrowLeft', 2200);
check('ArrowLeft banks and turns left', c.yaw < b.yaw - 0.03 && c.roll < -0.05, `yaw ${b.yaw.toFixed(2)} -> ${c.yaw.toFixed(2)} roll=${c.roll.toFixed(2)}`);
let d = await hold('ArrowRight', 2200);
check('ArrowRight banks and turns right', d.yaw > c.yaw + 0.03 && d.roll > 0.05, `yaw ${c.yaw.toFixed(2)} -> ${d.yaw.toFixed(2)} roll=${d.roll.toFixed(2)}`);
// climb first: near the ground the flight model levels the craft out, so a dive from down there proves nothing
const pre = await hold('ArrowUp', 1500);
let e = await hold('ArrowDown', 2200);
check('ArrowDown dives', e.pitch < pre.pitch - 0.08, `pitch ${pre.pitch.toFixed(2)} -> ${e.pitch.toFixed(2)}`);
check('no collision while testing the controls', e.bumps === 0, `bumps=${e.bumps} s=${e.s.toFixed(0)}`);

const f1 = await hold('Space', 3000);
check('Space accelerates above cruise speed', f1.speed > 27, `speed=${f1.speed.toFixed(1)} (cruise ${await page.evaluate(() => __vg.tune.cruise)})`);
const f2 = await hold('ShiftLeft', 3000);
check('Shift slows below cruise speed', f2.speed < 15, `speed=${f2.speed.toFixed(1)}`);

await page.keyboard.press('KeyP');
await sleep(400);
const p1 = await state();
await sleep(1500);
const p2 = await state();
check('P pauses and the world stops', p1.paused && p2.paused && p2.clock === p1.clock && p2.pos[2] === p1.pos[2], `paused=${p1.paused} clock ${p1.clock.toFixed(2)} -> ${p2.clock.toFixed(2)}`);
await page.keyboard.press('KeyP');
await sleep(800);
const p3 = await state();
check('P resumes', !p3.paused && p3.clock > p2.clock, `paused=${p3.paused} clock=${p3.clock.toFixed(2)}`);

a = await clickFrozen('#replay');
check('replay button restarts the run', a.mode === 'flying' && a.count === 0 && a.s < 130, `mode=${a.mode} count=${a.count} s=${a.s.toFixed(1)}`);

// ---------- A2: flying into the bridge pier bounces the craft instead of teleporting it ----------
const pierZ = BRIDGE.z + BRIDGE.halfWidth;
await page.evaluate(() => { __vg.dbg.events.length = 0; });
await page.evaluate((z, y) => {
  __vg.flight.place({ x: 0, y, z }, 0, 20);
}, pierZ + 45, BRIDGE.baseY + 3);
const b0 = await state();
const tB = Date.now();
let bumped = null;
while (Date.now() - tB < 60000) {
  const s = await state();
  if (s.bumps > 0) { bumped = s; break; }
  await sleep(150);
}
const evB = await page.evaluate(() => __vg.dbg.events.filter((ev) => ev.kind === 'bump' || ev.kind === 'respawn' || ev.kind === 'lost'));
check('hitting the bridge pier bounces the craft (no teleport back to a node)', !!bumped && evB.length > 0 && evB[0].kind === 'bump' && Math.hypot(evB[0].p[0], evB[0].p[2] - BRIDGE.z) < 30,
  bumped ? `bumps=${bumped.bumps} first event=${evB[0] ? evB[0].kind : 'none'} at z=${evB[0] ? evB[0].p[2].toFixed(1) : '?'} (started z=${b0.pos[2].toFixed(1)})` : 'no bump');
await page.evaluate(() => { __vg.dbg.events.length = 0; });
await clickFrozen('#replay');

// ---------- B: autopilot presses the same key handlers, once per simulation step ----------
const marks = [
  { s: 150, name: '01-wheat.png' },
  { s: 420, name: '02-orchard.png' },
  { s: 688, name: '03-bridge-approach.png' },
  { s: 726, name: '04-bridge-arch.png' },
  { s: 1000, name: '05-village.png' },
  { s: 1150, name: '06-rainbow.png' },
  { s: 1330, name: '06b-gate.png' },
];
await page.evaluate((markList, speed) => {
  const CODE = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' };
  const held = new Set();
  const set = (want) => {
    for (const k in CODE) {
      if (want.has(k) && !held.has(k)) {
        held.add(k);
        window.dispatchEvent(new KeyboardEvent('keydown', { code: CODE[k], bubbles: true }));
      } else if (!want.has(k) && held.has(k)) {
        held.delete(k);
        window.dispatchEvent(new KeyboardEvent('keyup', { code: CODE[k], bubbles: true }));
      }
    }
  };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const wrap = (ang) => Math.atan2(Math.sin(ang), Math.cos(ang));
  const route = __vg.route;
  const routeAt = (s) => {
    let best = route[0];
    for (const r of route) if (Math.abs(r.s - s) < Math.abs(best.s - s)) best = r;
    return best;
  };
  const aim = (st, tgt) => {
    const want = new Set();
    const [x, y, z] = st.pos;
    const dx = tgt[0] - x, dz = tgt[2] - z;
    const err = wrap(Math.atan2(dx, -dz) - st.yaw);
    const turn = clamp(err * 3.2, -1, 1);
    if (turn > 0.14) want.add('right');
    else if (turn < -0.14) want.add('left');
    const wantPitch = Math.atan2(tgt[1] - y, Math.max(Math.hypot(dx, dz), 14));
    const cl = clamp((wantPitch - st.pitch) * 5 + wantPitch * 0.5, -1, 1);
    if (cl > 0.22) want.add('up');
    else if (cl < -0.22) want.add('down');
    return want;
  };
  const ap = {
    mode: 'route', phase: 'collect', first: null, minDist: 1e9, saw: false, done: false,
    bridge: null, bumpsAtBridge: null, maxCount: 0, steps: 0, pending: null, marks: markList,
  };
  const nextSeed = (st) => {
    const seeds = __vg.seeds();
    for (const sd of seeds) {
      if (sd.taken) continue;
      const ds = sd.s - st.s;
      if (ds > 1 && ds < 30) return sd;
    }
    return null;
  };
  const tick = (dt) => {
    if (dt <= 0) return;
    const st = __vg.state();
    let want = new Set();
    ap.steps++;
    if (st.count > ap.maxCount) ap.maxCount = st.count;
    if (st.pos[2] < -626 && st.pos[2] > -654 && ap.bumpsAtBridge === null) ap.bumpsAtBridge = st.bumps;
    if (!ap.bridge && st.pos[2] <= -640) ap.bridge = { x: st.pos[0], y: st.pos[1], z: st.pos[2], bumpsBefore: ap.bumpsAtBridge };
    if (ap.bridge && st.pos[2] <= -660 && ap.bridge.bumpsAfter === undefined) ap.bridge.bumpsAfter = st.bumps;
    if (ap.mode === 'route') {
      if (st.mode === 'flying') {
        const seed = nextSeed(st);
        want = aim(st, seed ? seed.p : routeAt(st.s + 24).p);
        if (!ap.pending) {
          const m = ap.marks.find((mk) => !mk.done && st.s >= mk.s);
          if (m) { m.done = true; ap.pending = m.name; __vg.dbg.freeze = true; }
        }
      }
    } else if (ap.mode === 'revisit') {
      if (!ap.first) ap.first = __vg.seeds()[0];
      const first = ap.first;
      if (ap.phase === 'collect') {
        if (st.mode === 'flying') {
          const seed = nextSeed(st);
          want = aim(st, seed ? seed.p : routeAt(st.s + 24).p);
          if (st.count >= 1 && st.s > first.s + 26) ap.phase = 'turn';
        }
      } else if (ap.phase === 'turn') {
        want.add('left');
        want.add('up');
        if (Math.abs(wrap(st.yaw - Math.PI)) < 0.3) ap.phase = 'back';
      } else if (ap.phase === 'back') {
        want = aim(st, first.p);
        const dist = Math.hypot(first.p[0] - st.pos[0], first.p[1] - st.pos[1], first.p[2] - st.pos[2]);
        if (dist < ap.minDist) ap.minDist = dist;
        if (dist < 4.2) ap.saw = true;
        if (ap.saw && dist > 25) ap.done = true;
      }
    }
    set(want);
  };
  __vg.dbg.hook = tick;
  __vg.dbg.speed = speed;
  window.__ap = ap;
}, marks, SPEED);

const t0 = Date.now();
let st = await state();
let lastLog = 0;
while (st.mode === 'flying' && Date.now() - t0 < 900000) {
  const p = await page.evaluate(() => ({ pending: __ap.pending, st: __vg.state() }));
  st = p.st;
  if (p.pending) {
    log(`pending ${p.pending} at s=${st.s.toFixed(0)}`);
    await shot(p.pending);
    await page.evaluate(() => { __ap.pending = null; __vg.dbg.freeze = false; });
  } else if (Date.now() - lastLog > 20000) {
    lastLog = Date.now();
    log(`progress s=${st.s.toFixed(0)} count=${st.count} bumps=${st.bumps} y=${st.pos[1].toFixed(1)} clock=${st.clock.toFixed(1)}`);
  }
  await sleep(200);
  st = await state();
}
const ap1 = await page.evaluate(() => ({ ...__ap }));
const seeds1 = await page.evaluate(() => __vg.seeds());
const events1 = await page.evaluate(() => __vg.dbg.events);
log('run 1 ended', JSON.stringify({ mode: st.mode, clock: st.clock, count: st.count, bumps: st.bumps, s: st.s, steps: ap1.steps, wall: (Date.now() - t0) / 1000 }));
if (events1.length) log('events', JSON.stringify(events1.slice(0, 12)));

const fps = await page.evaluate(() => new Promise((r) => {
  let n = 0;
  const t = performance.now();
  const f = () => { n++; if (performance.now() - t < 5000) requestAnimationFrame(f); else r(n / 5); };
  requestAnimationFrame(f);
}));
results.notes.push(`headless software-GL frame rate: ${fps.toFixed(1)} fps at ${W}x${H} (real GPU not measured)`);

check('run 1 flew through the rainbow gate and finished', st.mode === 'finished', `mode=${st.mode}, game clock=${st.clock.toFixed(1)}s, bumps=${st.bumps}`);
check('bridge arch passed (right arch, x near 9.5, below arch crown)', !!ap1.bridge && Math.abs(ap1.bridge.x - 9.5) < 4 && ap1.bridge.y < 7.6, ap1.bridge ? `x=${ap1.bridge.x.toFixed(2)} y=${ap1.bridge.y.toFixed(2)} z=${ap1.bridge.z.toFixed(1)}` : 'never reached the bridge');
check('no collision while passing the bridge', !!ap1.bridge && ap1.bridge.bumpsBefore === ap1.bridge.bumpsAfter, ap1.bridge ? `bumps ${ap1.bridge.bumpsBefore} -> ${ap1.bridge.bumpsAfter}` : '');
check('seeds collected on the run', st.count >= 20, `${st.count} / ${st.total}`);
check('collected count matches flagged seeds (each counted once)', seeds1.filter((s) => s.taken).length === st.count && st.count === ap1.maxCount, `flagged=${seeds1.filter((s) => s.taken).length} hud=${st.count} max=${ap1.maxCount}`);

await page.evaluate(() => { __ap.mode = 'idle'; });
await page.waitForFunction(() => !document.getElementById('card').classList.contains('hide'), { timeout: 120000 }).catch(() => {});
await shot('07-finish.png');

// ---------- C: replay resets, then fly back through a collected seed ----------
await page.evaluate((s) => { __vg.dbg.speed = s; }, SPEED);
await clickCard('#again');
await sleep(500);
st = await state();
const seeds2 = await page.evaluate(() => __vg.seeds());
check('replay button resets count to zero', st.count === 0 && seeds2.every((s) => !s.taken), `count=${st.count}, untaken=${seeds2.filter((s) => !s.taken).length}/${seeds2.length}`);
check('replay restarts at the take-off point', st.mode === 'flying' && st.s < 130, `mode=${st.mode} s=${st.s.toFixed(1)}`);

await page.evaluate(() => { __ap.mode = 'revisit'; __ap.phase = 'collect'; __ap.first = null; __ap.minDist = 1e9; __ap.saw = false; __ap.done = false; });
const t1 = Date.now();
while (Date.now() - t1 < 300000) {
  const ap = await page.evaluate(() => ({ done: __ap.done, phase: __ap.phase, minDist: __ap.minDist, saw: __ap.saw, s: __vg.state().s }));
  if (ap.done) break;
  if (Date.now() - lastLog > 20000) {
    lastLog = Date.now();
    log(`revisit phase=${ap.phase} s=${ap.s.toFixed(0)} minDist=${ap.minDist > 1e8 ? 'none' : ap.minDist.toFixed(1)}`);
  }
  await sleep(300);
}
const ap2 = await page.evaluate(() => ({ ...__ap }));
st = await state();
check('flying back through a collected seed does not count it twice', ap2.saw && st.count === 1, `count=${st.count}, second pass closest distance=${ap2.minDist > 1e8 ? 'none' : ap2.minDist.toFixed(2)} (collect radius 4.2)`);

st = await clickFrozen('#replay');
check('HUD replay button resets count to zero', st.count === 0, `count=${st.count}`);

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();

const failed = results.checks.filter((c) => !c.ok);
console.log(`\n${results.checks.length - failed.length}/${results.checks.length} checks passed`);
for (const n of results.notes) console.log('note:', n);
process.exit(failed.length ? 1 : 0);
