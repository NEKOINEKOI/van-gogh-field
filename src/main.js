import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildHaze } from './haze.js';
import { FOG_COLOR, FOG_DENSITY, SUN_DIR, ROUTE } from './world.js';
import { makeTextures } from './assets.js';
import { planFlora, buildFlora } from './flora.js';
import { buildTerrain, WIND } from './terrain.js';
import { buildSky, buildClouds, buildRainbow } from './sky.js';
import { buildWater } from './water.js';
import { buildMeadow, WAKE } from './meadow.js';
import { buildBridge } from './bridge.js';
import { buildVillage, villageLayout } from './village.js';
import { collectBlobs, buildContactMap, AO_REGION } from './contact.js';
import { Glider } from './glider.js';
import { Seeds } from './seeds.js';
import { LeafFall } from './leaves.js';
import { buildLife } from './life.js';
import { buildFish } from './fish.js';
import { Colliders, Flight, ChaseCam, NODES, nodeFor, TUNE } from './flight.js';
import { buildGate, GATE, gateCrossed } from './gate.js';
import { Sound } from './audio.js';
import { damp } from './util.js';
import { CLOUD_OFF } from './light.js';

const $ = (id) => document.getElementById(id);
const LITE_KEY = 'vg-lite';
const MAX_PIXELS = 2.6e6;
let wheatFar = 620;
let grassFar = 320;
let coverFar = 96;

function wantsLite() {
  try {
    if (new URLSearchParams(location.search).has('lite')) return true;
    return sessionStorage.getItem(LITE_KEY) === '1';
  } catch {
    return false;
  }
}

function wantsRaw() {
  try {
    return new URLSearchParams(location.search).has('raw');
  } catch {
    return false;
  }
}

function showFail(text) {
  const f = $('fail');
  f.textContent = '';
  const p = document.createElement('p');
  p.textContent = text;
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = '重新加载';
  b.addEventListener('click', () => location.reload());
  f.append(p, b);
  f.style.display = 'flex';
  $('loading').classList.add('hide');
}

