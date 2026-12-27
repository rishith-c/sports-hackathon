import { J, type PoseFrame } from './types';

/**
 * Finds a jump that nobody counted, from what the tracked body did. A walk is never one: on foot one leg is always nearly straight, and
 * in the dip before a jump both knees bend together. In the film of a real player the straighter knee stayed at 150 degrees or more
 * on all his walks, and went below 110 in all four dips.
 */
export interface Stand {
  t: number;
  /** The straighter of the two knees, in degrees. */
  knee: number;
  /** The middle of the hips, and from the nose to the ankles, both in picture heights. */
  x: number;
  tall: number;
  /** The game saw the whole player then. */
  ready: boolean;
}
/** The part to show, and when a jump that counts would have been counted. */
export interface Missed { from: number; to: number; done: number }

const BENT = 135, STRAIGHT = 150;
/** Shorter is a mistake of the tracker, and whoever stays down longer kneels or sits. */
const SHORTEST = 120, LONGEST = 2000;
/** The tracker has lost him after this. Then he must have stood still: less than this share of his size in 0.7 s. */
const LOST = 400, STILL = 0.08, STANDS = 160, KNEELS = 75;
/** How much of the picture changes on average while somebody jumps in it. */
const MOVED = 0.012;

function angle(j: number[], a: number, b: number, c: number): number {
  const u = [0, 1, 2].map((k) => j[a * 3 + k] - j[b * 3 + k]), v = [0, 1, 2].map((k) => j[c * 3 + k] - j[b * 3 + k]), m = Math.hypot(...u) * Math.hypot(...v);
  return m < 1e-9 ? 180 : Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / m))) * 180 / Math.PI;
}

/** Both legs, also the one behind the other: with one alone every step would look like a dip. */
export function standOf({ t, joints: j, picture: p }: PoseFrame, ready: boolean): Stand | null {
  if (j.length < 99 || !p || p.length < 99) return null;
  const knee = Math.max(angle(j, J.leftHip, J.leftKnee, J.leftAnkle), angle(j, J.rightHip, J.rightKnee, J.rightAnkle));
  return { t, knee, x: (p[J.leftHip * 3] + p[J.rightHip * 3]) / 2, tall: Math.max(p[J.leftAnkle * 3 + 1], p[J.rightAnkle * 3 + 1]) - p[J.nose * 3 + 1], ready };
}

const span = (v: number[]) => Math.max(...v) - Math.min(...v);

/** The first one after `from`. Null for a walk, for standing and for kneeling down. */
export function missedJump(bodies: readonly Stand[], moved: readonly { t: number; v: number }[], from: number, now: number): Missed | null {
  const all = bodies.filter((b) => b.t >= from && b.t <= now);
  let stood: Stand | null = null, bent: Stand[] = [];
  for (const b of all) {
    if (b.knee < BENT) { if (stood) bent.push(b); }
    else if (b.knee > STRAIGHT) {
      if (stood && bent.length > 2 && bent.at(-1)!.t - bent[0].t >= SHORTEST && b.t - bent[0].t < LONGEST) {
        // Lost on the way up and found again in the landing: then the dip was before that.
        const dip = bent[0].t - stood.t > LOST ? stood.t : bent[0].t;
        return { from: Math.min(dip - 600, b.t - 1200), to: b.t + 1300, done: b.t + 1800 };
      }
      stood = b;
      bent = [];
    }
  }
  // A fast jump is blurred, and the tracker can lose him in it. He can also have walked out of the picture, so he must have stood there.
  for (let i = 0; i < all.length; i++) {
    const a = all[i];
    if (!a.ready || (all[i + 1]?.t ?? now) - a.t < LOST) continue;
    const last = all.filter((b) => b.t > a.t - 700 && b.t <= a.t), low = Math.min(...last.map((b) => b.knee)), after = moved.filter((m) => m.t > a.t && m.t < a.t + 1000);
    const dips = low < BENT && low > KNEELS && last.some((b) => b.knee > STRAIGHT), still = low > STANDS && Math.max(span(last.map((b) => b.x)), span(last.map((b) => b.tall))) < STILL * a.tall;
    if (last.length > 4 && (dips || still) && after.length && after.reduce((n, m) => n + m.v, 0) / after.length >= MOVED) return { from: a.t - 900, to: a.t + 1500, done: a.t + 2000 };
  }
  return null;
}
