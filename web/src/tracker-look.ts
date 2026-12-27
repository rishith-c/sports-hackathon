import { BodyVisibility, tooClose } from './app/track';
import type { Framing } from './app/sensors';
import { Chooser, type Way } from './chooser';
import { createReader, FloorTracker, type Reader, type ReaderSetup } from './pose';
import type { PoseFrame } from './types';

/** What one picture shows. No frame: nobody was found in it. */
export interface Look { frame: PoseFrame | null; framing: Framing }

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