function boot() {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    showFail('这台设备无法创建 WebGL 画面，游戏无法运行。');
    return;
  }
  const lite = wantsLite();
  if (lite) {
    wheatFar = 300;
    grassFar = 140;
    coverFar = 56;
  }
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (lite) dpr = Math.min(dpr, 1);
  let pixelRatio = dpr;
  renderer.setPixelRatio(pixelRatio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.86;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  const floatOK = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  const rtType = floatOK ? THREE.HalfFloatType : THREE.UnsignedByteType;
  let rtSamples = Math.min(lite ? 0 : 4, renderer.capabilities.maxSamples || 0);
  let postOK = !wantsRaw();
  const shadowSize = Math.min(2048, renderer.capabilities.maxTextureSize);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 6000);

  scene.add(new THREE.HemisphereLight('#b7d0ff', '#c89a5c', 0.55));
  const sun = new SunLight('#ffe4ad', 2.9);
  sun.position.copy(SUN_DIR);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.far = 420;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.08;
  sun.shadow.radius = 2.2;
  scene.add(sun);

  const tex = makeTextures();
  const plan = planFlora();
  const layout = villageLayout();
  const terrain = buildTerrain(tex, plan.shadows, buildContactMap(collectBlobs(plan, layout)), AO_REGION);
  const sky = buildSky(tex);
  const clouds = buildClouds(tex);
  const rainbow = buildRainbow();
  const water = buildWater(tex);
  const meadow = buildMeadow();
  const flora = buildFlora(plan, tex);
  const bridge = buildBridge(tex);
  const village = buildVillage(layout);
  const gate = buildGate();
  scene.add(terrain.group, sky.mesh, clouds.mesh, rainbow.mesh, water.mesh, meadow.group, flora.group, bridge.group, village.group, gate.group);

  function rebuildEnv() {
    if (scene.environment) scene.environment.dispose();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(sky.mesh.geometry, sky.mesh.material));
    scene.environment = pmrem.fromScene(envScene, 0, 1, 2000).texture;
    scene.environmentIntensity = 0.5;
    pmrem.dispose();
  }
  rebuildEnv();

  for (const g of [flora.group, village.group, bridge.group]) {
    g.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }
  terrain.group.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true;
  });
  meadow.group.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true;
  });
  water.mesh.receiveShadow = true;

  const glider = new Glider(tex);
  glider.root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  scene.add(glider.root);
  const seeds = new Seeds(tex);
  scene.add(seeds.group);
  const leaves = new LeafFall();
  scene.add(leaves.mesh);
  const life = buildLife(layout);
  scene.add(life.group);
  const fish = buildFish();
  scene.add(fish.mesh);
  const colliders = new Colliders();
  colliders.addSpheres(flora.colliders);
  colliders.addSpheres(village.spheres);
  colliders.addBoxes(village.boxes);
  const flight = new Flight(colliders);
  const cam = new ChaseCam(camera);
  const sound = new Sound();

  const composer = new EffectComposer(
    renderer,
    new THREE.WebGLRenderTarget(1, 1, { type: rtType, samples: rtSamples }),
  );
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.2, 0.7, 0.92));
  const haze = buildHaze();
  composer.addPass(haze);
  composer.addPass(new OutputPass());

  const timed = [terrain.uniforms, sky.uniforms, clouds.uniforms, water.uniforms, gate.uniforms, fish.uniforms, ...meadow.uniforms];

  let ready = false;
  let sizeW = 0;
  let sizeH = 0;
  function renderNow() {
    if (postOK) composer.render();
    else renderer.render(scene, camera);
  }
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    if (w < 2 || h < 2) return;
    sizeW = w;
    sizeH = h;
    pixelRatio = Math.max(0.5, Math.min(dpr, Math.sqrt(MAX_PIXELS / (w * h))));
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (ready) {
      updateHaze();
      renderNow();
    }
  }
  window.addEventListener('resize', resize);
  resize();

  function setSamples(n) {
    const w = composer.renderTarget1.width, h = composer.renderTarget1.height;
    composer.reset(new THREE.WebGLRenderTarget(w, h, { type: rtType, samples: n }));
  }

  const START = NODES[0];
  const rest = START.p.clone();
  rest.y = flight.floorAt(rest.x, rest.z) + 2.6;
  const GATE_NODE = (() => {
    let b = NODES[0];
    for (const n of NODES) if (n.s <= GATE.s - 40) b = n;
    return b;
  })();

  let mode = 'ready';
  let paused = false;
  let clock = 0;
  let time = 0;
  let veilT = 0;
  let bumps = 0;
  let bumpTimes = [];
  let finishT = 0;
  let last = -1;
  let contextLost = false;
  let lostCount = 0;
  let diagOn = false;
  let diagT = 0;
  let fps = 0;
  const dbg = { speed: 0, freeze: false, lite: false, hook: null, events: [], autoPause: true, leaves, canopies: plan.canopies, bump: (c) => bump(c || { nx: 0, ny: 1, nz: 0, depth: 0.1 }) };
  const liteParts = [meadow.group, flora.group, clouds.mesh];
  let liteApplied = false;
  const _prev = new THREE.Vector3();
  const _gv = new THREE.Vector3();
  const _sunP = new THREE.Vector3();
  const _camF = new THREE.Vector3();
  let wakeHead = 0;
  let wakeT = 0;

  function updateWake(dt) {
    for (const w of WAKE) w.w = Math.max(0, w.w - dt / 1.7);
    wakeT -= dt;
    if (wakeT <= 0) {
      wakeT = 0.11;
      const w = WAKE[wakeHead];
      w.set(flight.pos.x, flight.pos.y, flight.pos.z, 1);
      wakeHead = (wakeHead + 1) % WAKE.length;
    }
  }

  const _leafPush = new THREE.Vector3();
  /** Leaves only come down when the craft actually hits a tree, never on a fly-by. */
  function shakeCanopies(x, y, z) {
    for (const c of plan.canopies) {
      const dx = x - c.x;
      const dz = z - c.z;
      const reach = c.r + 3;
      if (dx * dx + dz * dz > reach * reach || Math.abs(y - c.y) > c.h * 0.5 + 9) continue;
      _leafPush.copy(flight.fwd).multiplyScalar(flight.speed);
      leaves.burst(c.x, c.y, c.z, c.r, c.h, _leafPush, c.colors, 70, time);
    }
  }

  function updateHaze() {
    camera.getWorldDirection(_camF);
    const facing = Math.max(0, _camF.dot(SUN_DIR));
    _sunP.copy(SUN_DIR).multiplyScalar(2000).add(camera.position).project(camera);
    haze.uniforms.uSun.value.set(_sunP.x * 0.5 + 0.5, _sunP.y * 0.5 + 0.5);
    haze.uniforms.uStrength.value = facing * facing;
    haze.uniforms.uAspect.value = camera.aspect;
  }

  const keys = new Set();
  const KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
    Space: 'boost', ShiftLeft: 'slow', ShiftRight: 'slow',
  };
  const steerKey = () => keys.has('left') || keys.has('right') || keys.has('up') || keys.has('down');

  function setCount(pulse) {
    $('num').textContent = String(seeds.collected);
    if (pulse) {
      const el = $('count');
      el.classList.remove('pulse');
      void el.offsetWidth;
      el.classList.add('pulse');
    }
  }

  function showCard(o) {
    $('cardTitle').textContent = o.title;
    $('cardTag').textContent = o.tag || '';
    $('cardTag').style.display = o.tag ? '' : 'none';
    $('cardText').textContent = o.text;
    $('cardText').className = o.big ? 'big' : '';
    $('cardSub').textContent = o.sub;
    $('cardKeys').style.display = o.keys ? '' : 'none';
    $('go').style.display = o.go ? '' : 'none';
    $('again').style.display = o.again ? '' : 'none';
    $('card').dataset.kind = o.kind;
    $('card').classList.remove('hide');
    $('hint').style.visibility = 'hidden';
  }

  function setPaused(v) {
    if (paused === v || (v && mode !== 'flying')) return;
    paused = v;
    $('pause').classList.toggle('hide', !v);
    if (v) {
      keys.clear();
      sound.suspend();
    } else {
      sound.resume();
    }
    dbg.events.push({ kind: v ? 'pause' : 'unpause', clock });
  }

  function takeoff() {
    mode = 'flying';
    flight.place(rest, START.yaw, 9);
    sound.init();
    $('card').classList.add('hide');
    $('hint').style.visibility = '';
  }

  function replay() {
    seeds.reset();
    setCount(false);
    clock = 0;
    veilT = 0;
    finishT = 0;
    bumps = 0;
    bumpTimes = [];
    paused = false;
    $('pause').classList.add('hide');
    flight.place(rest, START.yaw, 9);
    flight.invuln = 1;
    cam.snap = true;
    mode = 'flying';
    sound.init();
    $('card').classList.add('hide');
    $('hint').classList.remove('dim');
    $('hint').style.visibility = '';
  }

  function respawn(soft, node) {
    const n = node || nodeFor(flight.progress, flight.pos);
    dbg.events.push({ kind: soft ? 'lost' : 'respawn', clock, s: flight.progress.s, p: flight.pos.toArray() });
    flight.place(n.p, n.yaw, TUNE.cruise * 0.8);
    flight.invuln = 1.6;
    cam.snap = true;
    bumpTimes = [];
  }

  function bump(c) {
    flight.bump(c);
    bumps++;
    bumpTimes.push(clock);
    veilT = 0.3;
    sound.thud();
    cam.shake = 0.6;
    shakeCanopies(flight.pos.x, flight.pos.y, flight.pos.z);
    dbg.events.push({ kind: 'bump', clock, s: flight.progress.s, p: flight.pos.toArray() });
  }

  function recentBumps() {
    while (bumpTimes.length && clock - bumpTimes[0] > 6) bumpTimes.shift();
    return bumpTimes.length;
  }

  function finish() {
    mode = 'finished';
    finishT = 0;
    sound.finish();
    dbg.events.push({ kind: 'finish', clock, s: flight.progress.s, p: flight.pos.toArray() });
  }

  function updateGoal() {
    const el = $('goal');
    if (mode !== 'flying' || paused) {
      el.style.opacity = '0';
      return;
    }
    let tx = GATE.x, ty = GATE.y + GATE.r * 0.45, tz = GATE.z, label = '彩虹门';
    if (flight.progress.s < GATE.s - 140) {
      for (const n of NODES) {
        if (n.s > flight.progress.s + 35) {
          tx = n.p.x;
          ty = n.p.y;
          tz = n.p.z;
          label = '';
          break;
        }
      }
    }
    const dist = Math.hypot(tx - flight.pos.x, ty - flight.pos.y, tz - flight.pos.z);
    _gv.set(tx, ty, tz).applyMatrix4(camera.matrixWorldInverse);
    const behind = _gv.z > 0;
    _gv.applyMatrix4(camera.projectionMatrix);
    let nx = _gv.x, ny = _gv.y;
    if (behind) {
      nx = _gv.x < 0 ? 0.9 : -0.9;
      ny = -0.78;
    }
    const onScreen = !behind && Math.abs(nx) < 0.86 && Math.abs(ny) < 0.8;
    const k = Math.max(Math.abs(nx) / 0.86, Math.abs(ny) / 0.78);
    if (k > 1) {
      nx /= k;
      ny /= k;
    }
    const w = window.innerWidth, h = window.innerHeight;
    let mx = (nx * 0.5 + 0.5) * w;
    let my = (-ny * 0.5 + 0.5) * h;
    _gv.set(flight.pos.x, flight.pos.y + 0.3, flight.pos.z).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
    const sx = (_gv.x * 0.5 + 0.5) * w;
    const sy = (-_gv.y * 0.5 + 0.5) * h;
    if (Math.abs(mx - sx) < 130 && Math.abs(my - sy) < 90) my = sy - 90;
    mx = Math.min(w - 60, Math.max(60, mx));
    my = Math.min(h - 104, Math.max(70, my));
    el.style.opacity = '1';
    el.style.transform = `translate(${mx.toFixed(1)}px,${my.toFixed(1)}px)`;
    el.classList.toggle('edge', !onScreen);
    el.classList.toggle('on', onScreen);
    $('goalArrow').style.transform = `rotate(${(Math.atan2(-ny, nx) * 180 / Math.PI + 90).toFixed(1)}deg)`;
    $('goalTxt').textContent = `${label ? label + ' ' : ''}${Math.round(dist)} 米`;
  }

  window.addEventListener('keydown', (e) => {
    const k = KEYMAP[e.code];
    if (e.code === 'KeyP' || e.code === 'Escape') {
      e.preventDefault();
      setPaused(!paused);
      return;
    }
    if (k) {
      keys.add(k);
      e.preventDefault();
      if (mode === 'ready' && k !== 'slow') takeoff();
    } else if ((e.code === 'Enter' || e.code === 'Space') && mode === 'finished') {
      e.preventDefault();
      replay();
    }
  });
  window.addEventListener('keyup', (e) => {
    const k = KEYMAP[e.code];
    if (k) {
      keys.delete(k);
      e.preventDefault();
    }
  });
  window.addEventListener('blur', () => {
    keys.clear();
    if (dbg.autoPause) setPaused(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && dbg.autoPause) setPaused(true);
  });
  $('replay').addEventListener('click', replay);
  $('again').addEventListener('click', replay);
  $('go').addEventListener('click', () => { if (mode === 'ready') takeoff(); });
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'F2' && e.code !== 'Backquote') return;
    e.preventDefault();
    diagOn = !diagOn;
    $('diag').style.display = diagOn ? 'block' : 'none';
  });

  const canvas = $('view');
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    lostCount++;
    keys.clear();
    $('lost').classList.remove('hide');
    if (lostCount < 2) return;
    if (lite) {
      showFail('画面连续丢失。请关掉其他占用显存的程序或标签页，再点“重新加载”。');
      return;
    }
    try {
      sessionStorage.setItem(LITE_KEY, '1');
    } catch {
      /* file:// 下可能禁用存储，直接刷新 */
    }
    location.reload();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    try {
      rebuildEnv();
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
      composer.reset();
      renderer.setPixelRatio(pixelRatio);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(sizeW, sizeH);
      contextLost = false;
      last = -1;
      $('lost').classList.add('hide');
    } catch (err) {
      showFail('画面恢复失败：' + (err && err.message ? err.message : err));
    }
  });

  function sim(dt) {
    if (dbg.hook) dbg.hook(dt);
    time += dt;
    for (const u of timed) u.uTime.value = time;
    CLOUD_OFF.value.set(WIND.x * time * 7.5, WIND.y * time * 7.5);
    village.update(time);
    sound.tick();

    if (mode === 'ready') {
      flight.pos.copy(rest);
      flight.pos.y += Math.sin(time * 1.8) * 0.14;
      if (steerKey()) takeoff();
    } else if (mode === 'flying') {
      clock += dt;
      if (clock > 9) $('hint').classList.add('dim');
      _prev.copy(flight.pos);
      const turn = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
      const climb = (keys.has('up') ? 1 : 0) - (keys.has('down') ? 1 : 0);
      const boost = (keys.has('boost') ? 1 : 0) - (keys.has('slow') ? 1 : 0);
      flight.update(dt, turn, climb, false, boost);
      if (seeds.collect(flight.pos) >= 0) {
        setCount(true);
        sound.chime(seeds.collected);
      }
      const c = flight.invuln <= 0 && flight.grace <= 0 ? flight.contact() : null;
      if (c) bump(c);
      if (recentBumps() >= 3) respawn(true);
      else if (flight.progress.dist > 260) respawn(true);
      else if (gateCrossed(_prev, flight.pos)) finish();
      else if (flight.progress.s > GATE.s + 90) respawn(true, GATE_NODE);
    } else if (mode === 'finished') {
      finishT += dt;
      flight.update(dt, 0, 0.07, finishT > 1.2);
      if (finishT > 1.2 && finishT - dt <= 1.2) {
        const all = seeds.collected === seeds.total;
        showCard({
          kind: 'finish',
          title: '飞进彩虹门了',
          tag: all ? '颗粒归仓，一颗不落' : `还差 ${seeds.total - seeds.collected} 颗，再飞一次`,
          text: `日光麦种 ${seeds.collected} / ${seeds.total}`,
          sub: `用时 ${clock.toFixed(1)} 秒`,
          big: true,
          again: true,
        });
      }
    }

    seeds.update(dt, time, camera);
    updateWake(dt);
    leaves.update(time);
    life.update(time);

    glider.root.position.copy(flight.pos);
    glider.root.rotation.set(flight.pitch, -flight.yaw, -flight.roll, 'YXZ');
    glider.update(dt, { turn: flight.turn, climb: flight.climb, roll: flight.roll, speedN: flight.speed / TUNE.cruise });
    if (flight.stun > 0) {
      const k = flight.stun / TUNE.stun;
      glider.body.rotation.z = Math.sin(time * 34) * 0.3 * k;
      glider.body.rotation.x = Math.sin(time * 27) * 0.16 * k;
      glider.body.position.y = -0.25 * k;
    } else {
      glider.body.rotation.z = 0;
      glider.body.rotation.x = 0;
      glider.body.position.y = 0;
    }
    glider.root.visible = !(flight.invuln > 0 && mode === 'flying' && (Math.floor(time * 12) & 1) === 1);

    cam.update(dt, flight);
    sky.mesh.position.copy(camera.position);
    for (const m of meadow.wheatChunks) {
      const bs = m.boundingSphere;
      m.visible = bs.center.distanceTo(camera.position) - bs.radius < wheatFar;
    }
    for (const m of meadow.lavChunks) {
      const bs = m.boundingSphere;
      m.visible = bs.center.distanceTo(camera.position) - bs.radius < 420;
    }
    for (const m of meadow.grassChunks) {
      const bs = m.boundingSphere;
      m.visible = bs.center.distanceTo(camera.position) - bs.radius < grassFar;
    }
    for (const m of meadow.reedChunks) {
      const bs = m.boundingSphere;
      m.visible = bs.center.distanceTo(camera.position) - bs.radius < 170;
    }
    for (const list of [meadow.coverChunks, meadow.leafyChunks]) {
      for (const m of list) {
        const bs = m.boundingSphere;
        m.visible = bs.center.distanceTo(camera.position) - bs.radius < coverFar;
      }
    }
    updateGoal();

    if (veilT > 0) {
      veilT = Math.max(0, veilT - dt);
      $('veil').style.opacity = String(veilT * 1.1);
    }
    sound.wind(Math.min(1.4, flight.speed / TUNE.cruise) * (mode === 'flying' || mode === 'finished' ? 1 : 0.25));
  }

  const LADDER = [
    () => { if (dpr > 1) { dpr = 1; return true; } return false; },
    () => { if (wheatFar > 300) { wheatFar = 300; return true; } return false; },
    () => { if (coverFar > 56) { coverFar = 56; return true; } return false; },
    () => { if (dpr > 0.75) { dpr = 0.75; return true; } return false; },
    () => { if (grassFar > 140) { wheatFar = 180; grassFar = 140; return true; } return false; },
    () => { if (rtSamples > 0) { rtSamples = 0; setSamples(0); return true; } return false; },
    () => { if (dpr > 0.6) { dpr = 0.6; return true; } return false; },
    () => { if (coverFar > 40) { coverFar = 40; return true; } return false; },
  ];
  let ladderStep = 0;
  function degrade() {
    while (ladderStep < LADDER.length) {
      if (LADDER[ladderStep++]()) {
        resize();
        return;
      }
    }
  }

  const PROBE_POINTS = [[0.5, 0.5], [0.2, 0.3], [0.8, 0.7], [0.5, 0.9]];
  const _block = new Uint8Array(8 * 8 * 4);
  let probeOK = true;
  let probeFail = 0;
  let glErrors = 0;
  function probe() {
    const gl = renderer.getContext();
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    let min = 255;
    let max = 0;
    const centres = [];
    while (gl.getError() !== gl.NO_ERROR) glErrors++;
    for (const [x, y] of PROBE_POINTS) {
      const bx = Math.max(0, Math.min(w - 8, Math.floor(w * x) - 4));
      const by = Math.max(0, Math.min(h - 8, Math.floor(h * y) - 4));
      gl.readPixels(bx, by, 8, 8, gl.RGBA, gl.UNSIGNED_BYTE, _block);
      for (let i = 0; i < _block.length; i += 4) {
        for (let k = 0; k < 3; k++) {
          const v = _block[i + k];
          if (v < min) min = v;
          if (v > max) max = v;
        }
      }
      const c = (4 * 8 + 4) * 4;
      centres.push([_block[c], _block[c + 1], _block[c + 2]]);
    }
    if (gl.getError() !== gl.NO_ERROR) {
      glErrors++;
      if (++probeFail >= 3) probeOK = false;
      return { min: 0, max: 255, centres: [] };
    }
    probeFail = 0;
    return { min, max, centres };
  }

  function diagText() {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const p = probe();
    const hex = p.centres.map((c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('')).join(' ');
    const c = camera.position;
    const r = canvas.getBoundingClientRect();
    return [
      `窗口 ${sizeW}x${sizeH} · 缓冲 ${gl.drawingBufferWidth}x${gl.drawingBufferHeight} · 元素 ${Math.round(r.width)}x${Math.round(r.height)} · 像素比 ${pixelRatio.toFixed(2)}`,
      `抗锯齿 ${rtSamples} · 后期 ${postOK ? '开' : '关'} · 上下文丢失 ${lostCount} 次 · GL 错误 ${glErrors}`,
      `探测色 ${hex} · 色差 ${p.max - p.min}`,
      `相机 (${c.x.toFixed(1)}, ${c.y.toFixed(1)}, ${c.z.toFixed(1)}) · 宽高比 ${camera.aspect.toFixed(2)} · 状态 ${mode}`,
      `三角 ${renderer.info.render.triangles} · 绘制 ${renderer.info.render.calls}`,
      `显卡 ${gpu}`,
    ].join('\n');
  }

  let frameCount = 0;
  let win = 0;
  let n45 = 0;
  let n70 = 0;
  let probeN = 0;
  let blankRuns = 0;
  function draw() {
    renderer.info.reset();
    updateHaze();
    renderNow();
    probeN++;
    if (!probeOK || probeN < (frameCount < 150 ? 20 : 90)) return true;
    probeN = 0;
    const p = probe();
    if (p.max - p.min >= 8) {
      blankRuns = 0;
      return true;
    }
    blankRuns++;
    if (blankRuns >= 2 && postOK) {
      postOK = false;
      blankRuns = 0;
      return true;
    }
    if (blankRuns < 3) return true;
    showFail('画面一直是空的。\n' + diagText() + '\n请点“重新加载”；如果反复出现，在地址后面加 ?raw 或 ?lite 再打开。');
    return false;
  }

  function frame(now) {
    try {
      if (contextLost) {
        last = -1;
        requestAnimationFrame(frame);
        return;
      }
      if (window.innerWidth !== sizeW || window.innerHeight !== sizeH) resize();
      if (last < 0) last = now;
      const raw = Math.max(0, (now - last) / 1000);
      const dt = Math.min(0.05, raw);
      last = now;
      if (raw > 0) fps += (1 / raw - fps) * 0.1;
      if (paused) {
        if (draw()) requestAnimationFrame(frame);
        return;
      }
      if (dbg.freeze) sim(0);
      else if (dbg.speed > 0) for (let i = 0; i < dbg.speed && !dbg.freeze; i++) sim(1 / 60);
      else sim(dt);
      if (dbg.lite !== liteApplied) {
        liteApplied = dbg.lite;
        for (const o of liteParts) o.visible = !dbg.lite;
      }
      if (dbg.speed === 0 && !dbg.freeze && ++frameCount > 60) {
        if (raw > 0.045) n45++;
        if (raw > 0.07) n70++;
        if (++win >= 45) {
          const r45 = n45 / win;
          const r70 = n70 / win;
          win = 0;
          n45 = 0;
          n70 = 0;
          if (r45 > 0.7 || r70 > 0.7) degrade();
        }
      }
      if (!draw()) return;
      if (diagOn && now - diagT > 500) {
        diagT = now;
        $('diag').textContent = `fps ${fps.toFixed(0)}  麦田 ${wheatFar}  草 ${grassFar}  地被 ${coverFar}\n` + diagText();
      }
      requestAnimationFrame(frame);
    } catch (err) {
      showFail('渲染出错：' + (err && err.message ? err.message : err));
    }
  }

  $('total').textContent = String(seeds.total);
  setCount(false);
  flight.place(rest, START.yaw, 0);
  sim(0);
  renderer.compile(scene, camera);
  updateHaze();
  renderNow();
  sim(0);
  ready = true;
  $('loading').classList.add('hide');
  requestAnimationFrame(frame);

  window.__vg = {
    dbg,
    tune: TUNE,
    gate: GATE,
    flight,
    glider,
    cam,
    camera,
    renderer,
    setPaused,
    loseContext: () => renderer.forceContextLoss(),
    restoreContext: () => renderer.forceContextRestore(),
    probe: () => {
      renderNow();
      return probe();
    },
    diag: () => diagText(),
    nodes: NODES.map((n) => ({ p: n.p.toArray(), yaw: n.yaw, s: n.s })),
    route: ROUTE.samples.map((sm) => ({ p: sm.p.toArray(), yaw: sm.yaw, s: sm.s })),
    seeds: () => seeds.items.map((it) => ({ p: it.p.toArray(), s: it.s, taken: it.taken })),
    info: () => ({
      tris: renderer.info.render.triangles, calls: renderer.info.render.calls, pixelRatio,
      wheatFar, grassFar, coverFar, samples: rtSamples, lost: lostCount, w: sizeW, h: sizeH, fps, post: postOK,
    }),
    state: () => ({
      mode, paused, clock, bumps, count: seeds.collected, total: seeds.total,
      pos: flight.pos.toArray(), yaw: flight.yaw, pitch: flight.pitch, roll: flight.roll,
      speed: flight.speed, s: flight.progress.s, dist: flight.progress.dist, invuln: flight.invuln,
      meadow: meadow.counts,
    }),
  };
}

setTimeout(() => {
  try {
    boot();
  } catch (err) {
    showFail('启动失败：' + (err && err.message ? err.message : err));
  }
}, 40);
