/**
 * Hears the player from across the room. The microphone goes to our own server on this Mac, only while somebody speaks, and
 * comes back as text from Apple's on-device model. Nothing is recorded and nothing leaves the Mac.
 */

export const RATE = 16_000;
/** 20 ms, the smallest piece the gate looks at. */
export const BLOCK = 320;
/** One sample of this value tells the Mac program that they stopped talking. Sound itself never gets this low. */
export const END = -32768;

/** Kept from before the first loud moment, so the "s" of "stop" is not cut off. */
const BEFORE_MS = 300;
/** This much quiet ends a short thing, which may be a command. The gap inside "stop" or "next" is about 100 ms. */
const SHORT_QUIET_MS = 260;
/** People stop to think in the middle of a longer sentence. */
const LONG_QUIET_MS = 600;
const SHORT_MS = 1300;
/** Nobody asks a coach something for longer than this. It is the television or the crowd. */
const LONGEST_MS = 12_000;
/** Loud means this far above the room, in decibels. */
const OPEN_DB = 9, STAY_DB = 6;
/** Never lower than this: a very quiet room would make every breath count. */
const LEAST_DB = -62;

const blocks = (ms: number) => Math.round(ms / 20);
const db = (block: Float32Array) => {
  // The rumble of a floor and of air conditioning is louder than a far voice, but it changes slowly from sample to sample.
  let sum = 0;
  for (let i = 1; i < block.length; i++) { const d = block[i] - 0.9 * block[i - 1]; sum += d * d; }
  return 10 * Math.log10(sum / block.length + 1e-10);
};

/** Lets only speech through. Works on blocks of sound and not on the clock, so a busy page changes nothing. */
export class Gate {
  /** Loudness of the last block and of the room, in decibels. */
  now = -100;
  room = -50;
  open = false;
  private before: Float32Array[] = [];
  private loud = 0;
  private quiet = 0;
  private long = 0;
  private lows: number[] = [];

  /** `send` gets the sound of what is said, and one END after each thing. */
  constructor(private send: (sound: Int16Array<ArrayBuffer>) => void) {}

  push(block: Float32Array): void {
    this.now = db(block);
    // The room is the quietest tenth of the last 3 seconds. Speech has gaps in it, a fan has none.
    this.lows.push(this.now);
    if (this.lows.length > blocks(3000)) this.lows.shift();
    if (this.lows.length % 5 === 0 || this.lows.length === blocks(3000)) this.room = [...this.lows].sort((a, b) => a - b)[Math.floor(this.lows.length / 10)];
    const above = this.now - Math.max(this.room, LEAST_DB - OPEN_DB);

    if (!this.open) {
      this.before.push(block);
      if (this.before.length > blocks(BEFORE_MS)) this.before.shift();
      // One loud block is a click or a clap. Three in a row can be a word.
      this.loud = above > OPEN_DB ? this.loud + 1 : 0;
      if (this.loud < 3) return;
      this.open = true;
      this.quiet = 0;
      this.long = this.loud;
      for (const b of this.before) this.send(toPcm(b));
      this.before = [];
      return;
    }
    this.send(toPcm(block));
    this.long++;
    this.quiet = above > STAY_DB ? 0 : this.quiet + 1;
    const said = this.long - this.quiet;
    if (this.quiet >= blocks(said < blocks(SHORT_MS) ? SHORT_QUIET_MS : LONG_QUIET_MS) || this.long > blocks(LONGEST_MS)) this.end();
  }

  /** Ends what is being said now, if anything is. */
  end(): void {
    if (this.open) this.send(Int16Array.of(END));
    this.open = false;
    this.loud = 0;
    this.before = [];
  }
}

function toPcm(block: Float32Array): Int16Array<ArrayBuffer> {
  const out = new Int16Array(block.length);
  for (let i = 0; i < block.length; i++) out[i] = Math.max(-32767, Math.min(32767, Math.round(block[i] * 32767)));
  return out;
}

/** Runs beside the page, on the sound thread, and only puts the samples together in blocks. */
const WORKLET = `registerProcessor('ears', class extends AudioWorkletProcessor {
  block = new Float32Array(${BLOCK}); at = 0;
  process([[sound]]) {
    if (sound) for (const s of sound) { this.block[this.at++] = s; if (this.at === ${BLOCK}) { this.port.postMessage(this.block); this.at = 0; } }
    return true;
  }
});`;

/** off, or waiting for the server and the microphone, or hearing, or in the middle of a sentence, or kept quiet, or it dropped out and tries again. */
export type EarsState = 'off' | 'starting' | 'on' | 'talking' | 'muted' | 'refused' | 'missing' | 'lost';

export class Ears {
  private wanted = false;
  private starts = 0;
  private result: 'starting' | 'on' | 'refused' | 'missing' | 'lost' = 'starting';
  private close: (() => void) | null = null;
  private again: ReturnType<typeof setTimeout> | undefined;
  private gate: Gate | null = null;
  private lastSound = -Infinity;
  private quietUntil = -Infinity;
  /** For each thing that was sent and has no answer yet: does the player's page want to know it? */
  private owed: boolean[] = [];
  private listeners: ((text: string, final: boolean) => void)[] = [];

