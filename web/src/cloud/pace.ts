/**
 * How rich the 3D picture may be on this computer and in this browser. It is judged once a second by what is really drawn, never by
 * the browser's name: it gets lighter within a few seconds when it stutters, and richer again only after a long smooth stretch.
 */
export interface Look { ratio: number; mirror: boolean; glow: boolean; glass: boolean }
/** Richest first. The dots on the screen go first, then the reflection in the floor, then the glow and the blur behind the panels. */
export const LOOKS: Look[] = [
  { ratio: 1.5, mirror: true, glow: true, glass: true },
  { ratio: 1.2, mirror: true, glow: true, glass: true },
  { ratio: 1, mirror: true, glow: true, glass: true },
  { ratio: 1, mirror: false, glow: true, glass: false },
  { ratio: 0.85, mirror: false, glow: false, glass: false },
  { ratio: 0.7, mirror: false, glow: false, glass: false },
  { ratio: 0.5, mirror: false, glow: false, glass: false },
];
const SLOW = 50, STUCK = 34, SMOOTH = 56;
/** A Mac that saves its battery draws exactly 30 times a second, whatever the picture looks like. */
const SAVER = 28;

export class Pace {
  private slow = 0; private good = 0; private falls = 0; private wait = 0;
  /** Where the last way down began, to see whether it helped at all. */
  private began: { level: number; fps: number } | null = null;
  constructor(public level = 0) { this.level = Math.min(LOOKS.length - 1, Math.max(0, Math.round(level) || 0)); }
  get look(): Look { return LOOKS[this.level]; }

  /** One second went by with this many pictures. True when the look has to change. */
  second(fps: number): boolean {
    if (this.wait > 0) { this.wait--; return false; }
    if (fps < SLOW) {
      this.good = 0;
      if (++this.slow < (fps < STUCK ? 1 : 2)) return false;
      this.slow = 0; this.began ??= { level: this.level, fps };
      if (this.level < LOOKS.length - 1) { this.falls++; this.level += fps < STUCK && this.level < LOOKS.length - 2 ? 2 : 1; this.wait = 1; return true; }
      // The lightest look is no faster, so something else holds it back, like a Mac that saves its battery. Then it may as well look good.
      // Below that it really is too slow, and a rich picture would take even more away from the body tracker.
      if (fps >= SAVER && fps < this.began.fps * 1.12) { this.level = this.began.level; this.began = null; this.wait = 60; return true; }
      return false;
    }
    this.slow = 0; this.good = fps > SMOOTH ? this.good + 1 : 0;
    if (this.good < 4 * 2 ** Math.min(6, this.falls)) return false;
    this.good = 0; this.began = null;
    if (!this.level) return false;
    this.level--; this.wait = 1; return true;
  }
}
