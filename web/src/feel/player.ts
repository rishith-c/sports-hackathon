import { type Hit, HITS, NUMBERS, WORDS } from './clips';
import hitsUrl from './hits.webm?url';
import numbersUrl from './numbers.webm?url';
import wordsUrl from './words.webm?url';

/** Later than this and a sound no longer belongs to the picture, so it is left out. */
const TOO_LATE = 0.25;
/** How far a hit steps back while the coach is speaking. */
const UNDER_VOICE = 0.3;
/** Small sounds that may lie under another one. Any other hit fades out when the next one starts. */
const SMALL = new Set<Hit>(['tap', 'xp']);

interface Playing {
  source: AudioBufferSourceNode;
  gain: GainNode;
  from: number;
  to: number;
}

/** Plays the recordings with Web Audio. Every start is planned on the audio clock, so a slow frame cannot move it. */
export class Player {
  private ctx: AudioContext | null = null;
  private hitsOut!: GainNode;
  private voiceOut!: GainNode;
  private files: { hits?: AudioBuffer; words?: AudioBuffer; numbers?: AudioBuffer } = {};
  private hits: Playing[] = [];
  private voice: Playing | null = null;

  /** Fetches and decodes. Works before the first click. */
  async load() {
    const get = async (name: keyof Player['files'], url: string) => {
      const file = await fetch(url);
      if (!file.ok) throw new Error(`${name}: ${file.status}`);
      this.files[name] = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await file.arrayBuffer());
    };
    await Promise.all([get('hits', hitsUrl), get('words', wordsUrl)]);
    await get('numbers', numbersUrl);
  }

  /** Browsers allow sound only after a click or a key, so call this inside one. */
  open() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.hitsOut = new GainNode(this.ctx, { gain: 1 });
      this.voiceOut = new GainNode(this.ctx, { gain: 0.8 });
      this.hitsOut.connect(this.ctx.destination);
      this.voiceOut.connect(this.ctx.destination);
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
    return { source, gain, from: at, to: at + ms / 1000 };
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
    const [file, place] = clip in WORDS ? [this.files.words, WORDS[clip]] as const : [this.files.numbers, NUMBERS[clip]] as const;
    if (!this.ready || !file || !place) return;
    const at = this.ctx!.currentTime;
    this.voice = this.start(file, place, at, this.voiceOut);
    const level = this.hitsOut.gain;
    level.cancelScheduledValues(at);
    level.setTargetAtTime(UNDER_VOICE, at, 0.01);
    level.setTargetAtTime(1, this.voice.to, 0.05);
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
