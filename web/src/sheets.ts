import type { Box, Cut, FromSheets, Named, ToSheets } from './sheets-worker';
import { closer, type Shot } from './shots';
import { J, type PoseFrame } from './types';

/** The pictures of one try as Astra gets them: up to three sheets, four pictures across and three down. */
export interface CutSheets {
  /** On the page clock. Every `t` below counts from here. */
  start: number;
  sheets: { /** Base64. */ jpeg: string; pictures: { t: number }[] }[];
  /** Only for a set: the repetitions on the sheets, two pictures each. */
  reps?: number[];
}

const KEEP_MS = 7000;
const BODY = Object.values(J);
/** Room around the body, in picture heights: hands move faster than the tracker follows them. */
const ROOM = 0.1;
/** The camera never waits: a picture that comes while two are being worked on is left out. */
const BUSY = 2;

/** Bytes to text for JSON, in pieces, because one call takes only so many arguments. */
function base64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Keeps the last seven seconds of the camera and cuts sheets out of them, in every browser: no MediaRecorder and no ffmpeg.
 * All the work is done in a thread of its own. Every time is on the clock of the tracked frames. Nothing here throws.
 */
export class SheetKeeper {
  /** What it is doing, for a check: pictures kept, bytes held, and ms for the last picture in its own thread. */
  readonly doing = { kept: 0, left: 0, bytes: 0, ms: 0 };
  /** How much moved in each picture of the last seconds, as a share of the picture. */
  readonly moved: { t: number; v: number }[] = [];
  private worker: Worker | null = null;
  private dead = false;
  private busy = 0;
  private last = -Infinity;
  private n = 0;
  private readonly asks = new Map<number, (sheets: Cut[] | null) => void>();
  private holding: Promise<unknown> = Promise.resolve();
  private clearing = false;
  private stream = 0;
  private bodies: { t: number; x0: number; y0: number; x1: number; y1: number }[] = [];
  private aspect = 16 / 9;

  /** Every camera picture. Takes well under a millisecond, because the picture itself is not touched here. */
  saw(video: HTMLVideoElement, t: number) {
    if (this.dead || this.clearing || t <= this.last || !video.videoWidth) return;
    if (this.busy >= BUSY) { this.doing.left++; return; }
    this.last = t;
    this.aspect = video.videoWidth / video.videoHeight;
    let to: Worker;
    try { to = this.open(); } catch (e) { return this.off(e); }
    this.busy++;
    const stream = this.stream;
    const give = (picture: VideoFrame | ImageBitmap) => {
      if (stream !== this.stream) { picture.close(); return none(); }
      to.postMessage({ k: 'picture', picture, t } satisfies ToSheets, [picture]);
    };
    // A camera that has just changed has no picture for a moment. The next one will do.
    const none = () => { this.busy--; this.doing.left++; };
    try { if (typeof VideoFrame === 'undefined') void createImageBitmap(video).then(give).catch(none); else give(new VideoFrame(video, { timestamp: Math.round(t * 1000) })); } catch { none(); }
  }

