import { BEAT } from './routine';

/** Our own music, made by the page itself from a few tones and noise. Nothing is recorded or borrowed. */

const ROOTS = [45, 41, 48, 43]; // A, F, C, G: one bar each.
const CHORD = [[0, 3, 7], [0, 4, 7], [0, 4, 7], [0, 4, 7]];
const RIFF = [0, 7, 12, 7, 10, 7, 12, 15];
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

export class Music {
  private ctx = new AudioContext({ latencyHint: 'interactive' });
  private out: GainNode;
  private hiss: AudioBuffer;
  private next = 0;
  private start = 0;
  private timer = 0;

  constructor(private beats: number, private finale: number) {
    const { ctx } = this, press = ctx.createDynamicsCompressor();
    this.out = ctx.createGain(); this.out.gain.value = 0.5;
    this.out.connect(press).connect(ctx.destination);
    this.hiss = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const d = this.hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  /** Starts, and returns the moment of beat 0 on the page clock in milliseconds. */
  begin(): number {
    void this.ctx.resume();
    this.start = this.ctx.currentTime + 0.25; this.next = 0;
    const heard = performance.now() + (this.start - this.ctx.currentTime + (this.ctx.outputLatency || this.ctx.baseLatency || 0)) * 1000;
    this.timer = window.setInterval(() => this.fill(), 60);
    this.fill();
    return heard;
  }

  stop() {
    clearInterval(this.timer);
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
    setTimeout(() => void this.ctx.close(), 900);
  }

  /** A short tone when a move was judged. Better moves sound higher. */
  tell(points: number) {
    if (points < 35) return;
    const t = this.ctx.currentTime, up = points >= 80 ? [76, 81, 88] : points >= 60 ? [76, 81] : [69];
    up.forEach((n, i) => this.tone(t + i * 0.07, hz(n), 0.22, 0.11, 'triangle'));
  }

  /** Writes the next quarter second of notes. */
  private fill() {
    while (this.next < this.beats * 4 && this.start + (this.next * BEAT) / 4 < this.ctx.currentTime + 0.25) {
      this.note(this.next, this.start + (this.next * BEAT) / 4);
      this.next++;
    }
  }

  private note(q: number, t: number) {
    const beat = q / 4, bar = Math.floor(beat / 4), part = q % 4, whole = part === 0, b = Math.floor(beat) % 4;
    const lead = beat < 8, last = beat >= this.finale - 4 && beat < this.finale, jump = beat >= this.finale;
    if (lead && whole) { this.kick(t, 0.5); if (beat >= 4) this.tone(t, hz(beat === 7 ? 81 : 69), 0.1, 0.2, 'square'); return; }
    if (jump) { if (beat === this.finale + 2) { this.kick(t, 1); this.noise(t, 1.2, 900, 0.35); for (const n of [45, 57, 64, 69]) this.tone(t, hz(n), 1.4, 0.16, 'sawtooth', 1600); } else if (whole && beat < this.finale + 2) this.kick(t, 0.9); return; }
    // Before the last jump the drums close up.
    if (last) { this.noise(t, 0.06, 2200, 0.08 + 0.05 * (beat - this.finale + 4)); if (whole) this.kick(t, 0.8); return; }
    if (whole) this.kick(t, 0.95);
    if (whole && b % 2 === 1) { this.noise(t, 0.16, 1500, 0.34); this.noise(t + 0.012, 0.1, 2600, 0.2); }
    if (part === 2) this.noise(t, 0.09, 8200, 0.15); else this.noise(t, 0.03, 9500, 0.06);
    const root = ROOTS[bar % 4], chord = CHORD[bar % 4];
    if (part !== 0) this.tone(t, hz(root + (part === 3 && b === 3 ? 12 : 0) - 12), BEAT / 4.6, 0.34, 'sawtooth', 420);
    if (q % 8 === 3 || q % 8 === 6) for (const n of chord) this.tone(t, hz(root + 24 + n), 0.13, 0.07, 'sawtooth', 2600);
    if (bar % 8 >= 4 && q % 2 === 0) this.tone(t, hz(root + 24 + RIFF[(q / 2) % 8]), 0.16, 0.075, 'square', 3000);
  }

  private env(t: number, long: number, loud: number) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(loud, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + long);
    g.connect(this.out);
    return g;
  }
  private tone(t: number, f: number, long: number, loud: number, type: OscillatorType, dark?: number) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f;
    let to: AudioNode = this.env(t, long, loud);
    if (dark) { const low = this.ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.setValueAtTime(dark * 1.8, t); low.frequency.exponentialRampToValueAtTime(dark * 0.5, t + long); low.Q.value = 4; low.connect(to); to = low; }
    o.connect(to); o.start(t); o.stop(t + long + 0.02);
  }
  private kick(t: number, loud: number) {
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.11);
    o.connect(this.env(t, 0.26, loud)); o.start(t); o.stop(t + 0.3);
  }
  private noise(t: number, long: number, from: number, loud: number) {
    const s = this.ctx.createBufferSource(), high = this.ctx.createBiquadFilter();
    s.buffer = this.hiss; high.type = 'highpass'; high.frequency.value = from;
    s.connect(high).connect(this.env(t, long, loud)); s.start(t, Math.random() * 0.2, long + 0.02);
  }
}
