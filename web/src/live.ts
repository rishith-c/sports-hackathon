import type { PoseFrame } from './types';

/**
 * An alpha-beta filter: it expects every joint to go on as it was going, and each picture corrects its place and its speed.
 * A joint at rest is corrected little, so the tracker's shaking stays out. A fast one is corrected almost fully, and so is one that
 * just missed its picture by more than the usual shaking: it is turning round. Chosen by trying 112 settings on 56 films of our own
 * 3D people, whose joints are known.
 */
const REST = 0.15, FAST = 0.8, FAST_AT = 2.5, TURNS = 0.5, MISS = 1.5, SHAKE = 0.03;
/** Never guess further ahead than this: a fast hand turns round in about a tenth of a second. */
const AHEAD_MS = 70, GAP_MS = 250, FADE_MS = 40;

/**
 * The player's body between camera pictures. A picture is already some time old when it has been read, and a screen draws two or more
 * times for each one. This gives the body at the moment of drawing: it moves every joint on at its own speed, for as long as the
 * picture is old. Only for showing. Everything that is measured uses the tracked frames themselves.
 */
export class LiveBody {
  private last: PoseFrame | null = null;
  /** When the last picture was filmed, on the clock of the screen. */
  private filmed = 0;
  private place: number[] = [];
  private speed: number[] = [];
  /** How its speed is changing. */
  private bend: number[] = [];
  private left: number[] = [];
  private drawnAt = -Infinity;

  /** `now` is when it arrived. A frame from another clock, such as a phone's, counts as filmed then. */
  see(f: PoseFrame, now = f.t) {
    const s = this.last ? (f.t - this.last.t) / 1000 : Infinity, same = s > 0 && s * 1000 < GAP_MS && f.joints.length === this.place.length;
    const before = same && this.drawnAt > -Infinity ? this.guess(this.drawnAt).map((x, i) => x + this.left[i]) : null;
    if (same) {
      for (let i = 0; i < f.joints.length; i += 3) {
        const off = [0, 1, 2].map((k) => f.joints[i + k] - this.place[i + k] - this.speed[i + k] * s - (this.bend[i + k] * s * s) / 2);
        const quick = Math.min((Math.hypot(this.speed[i], this.speed[i + 1], this.speed[i + 2]) + (MISS * Math.max(Math.hypot(...off) - SHAKE, 0)) / s) / FAST_AT, 1), a = REST + (FAST - REST) * quick, b = (a * a) / (2 - a);
        for (let k = i; k < i + 3; k++) {
          this.place[k] = f.joints[k] - off[k - i] * (1 - a);
          this.speed[k] += this.bend[k] * s + (off[k - i] * b) / s;
          this.bend[k] = (this.bend[k] + (off[k - i] * b * b) / a / s / s) * quick * TURNS;
        }
      }
    } else { this.place = [...f.joints]; this.speed = f.joints.map(() => 0); this.bend = [...this.speed]; }
    this.last = f;
    this.filmed = now - f.t >= 0 && now - f.t < 1000 ? f.t : now;
    // The new picture corrects the guess. What it was off by fades out over the next drawings, so nothing jumps.
    const after = before && this.guess(this.drawnAt);
    this.left = f.joints.map((_, i) => (before && after ? before[i] - after[i] : 0));
  }

  private guess(now: number): number[] {
    const old = Math.min(Math.max(now - this.filmed, 0), AHEAD_MS) / 1000;
    return this.place.map((x, i) => x + this.speed[i] * old + (this.bend[i] * old * old) / 2);
  }

  /** The body at `now`, on the same clock as the frames. null when nobody was seen yet. */
  at(now: number): PoseFrame | null {
    if (!this.last) return null;
    const fade = Math.exp(-Math.max(now - this.drawnAt, 0) / FADE_MS);
    this.left = this.left.map((x) => x * fade);
    this.drawnAt = now;
    return { t: now, joints: this.guess(now).map((x, i) => x + this.left[i]), footHeight: this.last.footHeight };
  }

  forget() { this.last = null; this.place = []; this.drawnAt = -Infinity; }
}
