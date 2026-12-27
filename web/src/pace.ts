/**
 * How much of the computer the 3D may take. The body tracker comes first: a sharper gym is worth nothing when the athlete follows late.
 * The picture gets softer and then plainer when it is too slow, and sharp again after some good seconds. The timing never changes.
 */
const FEWEST_MS = 12.5, CALM_MS = 60, SLOW = 48, GOOD = 54, LEAST = 0.5;

export class Pace {
  ratio: number;
  /** No glow, no smoothed edges, a smaller mirror. It stays that way: going back and forth would show. */
  plain = false;
  /** The last step: about 16 drawings a second, so that the body tracker gets the rest of the time. */
  calm = false;
  private last = -Infinity; private since = 0; private drawn = 0; private good = 0; private bad = 0; private drops = 0;

  constructor(private readonly best: () => number, private readonly change: () => void) { this.ratio = best(); }

  /** False when it is too soon to draw again. Screens with 120 or 144 pictures a second get every second one. */
  due(now: number): boolean {
    if (now - this.last < (this.calm ? CALM_MS : FEWEST_MS)) return false;
    this.last = now;
    return true;
  }

  /** After every drawing. Once a second it gives the drawings of that second, and null in between. */
  drew(now: number): number | null {
    this.drawn++;
    if (now - this.since <= 1000) return null;
    const fps = this.since ? Math.round((this.drawn * 1000) / (now - this.since)) : null;
    this.drawn = 0; this.since = now;
    if (fps !== null) this.judge(fps);
    return fps;
  }

  /** Nothing was drawn for a while, on purpose. */
  rest() { this.since = 0; this.drawn = 0; }

  /** A covered window also looks slow, so it may go back up. Every drop doubles the wait. */
  private judge(fps: number) {
    if (this.calm) return;
    const best = this.best();
    this.good = fps >= GOOD ? this.good + 1 : 0;
    this.bad = fps < SLOW ? this.bad + 1 : 0;
    // A hitch of a second, like a new part of the gym that is shown for the first time, can lie in two of these seconds. Three are no hitch.
    if (this.bad >= 3) {
      this.drops++;
      if (this.ratio > 1) this.ratio = Math.max(1, this.ratio * Math.min(0.85, Math.sqrt(fps / 60)));
      else if (!this.plain) this.plain = true;
      else if (this.ratio > LEAST) this.ratio = Math.max(LEAST, this.ratio * Math.min(0.85, Math.sqrt(fps / 60)));
      else { this.calm = fps < 30; return; }
      this.change();
    } else if (this.good > 2 ** this.drops && this.ratio < best) {
      this.good = 0; this.ratio = Math.min(best, this.ratio / 0.85);
      this.change();
    }
  }
}

/** Whether something you cannot see through lies over all of this canvas. Then there is no need to draw it. */
export function covered(canvas: HTMLElement): boolean {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return true;
  for (const u of [0.04, 0.5, 0.96]) for (const v of [0.04, 0.5, 0.96]) {
    let solid = false;
    for (const el of document.elementsFromPoint(left + u * width, top + v * height)) {
      if (el === canvas) break;
      const s = getComputedStyle(el), alpha = /^rgba\(.*, ?([\d.]+)\)$/.exec(s.backgroundColor)?.[1];
      if (s.opacity === '1' && (alpha === undefined || alpha === '1') && !el.contains(canvas)) { solid = true; break; }
    }
    if (!solid) return false;
  }
  return true;
}
