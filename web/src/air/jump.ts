import type { JumpClip, Place } from '../contract';
import type { AirSample } from '../head';
import { airFlight, TIMES_FLIGHT } from '../jump';

/** A jump as the AirPod felt it: nothing pulls on it between take-off and landing. The flight itself is found by airFlight in jump.ts. */

const G = 9.81;
/** The one published ear study was 4 cm off on average, so an AirPod alone never promises better. */
const EAR_OFF = 4;
/** Time in the air is not quite height: people land with their knees bent. Even a good sports watch was 1.5 cm off a force plate. */
const METHOD_OFF = 1.5;
/** A jump starts with a push, in g. An AirPod that drops out of a hand falls without one, and it tumbles, in degrees a second. */
const PUSH = 1.25, TUMBLE = 300;

const to1 = (v: number) => Math.round(v * 10) / 10;
const middle = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

export interface Landing {
  /**
   * Three steps and no multiple of body weight: Apple does not say how much an AirPod can feel, and 25 readings a second miss the peak.
   * Only 'hard' is worth saying aloud. On made-up jumps a soft landing was never called hard, but more than half of the stiff ones were not either.
   */
  level: 'soft' | 'medium' | 'hard';
  /** How long the legs took to stop the fall, in milliseconds. */
  stopMs: number;
}

export interface AirJump { takeoff: number; land: number; flightMs: number; heightCm: number; errorCm: number; landing: Landing | null }

/** The longest jump in these readings, or null. For AirPods in the ears or at the waist, see TIMES_FLIGHT. */
export function airJump(samples: AirSample[], from = -Infinity, to = Infinity): AirJump | null {
  const s = samples.filter((x) => x.t >= from && x.t <= to), f = airFlight(s);
  if (!f) return null;
  const near = s.filter((x) => x.t > f.takeoff - 450 && x.t < f.land + 250), before = near.filter((x) => x.t <= f.takeoff), inside = near.filter((x) => x.t > f.takeoff && x.t < f.land);
  if (Math.max(0, ...before.map((x) => x.total)) < PUSH || middle(inside.map((x) => x.turn)) > TUMBLE) return null;
  // Apple changed to the other AirPod, so somebody was taking one out or putting it in.
  if (new Set(near.map((x) => x.bud).filter(Boolean)).size > 1) return null;
  // At 25 readings a second the floor hits somewhere between two of them. A line drawn between a zero and a big hit puts it too
  // early, by 15 ms on made-up jumps, so for a hit it is the middle.
  const after = s.findIndex((x) => x.t >= f.land), land = s[after].total > 1.5 ? (s[after - 1].t + s[after].t) / 2 : f.land;
  const s1 = (land - f.takeoff) / 1000, timing = ((G * s1) / 4) * ((f.offMs * 1.5) / 1000) * 100;
  return { takeoff: f.takeoff, land, flightMs: Math.round(s1 * 1000), heightCm: to1(((G * s1 * s1) / 8) * 100), errorCm: to1(Math.max(EAR_OFF, Math.hypot(timing, METHOD_OFF))), landing: landingOf(s, f.takeoff, land) };
}

/**
 * How hard a landing was, from how fast the fall was stopped. The speed at touch-down is known from the time in the air, and
 * what the AirPod feels after that takes it away. A total over many readings holds up where the single highest one is missed.
 */
export function landingOf(samples: AirSample[], takeoff: number, land: number): Landing | null {
  let speed = (-G * (land - takeoff)) / 2000, t = land, up = -0.5;
  for (const s of samples) {
    if (s.t <= land) continue;
    if (s.t - t > 130 || s.t > land + 600) return null;
    const next = speed + (((up + s.up) / 2) * G * (s.t - t)) / 1000;
    if (next >= 0) {
      const stopMs = t + ((s.t - t) * -speed) / (next - speed) - land;
      // The average push of the floor while stopping, in body weights. From a 30 cm jump, 2.3 is a stop within about 25 cm and
      // 2.8 within 17 cm. Chosen with made-up landings, not yet checked on people.
      const push = 1 + (land - takeoff) / 2 / stopMs;
      return { level: push < 2.3 ? 'soft' : push < 2.8 ? 'medium' : 'hard', stopMs: Math.round(stopMs) };
    }
    speed = next; t = s.t; up = s.up;
  }
  return null;
}

/** Finds jumps while the readings come in. Each jump comes out once, a third of a second after the landing. */
export class AirJumps {
  private seen: AirSample[] = [];
  private low: number | null = null;
  private due = Infinity;
  private done = -Infinity;

  push(s: AirSample): AirJump | null {
    this.seen.push(s);
    while (this.seen[0].t < s.t - 3000) this.seen.shift();
    if (s.total < 0.5) this.low ??= s.t;
    else { if (this.low !== null && s.t - this.low > 150) this.due = s.t + 330; this.low = null; }
    if (s.t < this.due) return null;
    this.due = Infinity;
    const j = airJump(this.seen, this.done);
    if (j) this.done = j.land;
    return j;
  }

  reset() { this.seen = []; this.low = null; this.due = Infinity; this.done = -Infinity; }
}

export interface Height {
  heightCm: number;
  errorCm: number;
  from: 'both' | 'camera' | 'airpods';
  /** Null when only one of them measured the jump. */
  agree: boolean | null;
  /** One line for the result. */
  words: string;
}

/** One height out of two. The more certain one counts more. When they disagree there is no average: the camera's stays, with the gap as its error. */
export function joinHeights(camera: { heightCm: number; errorCm: number } | null, air: { heightCm: number; errorCm: number } | null): Height | null {
  if (!camera || !air) {
    const one = camera ?? air;
    return one && { ...one, from: camera ? 'camera' : 'airpods', agree: null, words: camera ? 'Measured by the camera.' : 'Measured by your AirPods.' };
  }
  const gap = Math.abs(camera.heightCm - air.heightCm), a = 1 / Math.max(0.5, camera.errorCm) ** 2, b = 1 / air.errorCm ** 2;
  if (gap > 1.5 * Math.hypot(camera.errorCm, air.errorCm)) {
    return { heightCm: camera.heightCm, errorCm: to1(gap), from: 'camera', agree: false, words: `Camera ${Math.round(camera.heightCm)} cm, AirPods ${Math.round(air.heightCm)} cm. They disagree.` };
  }
  return { heightCm: to1((camera.heightCm * a + air.heightCm * b) / (a + b)), errorCm: to1(Math.hypot(1 / Math.sqrt(a + b), METHOD_OFF)), from: 'both', agree: true, words: 'Camera and AirPods agree.' };
}

/** The height of a measured jump, with what the AirPods felt during it. Null when neither could measure it. */
export function bestHeight(clip: JumpClip, air: AirSample[], place: Place): Height | null {
  const { rep, heightError } = clip, on = TIMES_FLIGHT[place][clip.exercise === 'broadjump' ? 'far' : 'high'];
  return joinHeights(rep.heightCm != null && heightError !== null ? { heightCm: rep.heightCm, errorCm: heightError } : null, on ? airJump(air, clip.takeoff - 700, clip.land + 700) : null);
}
