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
const BEFORE_MS = 340;
/** This much quiet ends a short thing, which may be a command. The gap inside "stop" or "next" is about 100 ms. */
const SHORT_QUIET_MS = 260;
/** People stop to think in the middle of a longer sentence. */
const LONG_QUIET_MS = 600;
const SHORT_MS = 1300;
/** Nobody asks a coach something for longer than this. It is the television or the crowd. */
const LONGEST_MS = 10_000;

/** In decibels. A voice stands this far above the quiet moments of the room, and this far above its loud ones: other people talking. */
const ABOVE_QUIET = 9, ABOVE_LOUD = 4;
/** They still talk while it is this far above the quiet moments, and no further than this below their own loudest moment. */
const STAY = 6, DROP = 13;
/** Never lower than this: a very quiet room would make every breath count. */
const LEAST = -62;
/** The last word of our own voice is still in the room, and in the run-up of what comes next. */
const ECHO_MS = 400;
/** How far back the room is remembered. */
const ROOM_MS = 6000;

const blocks = (ms: number) => Math.round(ms / 20);
/** Loudness of a block. Counts the change from sample to sample, because the rumble of a floor or of air conditioning is louder than a far voice. */
const power = (block: Float32Array) => {
  let sum = 0;
  for (let i = 1; i < block.length; i++) { const d = block[i] - 0.9 * block[i - 1]; sum += d * d; }
  return sum / block.length + 1e-10;
};

/** Lets only speech through. Works on blocks of sound and not on the clock, so a busy page changes nothing. */
export class Gate {
  /** Loudness now, in decibels, evened out over 100 ms. */
  now = -100;
  open = false;
  private last: number[] = [];
  private room: number[] = [];
  private quietRoom = -50;
  private loudRoom = -50;
  private count = 0;
  private before: Float32Array[] = [];
  private loud = 0;
  private quiet = 0;
  private said: number[] = [];
  private top = -100;

  /** `send` gets the sound of what is said, and one END after each thing. */
  constructor(private send: (sound: Int16Array<ArrayBuffer>) => void) {}

  push(block: Float32Array): void {
    this.last.push(power(block));
    if (this.last.length > 5) this.last.shift();
    this.now = 10 * Math.log10(this.last.reduce((a, b) => a + b, 0) / this.last.length);

    if (!this.open) {
      this.learn([this.now]);
      this.before.push(block);
      if (this.before.length > blocks(BEFORE_MS)) this.before.shift();
      this.loud = this.now > Math.max(this.quietRoom + ABOVE_QUIET, this.loudRoom + ABOVE_LOUD, LEAST) ? this.loud + 1 : 0;
      if (this.loud < 3) return;
      this.open = true;
      this.quiet = 0;
      this.said = [];
      this.top = this.now;
      for (const b of this.before) this.send(toPcm(b));
      this.before = [];
      return;
    }
    this.send(toPcm(block));
    this.said.push(this.now);
    this.top = Math.max(this.top, this.now);
    this.quiet = this.now > Math.max(this.quietRoom + STAY, this.top - DROP) ? 0 : this.quiet + 1;
    const short = this.said.length - this.quiet < blocks(SHORT_MS);
    if (this.quiet >= blocks(short ? SHORT_QUIET_MS : LONG_QUIET_MS)) this.end();
    else if (this.said.length > blocks(LONGEST_MS)) { this.end(); this.learn(this.said); }
  }

  /** Ends what is being said now, if anything is. */
  end(): void {
    if (this.open) this.send(Int16Array.of(END));
    this.open = false;
    this.loud = 0;
    this.before = [];
  }

  /** What somebody says is not the room, unless it never ends. */
  private learn(levels: number[]) {
    this.room.push(...levels);
    this.room.splice(0, this.room.length - blocks(ROOM_MS));
    if (levels.length === 1 && this.count++ % 5) return;
    const sorted = [...this.room].sort((a, b) => a - b);
    this.quietRoom = sorted[Math.floor(sorted.length * 0.1)];
    this.loudRoom = sorted[Math.floor(sorted.length * 0.9)];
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

/** off, or waiting for the server and the microphone, or hearing, or in the middle of a sentence, or our own voice speaks, or it dropped out and tries again. */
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
  /** Our own voice spoke during what is being said now. */
  private over = false;
  /** The same, for each thing that was sent and has no answer yet. */
  private owed: boolean[] = [];
  private listeners: ((text: string, final: boolean, over: boolean) => void)[] = [];

  /** True when our server is behind this page. Without it, as on the public site, there is nothing to hear with: do not show the button. */
  static async possible(): Promise<boolean> {
    try { return typeof (await (await fetch('/api/health')).json()).ready === 'boolean'; } catch { return false; }
  }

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

  /**
   * The words so far (`final` false, always all of them), then once what was said (`final` true). Can be empty: a noise.
   * `over` is true when our own voice was speaking too, so the words may be ours.
   */
  onText(cb: (text: string, final: boolean, over: boolean) => void): void { this.listeners.push(cb); }

  /** How loud it is now, 0 to 1, for a meter. */
  level(): number { return this.gate && this.hearing() && !this.muted() ? Math.max(0, Math.min(1, (this.gate.now + 65) / 45)) : 0; }

  /** Our own voice speaks for this long. What is heard until then is marked as `over`. 0 ends it, and the room still echoes a little. */
  mute(ms: number): void {
    const until = performance.now() + ms + ECHO_MS;
    this.quietUntil = ms > 0 ? Math.max(this.quietUntil, until) : Math.min(this.quietUntil, until);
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
        if (pcm[0] === END) this.owed.push(this.over);
        if (line.readyState === WebSocket.OPEN) line.send(pcm);
      });
      const blocks = new AudioWorkletNode(sound, 'ears', { numberOfOutputs: 0 });
      const first = new Promise<void>((heard) => {
        blocks.port.onmessage = (m: MessageEvent<Float32Array>) => {
          heard();
          this.lastSound = performance.now();
          if (over) return;
          if (this.muted()) this.over = true; else if (!gate.open) this.over = false;
          gate.push(m.data);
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
    const over = this.owed[0] ?? this.over;
    if (final) this.owed.shift();
    for (const cb of this.listeners) cb(text, !!final, over);
  }
}