  /** Every tracked body, so that the sheets show the player and not the room. */
  body(f: PoseFrame) {
    const p = f.picture;
    if (!p) return;
    const on = BODY.filter((i) => p[i * 3 + 2] >= 0.3), xs = on.map((i) => p[i * 3]), ys = on.map((i) => p[i * 3 + 1]);
    if (on.length < 6) return;
    this.bodies.push({ t: f.t, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
    while (this.bodies[0]?.t < f.t - KEEP_MS) this.bodies.shift();
  }

  /** Up to 36 pictures from `from` to `to`: the ones closest to `shots`, or else spread evenly. Null when there is nothing to show. */
  async cut(from: number, to: number, shots?: Shot[]): Promise<CutSheets | null> {
    if (!this.worker || this.dead) return null;
    const named = shots ?? closer({ measured: false, shots: Array.from({ length: 14 }, (_, i) => ({ t: from + (i + 0.5) * (to - from) / 14, what: '' })) }).shots;
    const at = named.map((s) => s.t), end = Math.max(...at);
    await this.filmed(end);
    // Without `shots` nothing was measured, so the tracked body may be wrong too: then the part where something moves is shown.
    return this.sheets((id) => ({ k: 'cut', id, at, box: shots ? this.box(Math.min(...at), end) : null }));
  }

  /** A repetition has counted. Two pictures of it stay until cutSet, each with its name on it: a set takes longer than seven seconds. */
  hold(n: number, first: Named, second: Named) {
    this.holding = this.holding.then(() => this.filmed(second.t)).then(() => this.worker?.postMessage({ k: 'hold', n, first, second } satisfies ToSheets));
  }
  /** A new set begins, and nobody asked about the last one. */
  forget() { this.holding = this.holding.then(() => this.worker?.postMessage({ k: 'forget' } satisfies ToSheets)); }
  /** The set is over: all that hold() kept, on up to two sheets. Null when there is none. */
  async cutSet(): Promise<CutSheets | null> {
    await this.holding;
    return this.sheets((id) => ({ k: 'set', id }));
  }

  /** The last moments may not have been filmed yet. */
  private async filmed(t: number) {
    const until = performance.now() + 2000;
    while (!this.clearing && this.last < t && performance.now() < until) await new Promise((r) => setTimeout(r, 30));
  }

  private async sheets(ask: (id: number) => ToSheets): Promise<CutSheets | null> {
    if (!this.worker) return null;
    const id = ++this.n, cut = await new Promise<Cut[] | null>((done) => {
      const late = setTimeout(() => { this.asks.delete(id); done(null); }, 5000);
      this.asks.set(id, (s) => { clearTimeout(late); done(s); });
      this.worker!.postMessage(ask(id));
    });
    const start = cut?.[0]?.pictures[0].t;
    if (!cut || start === undefined) return null;
    const pictures = cut.flatMap((s) => s.pictures), reps: number[] = [];
    // A missing pair may leave a gap in the numbers. Never shift a verdict
    // onto another rep by deduplicating an incomplete or mixed pair.
    if (pictures.some((p) => p.n !== undefined)) {
      for (let i = 0; i < pictures.length; i += 2) {
        const a = pictures[i], b = pictures[i + 1];
        if (!b || a.n === undefined || !Number.isInteger(a.n) || a.n <= (reps.at(-1) ?? 0) || b.n !== a.n || b.t <= a.t) return null;
        reps.push(a.n);
      }
    }
    return { start, sheets: cut.map((s) => ({ jpeg: base64(s.jpeg), pictures: s.pictures.map((p) => ({ t: Math.round(p.t - start) })) })), ...(reps.length && { reps }) };
  }

  /** When the camera goes away. The pictures are gone too. */
  stop() {
    // A result can be emitted on the very last picture. Let the already
    // requested hold and set messages reach the worker before clearing it.
    this.stream++;
    if (this.worker && !this.clearing) {
      this.clearing = true;
      this.holding = this.holding.then(() => {
        this.worker?.postMessage({ k: 'clear' } satisfies ToSheets);
        this.clearing = false;
      });
    }
    this.bodies = [];
    this.moved.length = 0;
    this.last = -Infinity;
  }

  /** One part of the picture for all of them, so that they show how far the body went. Null when it was not tracked all the way. */
  private box(from: number, to: number): Box | null {
    const mine = this.bodies.filter((b) => b.t >= from - 50 && b.t <= to + 50);
    // A tracker that lost him for a while does not know where he was then.
    const gaps = [from, ...mine.map((b) => b.t), to].some((t, i, all) => i > 0 && t - all[i - 1] > 400);
    if (gaps || mine.length < 5) return null;
    const x0 = Math.max(0, Math.min(...mine.map((b) => b.x0)) - ROOM) / this.aspect, x1 = Math.min(this.aspect, Math.max(...mine.map((b) => b.x1)) + ROOM) / this.aspect;
    const y0 = Math.max(0, Math.min(...mine.map((b) => b.y0)) - ROOM), y1 = Math.min(1, Math.max(...mine.map((b) => b.y1)) + ROOM);
    return x1 - x0 > 0.02 && y1 - y0 > 0.02 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }

  private open(): Worker {
    if (this.worker) return this.worker;
    const w = this.worker = new Worker(new URL('./sheets-worker.ts', import.meta.url), { type: 'module' });
    w.onerror = (e) => this.off(e.message || 'The worker did not load.');
    w.onmessage = ({ data }: MessageEvent<FromSheets>) => {
      if (data.k === 'cut') { this.asks.get(data.id)?.(data.sheets); this.asks.delete(data.id); return; }
      this.busy = Math.max(0, this.busy - 1);
      this.doing.bytes = data.bytes;
      this.doing.ms = data.ms;
      if (data.ms < 0) { this.doing.left++; return; }
      this.doing.kept++;
      this.moved.push({ t: data.t, v: data.moved });
      while (this.moved[0]?.t < data.t - KEEP_MS) this.moved.shift();
    };
    return w;
  }

  private off(why: unknown) {
    if (!this.dead) console.warn('sheets: this browser cannot keep pictures for Astra.', why);
    this.dead = true;
    this.worker?.terminate();
    this.worker = null;
    for (const done of this.asks.values()) done(null);
    this.asks.clear();
  }
}
