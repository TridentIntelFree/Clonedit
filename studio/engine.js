// Audio for the studio: sample loading, a look-ahead step scheduler, and an
// offline render to WAV that plays the same events through the same graph.
import { SAMPLE_BASE } from './sounds.js';

const LOOKAHEAD = 0.12;   // seconds of audio scheduled ahead of the clock
const TICK_MS = 25;       // how often the scheduler wakes

export const STEPS = 16;
const VELOCITY = [0, 0.62, 1];   // rest, normal, accent

// Decoding uses its own offline context so sounds can load before the user
// has touched anything (a live AudioContext may not start until then).
const decoder = new OfflineAudioContext(2, 1, 44100);
const buffers = new Map();

export function loadSound(id) {
  if (!buffers.has(id)) {
    buffers.set(id, fetch(SAMPLE_BASE + id + '.wav')
      .then(r => { if (!r.ok) throw new Error('Could not load ' + id); return r.arrayBuffer(); })
      .then(b => decoder.decodeAudioData(b)));
  }
  return buffers.get(id);
}

// Offset of a step from the start of the bar, swing applied to off-beat 16ths.
function stepOffset(i, stepDur, swing) {
  return i * stepDur + (i % 2 ? stepDur * (swing / 100) * 0.5 : 0);
}

function audible(song) {
  const solo = song.tracks.some(t => t.solo);
  return t => !t.mute && (!solo || t.solo);
}

// Builds the mix graph on any context: one gain per track into a master
// bus with a gentle limiter so a busy pattern does not clip the output.
function buildGraph(ctx, song) {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6; limiter.knee.value = 6;
  limiter.ratio.value = 8; limiter.attack.value = 0.003; limiter.release.value = 0.15;
  const master = ctx.createGain();
  master.gain.value = song.master ?? 0.9;
  master.connect(limiter).connect(ctx.destination);
  return { master, trackGains: new Map() };
}

function trackGain(ctx, graph, track, on) {
  let g = graph.trackGains.get(track.id);
  if (!g) { g = ctx.createGain(); g.connect(graph.master); graph.trackGains.set(track.id, g); }
  g.gain.value = on ? track.vol : 0;
  return g;
}

async function playHit(ctx, dest, soundId, vel, when) {
  const buf = await loadSound(soundId);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = vel;
  src.connect(g).connect(dest);
  src.start(Math.max(when, ctx.currentTime));
}

export class Engine {
  constructor() {
    this.ctx = null;
    this.graph = null;
    this.timer = null;
    this.playing = false;
    this.song = null;
    this.queue = [];        // [{ step, time }] for the playhead
  }

  async ensure() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.graph = buildGraph(this.ctx, { master: 0.9 });
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  setSong(song) {
    this.song = song;
    if (!this.graph) return;
    const on = audible(song);
    for (const t of song.tracks) trackGain(this.ctx, this.graph, t, on(t));
  }

  async preview(soundId, vel = 1) {
    await this.ensure();
    const g = this.ctx.createGain();
    g.gain.value = 0.9;
    g.connect(this.graph.master);
    await playHit(this.ctx, g, soundId, vel, this.ctx.currentTime);
  }

  async start() {
    await this.ensure();
    this.setSong(this.song);
    this.step = 0;
    this.barStart = this.ctx.currentTime + 0.06;
    this.queue = [];
    this.playing = true;
    this.tick();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop() {
    this.playing = false;
    clearInterval(this.timer);
    this.timer = null;
    this.queue = [];
  }

  tick() {
    const { ctx, song } = this;
    const stepDur = 60 / song.bpm / 4;
    for (;;) {
      const when = this.barStart + stepOffset(this.step, stepDur, song.swing);
      if (when > ctx.currentTime + LOOKAHEAD) break;
      const on = audible(song);
      for (const t of song.tracks) {
        const v = t.steps[this.step];
        if (v && on(t)) playHit(ctx, trackGain(ctx, this.graph, t, true), t.sound, VELOCITY[v], when);
      }
      this.queue.push({ step: this.step, time: when });
      this.step++;
      if (this.step >= STEPS) { this.step = 0; this.barStart += STEPS * stepDur; }
    }
  }

  // The step the listener is hearing now, or -1.
  currentStep() {
    if (!this.playing) return -1;
    const now = this.ctx.currentTime;
    while (this.queue.length > 1 && this.queue[1].time <= now) this.queue.shift();
    return this.queue.length && this.queue[0].time <= now ? this.queue[0].step : -1;
  }
}

// Renders `bars` bars of the pattern, plus a tail for the last hits to ring.
export async function renderWav(song, bars = 4) {
  const rate = 44100;
  const stepDur = 60 / song.bpm / 4;
  const length = bars * STEPS * stepDur + 2;
  const ctx = new OfflineAudioContext(2, Math.ceil(length * rate), rate);
  const graph = buildGraph(ctx, song);
  const on = audible(song);
  await Promise.all(song.tracks.map(t => loadSound(t.sound)));
  const jobs = [];
  for (let bar = 0; bar < bars; bar++) {
    for (let i = 0; i < STEPS; i++) {
      const when = bar * STEPS * stepDur + stepOffset(i, stepDur, song.swing);
      for (const t of song.tracks) {
        const v = t.steps[i];
        if (v && on(t)) jobs.push(playHit(ctx, trackGain(ctx, graph, t, true), t.sound, VELOCITY[v], when));
      }
    }
  }
  await Promise.all(jobs);
  return encodeWav(await ctx.startRendering());
}

function encodeWav(buf) {
  const ch = buf.numberOfChannels, n = buf.length, rate = buf.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true);
  out.setUint16(22, ch, true); out.setUint32(24, rate, true);
  out.setUint32(28, rate * ch * 2, true); out.setUint16(32, ch * 2, true);
  out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = [...Array(ch)].map((_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, data[c][i]));
      out.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([out], { type: 'audio/wav' });
}
