import { type Hit, HITS } from './clips';
import hitsUrl from './hits.webm?url';
import numbersUrl from './numbers.webm?url';
import { askStudio, voice } from './studio';
import studioUrl from './studio.webm?url';
import wordsUrl from './words.webm?url';

/** Later than this and a sound no longer belongs to the picture, so it is left out. */
const TOO_LATE = 0.25;
/** How far a hit steps back while the coach is speaking. */
const UNDER_VOICE = 0.3;
/** Small sounds that may lie under another one. Any other hit fades out when the next one starts. */
const SMALL = new Set<Hit>(['tap', 'xp']);

/** A piece of speech on its way out, on the performance.now() clock. */
export interface Uttered {
  from: number;
  to: number;
  stop(): void;
  /** Ends in the next quiet place between two words. Gives back when that is. */
  finish(): number;
}

interface Playing {
  source: AudioBufferSourceNode;
  gain: GainNode;
  from: number;
  to: number;
  buffer: AudioBuffer;
  offset: number;
}

/** Plays the recordings with Web Audio. Every start is planned on the audio clock, so a slow frame cannot move it. */
export class Player {
  private ctx: AudioContext | null = null;
  private hitsOut!: GainNode;
  private voiceOut!: GainNode;
  private meter!: AnalyserNode;
  private wave = new Float32Array(1024);
  private files: { hits?: AudioBuffer; words?: AudioBuffer; numbers?: AudioBuffer } = {};
  private hits: Playing[] = [];
  private voice: Playing | null = null;

  /** Fetches and decodes. Works before the first click. `ask`: is our own voice server there? */
  async load(ask = true) {
    const get = async (name: keyof Player['files'], url: string) => {
      const file = await fetch(url);
      if (!file.ok) throw new Error(`${name}: ${file.status}`);
      // The voice was made at 24 kHz. Keeping it so takes half the memory: 85 MB.
      this.files[name] = await new OfflineAudioContext(1, 1, name === 'hits' ? 48000 : 24000).decodeAudioData(await file.arrayBuffer());
    };
    await Promise.all([get('hits', hitsUrl), (ask ? askStudio() : Promise.resolve(false)).then((studio) => get('words', studio ? studioUrl : wordsUrl))]);
    if (!voice.studio) await get('numbers', numbersUrl);
  }

