
// The TS Labs sound (tslabs/src/audio.ts), resting on the chord of the QuestMart gate.
import { clamp } from './plan.mjs';

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
/** D major pentatonic, so any two notes that meet will agree. */
const SCALE = [62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86];
/** The chord the lab plays at the QuestMart gate, and the one it goes home to. */
const CHORD = [52, 59, 64, 71];
const LAB = [50, 57, 64, 66];

/** The lab's sound, made on the spot from oscillators and noise. Nothing to download. */
export class Sound {
  ctx = null;
  master;
  wet;
  filter;
  voices = [];
  noise;
  on;
  last = 0;

  constructor(on) {
    this.on = on;
  }

  get enabled() {
    return this.on;
  }

  /** Must be called from a click or key press, or the browser keeps it silent. */
  start() {
    if (!this.on) return;
    if (this.ctx) {
      void this.ctx.resume();
      this.fadeTo(1, 1.2);
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const ctx = (this.ctx = new AudioContext());
    this.master = new GainNode(ctx, { gain: 0 });
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 6 });
    this.master.connect(limiter).connect(ctx.destination);

    const seconds = 3.6;
    const length = Math.floor(ctx.sampleRate * seconds);
    const hall = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = hall.getChannelData(c);
      for (let i = 0; i < length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3.2;
    }
    this.wet = new GainNode(ctx, { gain: 0.5 });
    this.wet.connect(new ConvolverNode(ctx, { buffer: hall })).connect(this.master);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const n = this.noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;

    this.filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 420, Q: 0.6 });
    const bed = new GainNode(ctx, { gain: 0.055 });
    this.filter.connect(bed);
    bed.connect(this.master);
    bed.connect(this.wet);
    this.voices = CHORD.map((midi, i) => {
      const a = new OscillatorNode(ctx, { type: 'sawtooth', frequency: hz(midi), detune: -5 });
      const b = new OscillatorNode(ctx, { type: 'triangle', frequency: hz(midi), detune: 6 });
      const level = new GainNode(ctx, { gain: i === 0 ? 0.9 : 0.55 });
      const drift = new OscillatorNode(ctx, { frequency: 0.05 + i * 0.023 });
      const depth = new GainNode(ctx, { gain: 0.3 });
      drift.connect(depth).connect(level.gain);
      a.connect(level);
      b.connect(level);
      level.connect(this.filter);
      a.start();
      b.start();
      drift.start();
      return { a, b };
    });

    const wind = new AudioBufferSourceNode(ctx, { buffer: this.noise, loop: true });
    const band = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 340, Q: 0.7 });
    const gust = new OscillatorNode(ctx, { frequency: 0.07 });
    const gustDepth = new GainNode(ctx, { gain: 170 });
    gust.connect(gustDepth).connect(band.frequency);
    wind.connect(band).connect(new GainNode(ctx, { gain: 0.028 })).connect(this.master);
    wind.start();
    gust.start();
    this.fadeTo(1, 3);
  }

  toggle(on) {
    this.on = on;
    if (on) this.start();
    else this.fadeTo(0, 0.4);
  }

  /** Quiet while the page is hidden or the visitor has left. */
  rest() {
    if (this.ctx?.state === 'running') void this.ctx.suspend();
  }

  wake() {
    if (this.on && this.ctx?.state === 'suspended') void this.ctx.resume();
  }

  fadeTo(v, seconds) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(v, now + seconds);
  }

  get live() {
    return this.on && this.ctx?.state === 'running' ? this.ctx : null;
  }

  /** Called every frame: the drone opens up as the visitor floats, or while the wall is spinning. */
  drift(height, spinning) {
    const ctx = this.live;
    if (ctx) this.filter.frequency.setTargetAtTime(480 + height * 55 + spinning * 900, ctx.currentTime, 0.3);
  }

  pluck(midi, gain, length, type = 'sine', delay = 0) {
    const ctx = this.live;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = new OscillatorNode(ctx, { type, frequency: hz(midi) });
    const over = new OscillatorNode(ctx, { type: 'sine', frequency: hz(midi) * 2.756 });
    const env = new GainNode(ctx, { gain: 0 });
    const top = new GainNode(ctx, { gain: 0.16 });
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(gain, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(env);
    over.connect(top).connect(env);
    env.connect(this.master);
    env.connect(this.wet);
    osc.start(t);
    over.start(t);
    osc.stop(t + length);
    over.stop(t + length);
  }

  rush(from, to, seconds, gain) {
    const ctx = this.live;
    if (!ctx) return;
    const t = ctx.currentTime;
    const source = new AudioBufferSourceNode(ctx, { buffer: this.noise, loop: true });
    const band = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: from, Q: 0.8 });
    const env = new GainNode(ctx, { gain: 0.0001 });
    band.frequency.setValueAtTime(from, t);
    band.frequency.exponentialRampToValueAtTime(to, t + seconds);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain, t + seconds * 0.7);
    env.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    source.connect(band).connect(env);
    env.connect(this.master);
    env.connect(this.wet);
    source.start(t);
    source.stop(t + seconds);
  }

  thump(gain) {
    const ctx = this.live;
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = new OscillatorNode(ctx, { frequency: 105 });
    const env = new GainNode(ctx, { gain });
    osc.frequency.setValueAtTime(105, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.35);
    env.gain.setValueAtTime(gain, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    osc.connect(env).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.9);
  }

  step(speed) {
    // Wander up and down the scale instead of jumping about.
    this.last = clamp(this.last + Math.floor(Math.random() * 5) - 2, 0, SCALE.length - 1);
    this.pluck(SCALE[this.last], 0.035 + speed * 0.03, 1.5);
  }

  land(force) {
    this.thump(clamp(force / 9) * 0.5);
    [0, 2, 4].forEach((k, i) => this.pluck(SCALE[k + 2], 0.05, 2.4, 'sine', i * 0.05));
  }

  pulse() {
    this.thump(0.42);
    [2, 4, 5, 7, 9].forEach((k, i) => this.pluck(SCALE[k], 0.045, 2.8, 'triangle', 0.04 + i * 0.055));
  }

  coin(i) {
    this.pluck(83 + (i % 4), 0.05, 0.12, 'square');
    this.pluck(88 + (i % 4), 0.05, 0.5, 'square', 0.06);
  }

  /** One column of the wall going by. */
  tick(i) {
    this.pluck(SCALE[(((i * 2) % 7) + 7) % 7] + 12, 0.014, 0.16, 'triangle');
  }

  /** A game coming off the wall, or going back. */
  lift(up) {
    const notes = up ? [64, 71, 76] : [71, 64];
    notes.forEach((m, i) => this.pluck(m + 12, 0.05, 1.1, 'triangle', i * 0.055));
  }

  leave(toLab) {
    this.rush(180, 5200, 1.3, 0.35);
    (toLab ? LAB : CHORD).forEach((m, i) => this.pluck(m + 12, 0.09, 2.4, 'triangle', i * 0.07));
  }

  dispose() {
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }
}
