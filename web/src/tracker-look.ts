import { BodyVisibility, tooClose } from './app/track';
import type { Framing } from './app/sensors';
import { createReader } from './pose';
import type { PoseFrame } from './types';

/** What one picture shows. No frame: nobody was found in it. */
export interface Look { frame: PoseFrame | null; framing: Framing }

/** Reads the body in one picture, and how well it can be seen. The same in the page and in the tracker's own thread. */
export class Looker {
  private readonly visible = new BodyVisibility();
  private constructor(private readonly read: Awaited<ReturnType<typeof createReader>>) {}

  static async open(model: 'full' | 'lite', base?: string, thread?: boolean) { return new Looker(await createReader(model, base, thread)); }

  look(picture: HTMLVideoElement | ImageBitmap, t: number): Look {
    const r = this.read(picture, t);
    if (!r) { this.visible.reset(); return { frame: null, framing: { confidence: 0 } }; }
    return { frame: r.frame, framing: { confidence: this.visible.read(t, r.world).confidence, tooClose: tooClose(r.image) } };
  }
}
