import { BodyVisibility, tooClose } from './app/track';
import type { Framing } from './app/sensors';
import { createReader, FloorTracker, type Reader, type ReaderSetup } from './pose';
import type { PoseFrame } from './types';

/** What one picture shows. No frame: nobody was found in it. */
export interface Look { frame: PoseFrame | null; framing: Framing }

type Way = { model: 'full' | 'lite'; delegate: 'GPU' | 'CPU' };
/** While the page is still loading everything is slow, so the first seconds say nothing. After a change it is ready sooner. */
const LOADING_MS = 4000, READY_MS = 1000;
/** Judged once a second, by the middle of at least this many pictures. Two slow seconds in a row are no hitch any more. */
const TIMED = 5, SECOND = 1000;
/** A picture has to be read before the next one comes, 33 ms later, with a little to spare. */
const FAST_MS = 26;

/**
 * Times the reading and picks the fastest way for this computer. A strong graphics chip reads a picture in 5 to 17 ms. A weak one, which
 * also has to draw the gym, was seen to need 60 ms and more, where the processor needs 27. The sharp model stays as long as it is fast enough.
 */
export class Chooser {
  private times: number[] = [];
  private from: number | null = null;
  private slow = 0;
  private readonly tried: { way: Way; ms: number }[] = [];
  private done = false;
  constructor(private way: Way) {}

  /** After every picture, with how long it took. Gives the next way to try or to stay with, or null to go on as now. */
  timed(ms: number, now: number): Way | null {
    if (this.done) return null;
    this.from ??= now + (this.tried.length ? READY_MS : LOADING_MS);
    if (now < this.from) return null;
    this.times.push(ms);
    if (this.times.length < TIMED || now - this.from < SECOND) return null;
    const middle = this.times.sort((a, b) => a - b)[this.times.length >> 1];
    this.times = []; this.from = now;
    // A graphics chip can get busy later, when the game starts. So a fast one is timed again and again.
    this.slow = middle <= FAST_MS ? 0 : this.slow + 1;
    if (this.slow < 2) return null;
    this.slow = 0;
    this.tried.push({ way: this.way, ms: middle });
    const next = ([{ model: this.way.model, delegate: 'CPU' }, { model: 'lite', delegate: 'CPU' }] as Way[]).find((w) => !this.tried.some((x) => x.way.model === w.model && x.way.delegate === w.delegate));
    if (!next) this.done = true;
    return this.go(next ?? this.tried.reduce((a, b) => (b.ms < a.ms ? b : a)).way);
  }

  private go(way: Way): Way | null {
    const same = way.model === this.way.model && way.delegate === this.way.delegate;
    this.way = way; this.from = null;
    return same ? null : way;
  }
}

/** Reads the body in one picture, and how well it can be seen. The same in the page and in the tracker's own thread. */
export class Looker {
  private readonly visible = new BodyVisibility();
  private readonly chooser: Chooser;
  private changing = false;
  private constructor(private reader: Reader, private readonly setup: ReaderSetup, model: Way['model']) { this.chooser = new Chooser({ model, delegate: 'GPU' }); }

  static async open(model: Way['model'], setup: ReaderSetup = {}) {
    const all = { ...setup, floor: setup.floor ?? new FloorTracker() };
    return new Looker(await createReader(model, all), all, model);
  }

  look(picture: HTMLVideoElement | ImageBitmap, t: number): Look {
    const from = performance.now(), r = this.reader.read(picture, t), now = performance.now(), way = this.changing ? null : this.chooser.timed(now - from, now);
    if (way) void this.change(way);
    if (!r) { this.visible.reset(); return { frame: null, framing: { confidence: 0 } }; }
    return { frame: r.frame, framing: { confidence: this.visible.read(t, r.world).confidence, tooClose: tooClose(r.image) } };
  }

  /** The old reader goes on until the new one is ready. */
  private async change(way: Way) {
    this.changing = true;
    try {
      const next = await createReader(way.model, { ...this.setup, delegate: way.delegate });
      this.reader.close();
      this.reader = next;
      console.info(`Body tracking: ${way.model} model on the ${way.delegate === 'CPU' ? 'processor' : 'graphics chip'}`);
    } catch (e) { console.warn('The body tracker stays as it is:', e); }
    this.changing = false;
  }
}
