const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);

// D major, laid back: Dadd9 - Gadd9 - Bm7 - Asus4, one bar each.
const CHORDS = [
  { bass: 38, notes: [57, 62, 64, 66] },
  { bass: 43, notes: [55, 59, 62, 69] },
  { bass: 47, notes: [54, 57, 62, 66] },
  { bass: 45, notes: [57, 62, 64, 69] },
];
const PENTA = [62, 64, 66, 69, 71, 74, 76, 78, 81];
// A written tune rather than a random walk: [step within the bar, midi note, length in steps].
const TUNE = [
  [[0, 78, 4], [4, 76, 2], [6, 74, 2]],
  [[0, 71, 4], [4, 74, 4]],
  [[0, 78, 3], [3, 81, 3], [6, 78, 2]],
  [[0, 76, 6]],
  [[0, 81, 4], [4, 78, 2], [6, 76, 2]],
  [[0, 74, 4], [4, 71, 2], [6, 74, 2]],
  [[0, 76, 4], [4, 74, 4]],
  [[0, 76, 2], [2, 74, 2], [4, 69, 4]],
];
const BPM = 70;
const STEP = 60 / BPM / 2;
const SWING = 0.16;

export class Sound {
  constructor() {
    this.ctx = null;
    this.beat = 0;
    this.nextBeat = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch (e) {
      return;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(ctx.destination);

    this.music = ctx.createGain();
    this.music.gain.value = 0.75;
    this.music.connect(this.master);

    const len = Math.floor(ctx.sampleRate * 2.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.8);
    }
    this.verb = ctx.createConvolver();
    this.verb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.42;
    this.music.connect(this.verb);
    this.verb.connect(wet).connect(this.master);

    const nlen = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, nlen, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < nlen; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 320;
    this.windFilter.Q.value = 0.45;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    src.connect(this.windFilter).connect(this.windGain).connect(this.master);
    src.start();

    this.nextBeat = ctx.currentTime + 0.25;
  }

  tick() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (this.nextBeat < ctx.currentTime - 0.5) this.nextBeat = ctx.currentTime + 0.1;
    while (this.nextBeat < ctx.currentTime + 0.4) {
      const i = this.beat++;
      this.schedule(i, this.nextBeat + (i % 2 ? STEP * SWING : 0));
      this.nextBeat += STEP;
    }
  }

  schedule(i, at) {
    const step = i % 8;
    const bar = Math.floor(i / 8) % 8;
    const chord = CHORDS[bar % 4];
    const sparse = Math.floor(i / 64) % 2 === 1;
    if (step === 0) {
      for (const m of chord.notes) this.pad(midi(m), at, STEP * 8 * 1.1);
      this.bass(midi(chord.bass), at, STEP * 6);
    }
    if (step === 2 || step === 6) this.pluck(midi(chord.notes[step === 2 ? 1 : 3]), at, 0.045, 1.4);
    for (const [s, m, len] of TUNE[bar]) {
      if (s !== step || (sparse && len < 4)) continue;
      this.flute(midi(m), at, STEP * len * 0.96);
    }
  }

  pad(freq, at, dur) {
    const ctx = this.ctx;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1100;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(0.04, at + Math.min(1.1, dur * 0.35));
    g.gain.setValueAtTime(0.04, at + dur - 0.8);
    g.gain.linearRampToValueAtTime(0.0001, at + dur);
    for (const [type, det, oct] of [['triangle', -6, 1], ['triangle', 6, 1], ['sine', 0, 2]]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq * oct;
      o.detune.value = det;
      o.connect(lp);
      o.start(at);
      o.stop(at + dur + 0.1);
    }
    lp.connect(g).connect(this.music);
  }

  bass(freq, at, dur) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(0.1, at + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    o.connect(g).connect(this.music);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  /** Soft whistle-like lead with a little vibrato: the voice that carries the tune. */
  flute(freq, at, dur) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const a = 0.07;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(0.085, at + a);
    g.gain.setValueAtTime(0.085, at + Math.max(a, dur - 0.12));
    g.gain.linearRampToValueAtTime(0.0001, at + dur + 0.22);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.1;
    const depth = ctx.createGain();
    depth.gain.value = freq * 0.004;
    lfo.connect(depth);
    for (const [type, mul, amp] of [['sine', 1, 1], ['triangle', 2, 0.16]]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq * mul;
      depth.connect(o.frequency);
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og).connect(g);
      o.start(at);
      o.stop(at + dur + 0.3);
    }
    lfo.start(at);
    lfo.stop(at + dur + 0.3);
    g.connect(this.music);
  }

  pluck(freq, at, vol, dur) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    const parts = [[1, 1], [2, 0.32], [3, 0.12]];
    for (const [mul, amp] of parts) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * mul;
      const pg = ctx.createGain();
      pg.gain.value = amp;
      o.connect(pg).connect(g);
      o.start(at);
      o.stop(at + dur + 0.05);
    }
    g.connect(this.music);
  }

  wind(level) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(0.03 + level * 0.13, t, 0.3);
    this.windFilter.frequency.setTargetAtTime(280 + level * 300, t, 0.3);
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend();
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  chime(n) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const m = PENTA[n % PENTA.length] + 12 * Math.floor((n % 12) / PENTA.length);
    this.pluck(midi(m), t, 0.16, 0.9);
    this.pluck(midi(m + 7), t + 0.06, 0.1, 1.0);
  }

  thud() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.3);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.34, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.42);
  }

  finish() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [62, 66, 69, 74, 78, 81].forEach((m, i) => this.pluck(midi(m), t + i * 0.11, 0.13, 1.8));
  }
}
