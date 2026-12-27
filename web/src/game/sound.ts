/** Every sound is made here from noise and simple tones, so there are no recordings to credit. */

export type Hit = 'catch' | 'step' | 'squeak' | 'swish' | 'bounce';

export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private crowd!: GainNode;
  private noise!: AudioBuffer;
  on = false;

  /** Browsers only allow sound after a click, so this runs from the sound button. */
  toggle() {
    this.on = !this.on;
    if (!this.ctx) this.start();
    this.still(this.quiet);
    this.out.gain.setTargetAtTime(this.on ? 0.9 : 0, this.ctx!.currentTime, 0.08);
  }

  private start() {
    const c = this.ctx = new AudioContext(), n = c.sampleRate * 4;
    this.out = c.createGain(); this.out.gain.value = 0;
    const press = c.createDynamicsCompressor(); this.out.connect(press).connect(c.destination);
    this.noise = c.createBuffer(1, n, c.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    // Thousands of voices: three bands of noise that drift slowly and never line up.
    this.crowd = c.createGain(); this.crowd.gain.value = 0.05; this.crowd.connect(this.out);
    for (const [f, q, g, drift] of [[330, 0.7, 1, 0.11], [760, 0.9, 0.7, 0.17], [1500, 1.1, 0.28, 0.23]]) {
      const s = c.createBufferSource(), b = c.createBiquadFilter(), a = c.createGain(), lfo = c.createOscillator(), depth = c.createGain();
      s.buffer = this.noise; s.loop = true; s.playbackRate.value = 0.8 + drift; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; a.gain.value = g;
      lfo.frequency.value = drift; depth.gain.value = g * 0.35; lfo.connect(depth).connect(a.gain); lfo.start();
      s.connect(b).connect(a).connect(this.crowd); s.start(0, drift * 9);
    }
  }

  /** Silent while the picture stands still or the tab is hidden. */
  still(on: boolean) { this.quiet = on; if (this.ctx) void (on ? this.ctx.suspend() : this.ctx.resume()); }
  private quiet = false;

  /** The crowd holds its breath as the ball leaves, then roars. */
  mood(level: number, seconds: number) { if (this.ctx) this.crowd.gain.setTargetAtTime(level, this.ctx.currentTime, seconds); }

  private burst(type: BiquadFilterType, from: number, to: number, q: number, gain: number, attack: number, decay: number, wait = 0) {
    const c = this.ctx!, t = c.currentTime + wait, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(from, t); b.frequency.exponentialRampToValueAtTime(to, t + attack + decay);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    s.connect(b).connect(g).connect(this.out); s.start(t, Math.random() * 3); s.stop(t + attack + decay + 0.05);
  }

  private tone(from: number, to: number, gain: number, decay: number, wait = 0, type: OscillatorType = 'sine') {
    const c = this.ctx!, t = c.currentTime + wait, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + decay);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g).connect(this.out); o.start(t); o.stop(t + decay + 0.05);
  }

  /** `slow` is above 1 in slow motion: sounds get lower and longer, as they do in a replay. */
  hit(kind: Hit, strength = 1, slow = 1) {
    if (!this.on || !this.ctx) return;
    const k = Math.sqrt(slow), p = 1 / Math.sqrt(k);
    if (kind === 'catch') { this.burst('lowpass', 1500 * p, 260 * p, 0.7, 0.5 * strength, 0.002, 0.07 * k); this.tone(190 * p, 90 * p, 0.35 * strength, 0.08 * k); }
    if (kind === 'step') { this.burst('lowpass', 520 * p, 120 * p, 0.6, 0.35 * strength, 0.003, 0.09 * k); this.tone(95 * p, 52 * p, 0.4 * strength, 0.1 * k); }
    if (kind === 'squeak') { this.tone(2300 * p, 2900 * p, 0.05 * strength, 0.07 * k, 0, 'triangle'); this.tone(3100 * p, 2500 * p, 0.03 * strength, 0.06 * k, 0.03 * k, 'sawtooth'); this.burst('bandpass', 2600 * p, 3300 * p, 9, 0.12 * strength, 0.008, 0.07 * k); }
    if (kind === 'swish') { this.burst('bandpass', 2600 * p, 6200 * p, 0.8, 0.55 * strength, 0.02 * k, 0.17 * k); this.burst('highpass', 3800 * p, 7000 * p, 0.6, 0.3 * strength, 0.03 * k, 0.24 * k, 0.09 * k); this.burst('lowpass', 420 * p, 160 * p, 0.7, 0.25 * strength, 0.01, 0.14 * k, 0.05 * k); }
    if (kind === 'bounce') { this.tone(150 * p, 62 * p, 0.8 * strength, 0.15 * k); this.tone(930 * p, 880 * p, 0.05 * strength, 0.2 * k); this.burst('lowpass', 1900 * p, 200 * p, 0.7, 0.4 * strength, 0.001, 0.05 * k); }
  }
}