  /** Browsers allow sound only after a click or a key, so call this inside one. */
  open() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.hitsOut = new GainNode(this.ctx, { gain: 1 });
      this.voiceOut = new GainNode(this.ctx, { gain: 0.8 });
      this.hitsOut.connect(this.ctx.destination);
      this.voiceOut.connect(this.ctx.destination);
      this.meter = new AnalyserNode(this.ctx, { fftSize: 1024 });
      this.voiceOut.connect(this.meter);
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
  }

  get ready() {
    return this.ctx?.state === 'running';
  }

  /** When a sound has to start, on the audio clock, to be heard at `when` on the performance.now() clock. */
  private at(when?: number): number | null {
    const ctx = this.ctx!;
    if (when === undefined) return ctx.currentTime;
    const heard = ctx.getOutputTimestamp?.();
    const start = heard?.performanceTime
      ? heard.contextTime! + (when - heard.performanceTime) / 1000
      : ctx.currentTime + (when - performance.now()) / 1000 - (ctx.outputLatency || 0);
    if (start < ctx.currentTime - TOO_LATE) return null;
    return Math.max(start, ctx.currentTime);
  }

  private start(buffer: AudioBuffer, [offset, ms]: readonly [number, number], at: number, out: AudioNode): Playing {
    const source = new AudioBufferSourceNode(this.ctx!, { buffer });
    const gain = new GainNode(this.ctx!);
    source.connect(gain).connect(out);
    source.start(at, offset / 1000, ms / 1000);
    return { source, gain, from: at, to: at + ms / 1000, buffer, offset: offset / 1000 };
  }

  private fade(p: Playing, at: number) {
    p.gain.gain.setTargetAtTime(0, at, 0.012);
    p.source.stop(at + 0.08);
    p.to = Math.min(p.to, at);
  }

  hit(name: Hit, when?: number) {
    if (!this.ready || !this.files.hits) return;
    const at = this.at(when);
    if (at === null) return;
    const now = this.ctx!.currentTime;
    this.hits = this.hits.filter((p) => p.to > now);
    const p = this.start(this.files.hits, HITS[name], at, this.hitsOut);
    if (SMALL.has(name)) return;
    for (const other of this.hits) {
      if (other.from <= at && other.to > at) this.fade(other, at);
      else if (other.from > at && other.from < p.to) this.fade(p, other.from);
    }
    this.hits.push(p);
  }

  say(clip: string) {
    const [file, place] = clip in voice.words ? [this.files.words, voice.words[clip]] as const : [this.files.numbers, voice.numbers[clip]] as const;
    if (!this.ready || !file || !place) return;
    const at = this.ctx!.currentTime;
    this.voice = this.start(file, place, at, this.voiceOut);
    this.duck(at, this.voice.to);
  }

  /** The hits step back while someone speaks. */
  private duck(from: number, to: number) {
    const level = this.hitsOut.gain;
    level.cancelScheduledValues(from);
    level.setTargetAtTime(UNDER_VOICE, from, 0.01);
    level.setTargetAtTime(1, to, 0.05);
  }

  /** One of the recordings, for speak(). */
  recording(clip: string): AudioBuffer | undefined {
    return clip in voice.words ? this.files.words : this.files.numbers;
  }

  /** Plays a piece of speech, at `when` or now. Gives null while the browser has not allowed sound yet. */
  utter(buffer: AudioBuffer, place: readonly [number, number], when?: number): Uttered | null {
    if (!this.ready) return null;
    const ctx = this.ctx!, at = Math.max(this.at(when) ?? 0, ctx.currentTime), p = this.start(buffer, place, at, this.voiceOut);
    this.duck(at, p.to);
    const from = performance.now() + (at - ctx.currentTime) * 1000;
    return { from, to: from + place[1], stop: () => { const now = ctx.currentTime; if (p.to > now) this.fade(p, now); this.duck(now, now); }, finish: () => performance.now() + (this.finish(p) - ctx.currentTime) * 1000 };
  }

  /** How loud the voice is right now, 0 to 1. */
  level(): number {
    if (!this.ready) return 0;
    this.meter.getFloatTimeDomainData(this.wave);
    let sum = 0;
    for (const v of this.wave) sum += v * v;
    return Math.min(1, Math.sqrt(sum / this.wave.length) * 5);
  }

  /** Fades out in the quietest place of the next 0.4 seconds, which is between two words. Gives back when, on the audio clock. */
  private finish(p: Playing): number {
    const now = this.ctx!.currentTime, rate = p.buffer.sampleRate, all = p.buffer.getChannelData(0), step = Math.round(rate * 0.015), first = Math.round((p.offset + now - p.from) * rate);
    if (p.from > now) { this.fade(p, now); return now; }
    let best = Infinity, at = p.to;
    for (let i = first + step, end = Math.min(first + rate * 0.4, (p.offset + p.to - p.from) * rate); i < end; i += step) {
      let sum = 0;
      for (let k = i; k < i + step; k++) sum += Math.abs(all[k] ?? 0);
      if (sum < best) { best = sum; at = now + (i - first) / rate; }
    }
    if (at < p.to) this.fade(p, at);
    return p.to;
  }

  /** Ends the recorded line at the next word. */
  letFinish(): number {
    return this.voice && this.voice.to > this.ctx!.currentTime ? (this.finish(this.voice) - this.ctx!.currentTime) * 1000 : 0;
  }

  hush() {
    if (!this.ctx || !this.voice) return;
    const now = this.ctx.currentTime;
    if (this.voice.to > now) this.fade(this.voice, now);
    this.voice = null;
    this.hitsOut.gain.cancelScheduledValues(now);
    this.hitsOut.gain.setTargetAtTime(1, now, 0.05);
  }

  /** Ends the hits that are sounding and those planned for later. */
  clear() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const p of this.hits) {
      if (p.from > now) p.source.stop();
      else if (p.to > now) this.fade(p, now);
    }
    this.hits = [];
  }
}