  /** Asks for the microphone. 'missing' is no microphone, no server, or no English speech model on this Mac. Never rejects. */
  async start(): Promise<'on' | 'refused' | 'missing'> {
    if (this.wanted) this.stop();
    this.wanted = true;
    this.result = 'starting';
    const mine = ++this.starts, got = await this.open();
    if (got !== 'on' && mine === this.starts) this.stop(got);
    return got;
  }

  /** Lets go of the microphone. */
  stop(why: 'starting' | 'refused' | 'missing' = 'starting'): void {
    this.wanted = false;
    this.result = why;
    clearTimeout(this.again);
    this.close?.();
  }

  /** The words so far (`final` false, always all of them), then once what was said (`final` true). Can be empty: a noise. */
  onText(cb: (text: string, final: boolean) => void): void { this.listeners.push(cb); }

  /** How loud it is now, 0 to 1, for a meter. */
  level(): number { return this.gate && this.hearing() && !this.muted() ? Math.max(0, Math.min(1, (this.gate.now + 65) / 45)) : 0; }

  /** Hears nothing for this long. Call it whenever our own voice speaks, with its length. 0 ends it. */
  mute(ms: number): void {
    this.quietUntil = ms > 0 ? Math.max(this.quietUntil, performance.now() + ms) : -Infinity;
    // Half a sentence and the coach's own words are no use to anyone. What was finished before still counts.
    if (ms > 0 && this.gate?.open) { this.gate.end(); this.owed[this.owed.length - 1] = false; }
  }

  /** What is really going on: 'on' only while sound arrives from the microphone. */
  get state(): EarsState {
    if (!this.wanted) return this.result === 'refused' || this.result === 'missing' ? this.result : 'off';
    if (this.result !== 'on') return this.result;
    if (!this.hearing()) return 'lost';
    return this.muted() ? 'muted' : this.gate!.open ? 'talking' : 'on';
  }

  private muted() { return performance.now() < this.quietUntil; }
  private hearing() { return performance.now() - this.lastSound < 1000; }

  private async open(): Promise<'on' | 'refused' | 'missing'> {
    let ws: WebSocket | undefined, mic: MediaStream | undefined, sound: AudioContext | undefined, over = false;
    let closed = () => {};
    const closing = new Promise<void>((r) => { closed = r; });
    const close = () => {
      if (over) return;
      over = true;
      closed();
      this.close = null;
      this.gate = null;
      this.owed = [];
      ws?.close();
      mic?.getTracks().forEach((t) => t.stop());
      void sound?.close().catch(() => {});
    };
    /** The server restarted, or the microphone was unplugged. */
    const lost = () => {
      if (over) return;
      close();
      if (!this.wanted) return;
      this.result = 'lost';
      this.retry();
    };
    this.close = close;
    try {
      // The server first: without it the microphone would be on for nothing. The first time ever it compiles, about 5 seconds.
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ears`);
      const line = ws;
      await new Promise<void>((ready, no) => {
        const late = setTimeout(() => no(new Error('late')), 30_000);
        line.onmessage = (m) => { clearTimeout(late); const said = JSON.parse(m.data) as { ready?: true }; if (said.ready) ready(); else no(new Error('missing')); };
        line.onclose = () => { clearTimeout(late); no(new Error('closed')); };
      });
      line.onclose = lost;
      line.onmessage = (m) => this.answer(JSON.parse(m.data));
      if (over) return 'missing';

      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      if (over) { mic.getTracks().forEach((t) => t.stop()); return 'missing'; }
      mic.getAudioTracks()[0].onended = lost;
      sound = new AudioContext({ sampleRate: RATE });
      const code = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      await sound.audioWorklet.addModule(code).finally(() => URL.revokeObjectURL(code));
      if (over) return 'missing';
      const gate = this.gate = new Gate((pcm) => {
        if (pcm[0] === END) this.owed.push(true);
        if (line.readyState === WebSocket.OPEN) line.send(pcm);
      });
      const blocks = new AudioWorkletNode(sound, 'ears', { numberOfOutputs: 0 });
      const first = new Promise<void>((heard) => {
        blocks.port.onmessage = (m: MessageEvent<Float32Array>) => {
          heard();
          this.lastSound = performance.now();
          if (!over && !this.muted()) gate.push(m.data);
        };
      });
      sound.createMediaStreamSource(mic).connect(blocks);
      // A page that was never clicked may keep its sound asleep. Then it says so: 'starting' until the first sound comes in.
      void sound.resume().catch(() => {});
      await Promise.race([first, closing]);
      if (over) return 'missing';
      this.result = 'on';
      return 'on';
    } catch (e) {
      close();
      return (e as DOMException).name === 'NotAllowedError' ? 'refused' : 'missing';
    }
  }

  private retry() {
    clearTimeout(this.again);
    this.again = setTimeout(async () => {
      if (this.wanted && await this.open() !== 'on' && this.wanted) this.retry();
    }, 1000);
  }

  private answer({ text, final }: { text?: string; final?: boolean }) {
    if (typeof text !== 'string') return;
    // An answer belongs to the oldest thing that has none yet, or else to what is being said right now.
    const wanted = this.owed.length ? this.owed[0] : !!this.gate?.open && !this.muted();
    if (final) this.owed.shift();
    if (wanted && (text || final)) for (const cb of this.listeners) cb(text, !!final);
  }
}
