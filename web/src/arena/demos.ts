import { BALL } from '../game/shot';
import type { PoseFrame } from '../types';
import { AHEAD, add, armLength, DOWN, foot, legHeight, lerp, mix, puppet, rad, reach, sizes, unit, UP, type Arm, type Body, type Leg, type Sizes, type V } from './puppet';

/**
 * A demonstration of every movement: how it looks when it is done well. Made up from joint angles, nobody was filmed for it.
 * tests/arena.test.ts sends each one through the app's own finder and grader, so what the athlete shows is what earns the points.
 */
export type Prop = 'bar' | 'rails' | 'wall' | 'dumbbells';
export interface Demo {
  /** Seconds until it starts again. */
  long: number;
  /** t in seconds, from 0 to `long`. */
  pose(t: number): PoseFrame;
  props?: Prop[];
  /** Middle of the ball and how big it is against a basketball. */
  ball?(t: number): { at: V; size: number } | null;
  /** How firmly each hand is on the ball: left, right. */
  hold?(t: number): [left: number, right: number];
}

const TALL = 178, z = sizes(TALL), HAND_UP = 0.045;
export const BAR = 2.32, RAILS = 1.12, WALL = -0.62;
const soft = (u: number) => { const v = Math.min(1, Math.max(0, u)); return v * v * v * (v * (v * 6 - 15) + 10); };
/** 0 at rest, 1 at the far end: rest, there, stay, back. Seconds. */
const there = (t: number, rest: number, go: number, stay: number, back: number) => (t < rest ? 0 : t < rest + go ? soft((t - rest) / go) : t < rest + go + stay ? 1 : 1 - soft((t - rest - go - stay) / back));
/** Up the back, leaning forward by this many degrees. */
const leaning = (d: number): V => [0, Math.cos(rad(d)), Math.sin(rad(d))];
const both = <T>(make: (side: 1 | -1) => T): [T, T] => [make(1), make(-1)];
type Shape = Omit<Body, 'arms'> & { arms?: Body['arms'] };
const body = (t: number, b: Shape): PoseFrame => puppet(z, { arms: both((s) => reach(z, s, b.up, b.left ?? [1, 0, 0], { raise: 6, out: 60, elbow: 165 })), ...b }, t * 1000);

/** One repetition: `at` draws the body for how far along it is. */
const rep = (rest: number, go: number, stay: number, back: number, at: (u: number, t: number) => Shape, more: Partial<Demo> = {}): Demo => ({ long: rest * 2 + go + stay + back, pose: (t) => body(t, at(there(t, rest, go, stay, back), t)), ...more });
/** Standing on both feet with this knee angle, the hips this far behind the ankles. */
function stand(knee: number, back: number, wide: number, lean: number, more: Partial<Shape> = {}, out = 10): Shape {
  const off = Math.hypot(wide * z.S - z.hip, back);
  return { hips: [0, z.ankle + legHeight(z, knee, off), -back], up: leaning(lean), legs: both((s) => foot(z, s * wide * z.S, 0, s * out)), ...more };
}
// Two breaths in each six-second hold. Position and velocity match at the loop.
const breathe = (t: number) => Math.sin(t * Math.PI * 2 / 3) * 0.005;

// On the floor. The body lies along z: face down the head points to +z, face up the feet do.
const LONG = z.trunk + z.thigh + z.shin;
/** Straight from the toes to the shoulders, with the shoulders this high. */
function plankLine(high: number): { ankle: V; line: V; shoulder: V } {
  const ankle: V = [0, 0.16 * z.S, -0.62 * LONG], rise = high - ankle[1], line: V = [0, rise / LONG, Math.sqrt(1 - (rise / LONG) ** 2)];
  return { ankle, line, shoulder: add(ankle, line, LONG) };
}
const onToes = (ankle: V, line: V, x: number): Leg => ({ ankle: [x, ankle[1], ankle[2]], toes: unit(add(DOWN, line, 0.12)), top: unit(add([0, 0, 1], line, 0.4)), knee: DOWN });
/** Hands flat on the floor. */
const press = (x: number, at: number, elbowOut: number): Arm => ({ wrist: [x, HAND_UP, at], elbow: [Math.sign(x) * elbowOut, 0.2, -1], fingers: [-Math.sign(x) * 0.08, -0.05, 1], palm: DOWN });
function facedown(high: number, x: number, hands: number, elbowOut = 0.9): Shape {
  const { ankle, line } = plankLine(high);
  return { hips: add(ankle, line, z.thigh + z.shin), up: line, legs: both((s) => onToes(ankle, line, s * 0.09)), arms: both((s) => press(s * x, hands, elbowOut)), face: unit(add([0, -0.75, 0], [0, 0, 1], 0.6)) };
}
const LAY = 0.115;
/** On the back with bent knees and flat feet. `up` is how far the back is off the floor, in degrees, `lift` how high the hips are. */
function onBack(up: number, lift: number, thigh: number, more: Partial<Shape> = {}): Shape {
  const hips: V = [0, LAY + lift, 0], knee = add([0, LAY, 0], [0, Math.sin(rad(thigh)), Math.cos(rad(thigh))], z.thigh), drop = knee[1] - z.ankle, at = knee[2] + Math.sqrt(Math.max(0, z.shin ** 2 - drop ** 2)) * 0.55;
  const legs = both((s): Leg => ({ ...foot(z, s * 0.12, at, s * 4), knee: [s * 0.05, 1, 0.35] }));
  return { hips, up: [0, Math.sin(rad(up)), -Math.cos(rad(up))], legs, face: unit(add([0, 1, 0], [0, 0, 1], 0.15 + up / 50)), ...more };
}

// Hanging. The hands stay on the bar and the body moves under them.
const GRIP = 0.27;
const onBar = (x: number, pole: V): Arm => ({ wrist: [x, BAR - 0.055, -0.02], elbow: pole, fingers: [0, 0.75, 0.66], palm: [0, -0.66, 0.75] });
/** `elbow` is the angle at the elbow, `legs` how far the thighs are raised and how much the knees bend. */
function hanging(elbow: number, thigh: number, knee: number, sway = 0): Shape {
  const reachTo = armLength(z, elbow), off = GRIP - z.shoulder, high = BAR - 0.055 - Math.sqrt(reachTo ** 2 - off ** 2), pull = (172 - elbow) / 120, up = leaning(-8 * pull + sway);
  const hips = add([0, high - 0.05 * z.S, 0.02 - 0.1 * pull], up, -z.trunk);
  return {
    hips, up, shrug: 1, face: unit([0, 0.12, 1]), arms: both((s) => onBar(s * GRIP, [s * 0.9, -0.6, -0.35])),
    legs: both((s) => {
      const u: V = [0, -Math.cos(rad(thigh)), Math.sin(rad(thigh))], bent = rad(180 - knee), shin: V = [0, -Math.cos(rad(thigh) - bent), Math.sin(rad(thigh) - bent)];
      const k = add(add(hips, [s, 0, 0], z.hip), u, z.thigh);
      return { ankle: add(k, shin, z.shin), toes: unit(add([0, 0, 1], shin, 0.7)), top: unit(add([0, 0, 1], shin, -1)), knee: unit(add(u, shin, -1)) };
    }),
  };
}

// Both arms or legs taking turns. `turn` runs from 0 to 1 for a left and a right step together.
const wave = (u: number) => Math.max(0, Math.sin(u * 2 * Math.PI));

/** One free leg: how far the thigh is raised forward and how much the knee is bent. Degrees. */
function freeLeg(hip: V, thigh: number, knee: number, point = 0.5): Leg {
  const u: V = [0, -Math.cos(rad(thigh)), Math.sin(rad(thigh))], a = rad(thigh) - rad(180 - knee), shin: V = [0, -Math.cos(a), Math.sin(a)];
  return { ankle: add(add(hip, u, z.thigh), shin, z.shin), toes: unit(add([0, 0, 1], shin, point)), top: unit(add([0, 1, 0], [0, 0, 1], 0.3)), knee: [0, 0.4, 1] };
}

// Overhand throw, right hand.
const curve = (...keys: [t: number, v: number][]) => (t: number) => {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) {
    const [a, x] = keys[i - 1], [b, y] = keys[i], d = (k: number) => (k <= 0 || k >= keys.length - 1 ? 0 : (() => { const p = (keys[k][1] - keys[k - 1][1]) / (keys[k][0] - keys[k - 1][0]), q = (keys[k + 1][1] - keys[k][1]) / (keys[k + 1][0] - keys[k][0]); return p * q <= 0 ? 0 : (2 * p * q) / (p + q); })());
    const h = b - a, u = (t - a) / h, v = 1 - u;
    return x * v * v * (1 + 2 * u) + y * u * u * (3 - 2 * u) + h * u * v * (d(i - 1) * v - d(i) * u);
  }
  return keys[keys.length - 1][1];
};
const T = {
  hips: curve([0, -20], [0.55, -82], [0.82, -58], [1.0, 2], [1.3, 24], [1.9, 24], [2.5, -20]), chest: curve([0, -20], [0.55, -92], [0.84, -86], [1.0, -8], [1.12, 24], [1.35, 48], [1.9, 40], [2.5, -20]),
  lean: curve([0, 4], [0.55, -8], [0.85, -4], [1.0, 16], [1.35, 40], [1.9, 26], [2.5, 4]), step: curve([0, 0], [0.35, 0.05], [0.8, 0.86], [2.0, 0.86], [2.5, 0]), high: curve([0, 0], [0.45, 0.26], [0.8, 0], [2.0, 0], [2.25, 0.05], [2.5, 0]),
  on: curve([0, 0], [0.5, -0.06], [0.85, 0.34], [1.05, 0.52], [1.5, 0.6], [1.95, 0.56], [2.5, 0]), knee: curve([0, 166], [0.45, 158], [0.9, 140], [1.2, 150], [1.9, 146], [2.5, 166]), heel: curve([0, 0], [0.7, 4], [0.95, 48], [1.25, 62], [1.9, 50], [2.5, 0]),
  raise: curve([0, 34], [0.3, 40], [0.6, 88], [0.88, 96], [1.02, 104], [1.14, 88], [1.4, 42], [1.9, 24], [2.5, 34]), out: curve([0, 26], [0.6, 104], [0.88, 98], [1.02, 74], [1.14, 34], [1.4, -34], [1.9, -10], [2.5, 26]),
  elbow: curve([0, 74], [0.35, 100], [0.6, 104], [0.88, 86], [0.96, 104], [1.03, 158], [1.14, 168], [1.4, 150], [1.9, 120], [2.5, 74]), fold: curve([0, 50], [0.6, 96], [0.86, 142], [0.95, 150], [1.03, 62], [1.14, 10], [1.4, -10], [1.9, 20], [2.5, 50]),
  guide: curve([0, 34], [0.5, 78], [0.85, 88], [1.05, 40], [1.4, 12], [1.9, 14], [2.5, 34]),
};
// Jumps. Between take-off and landing the hips follow a real throw, so height, distance and time in the air agree with gravity.
const G = 9.81;
function leap(o: { deep: number; vy: number; vz: number; tilt: number; land: { knee: number; lean: number; feet: number }; deepest: number }): Demo {
  const DIP = 0.95, OFF = 1.22, lift = o.vz ? 64 : 58, first = foot(z, 0.12, 0, 5, lift), leg = legHeight(z, 173);
  // Land heel first on a broad jump and on the forefoot on a vertical.
  // A raised toe pivots about the heel. Use that very same contact for
  // the last instant of flight and the first frame carrying weight.
  const pitch = o.vz ? -9 : 26;
  const contact = (side: number, at: number, angle: number) => {
    const lift = Math.max(0, -0.216 * Math.sin(rad(angle)) - 0.01 * Math.cos(rad(angle))) * z.S;
    return foot(z, side * 0.13, at, side * 6, angle, lift);
  };
  const landingY = (ankle: V, knee: number, offset: number) =>
    ankle[1] + legHeight(z, knee, Math.min(0.8, Math.hypot(offset, 0.13 - z.hip)));
  // Pushed off: the leg is straight and points where the jump goes.
  const off: V = [0, first.ankle[1] + leg * Math.cos(rad(o.tilt)), first.ankle[2] + leg * Math.sin(rad(o.tilt))], h1 = landingY(contact(1, 0, pitch).ankle, o.land.knee, o.land.feet), T = (o.vy + Math.sqrt(o.vy ** 2 + 2 * G * (off[1] - h1))) / G;
  const land = OFF + T, hip1: V = [0, h1, off[2] + o.vz * T], at = hip1[2] + o.land.feet, low = land + 0.2, up = low + 0.75;
  const knee = curve([0, 171], [0.3, 171], [DIP, o.deep], [OFF, 173]), after = curve([land, o.land.knee], [low, o.deepest], [low + 0.12, o.deepest + 2], [up, 171]);
  const lean = curve([0, 3], [0.3, 4], [DIP, 40], [OFF, 4 + o.tilt * 0.55], [OFF + T * 0.5, o.vz ? 14 : 0], [land, o.land.lean], [low, o.land.lean + 6], [up, 3]), back = curve([0, 0], [0.3, 0], [DIP, -0.23], [OFF, off[2]]), over = curve([land, -o.land.feet], [low, -0.2], [up, 0]);
  const raise = curve([0, 8], [0.3, 24], [0.82, -64], [0.98, -48], [OFF, 128], [OFF + T * 0.45, 168], [land, o.vz ? 66 : 96], [low + 0.05, 42], [up, 8]), elbow = curve([0, 164], [0.82, 168], [1.06, 138], [OFF, 158], [OFF + T * 0.45, 170], [land, 156], [low, 138], [up, 164]), heel = curve([0, 0], [DIP, 2], [1.08, 16], [OFF, lift]);
  const heel2 = curve([land, pitch], [land + 0.09, 0], [up, 0]);
  // The eyes lead the swing and settle before the feet touch. Easing the neck
  // avoids a single-frame snap at take-off or landing during slow replays.
  const gaze = curve([0, 0], [DIP, -0.06], [OFF, 0.13], [land - 0.12, 0.04], [low, -0.1], [up, 0]);
  return {
    long: up + 0.4,
    pose: (t) => {
      const u = leaning(lean(t)), arms = both((s) => reach(z, s, u, [1, 0, 0], { raise: Math.abs(raise(t)), out: raise(t) > 0 ? 6 : 176, elbow: elbow(t), fold: raise(t) > 0 ? add(AHEAD, UP, raise(t) / 90) : unit([0, -0.9, 0.5]) })), shape = (hips: V, legs: [Leg, Leg]) => body(t, { hips, up: u, legs, arms, face: unit([0, gaze(t), 1]), shrug: Math.max(0, raise(t)) / 170 });
      if (t <= OFF) {
        const legs = both((s) => foot(z, s * 0.12, 0, s * 5, heel(t))), a = legs[0].ankle, dz = back(t) - a[2];
        return shape(t < OFF ? [0, a[1] + legHeight(z, knee(t), Math.min(0.8, Math.hypot(dz, 0.12 - z.hip))), back(t)] : off, legs);
      }
      if (t >= land) {
        const legs = both((s) => contact(s, at, heel2(t))), hz = at + over(t);
        return shape([0, landingY(legs[0].ankle, after(t), over(t)), hz], legs);
      }
      const s0 = t - OFF, w = s0 / T, hips: V = [0, off[1] + o.vy * s0 - (G / 2) * s0 * s0, off[2] + o.vz * s0];
      // The feet hang behind at first and come through for the landing.
      const legs = both((s): Leg => {
        const a = foot(z, s * 0.12, 0, s * 5, lift), b = contact(s, at, pitch), from = add(a.ankle, off, -1), to = add(b.ankle, hip1, -1), hang: V = [s * 0.12, -(z.thigh + z.shin) * (o.vz ? 0.8 : 0.965), o.vz ? -0.12 : 0.04];
        const p = w < 0.45 ? mix(from, hang, soft(w / 0.45)) : mix(hang, to, soft((w - 0.45) / 0.55)), k = soft(w);
        return { ankle: add(hips, p), toes: unit(mix(a.toes, b.toes, k)), top: unit(mix(a.top, b.top, k)), knee: AHEAD };
      });
      return shape(hips, legs);
    },
  };
}
/** A jump of a published size: `up` is how far the hips rise after take-off, `far` is from toe line to heels. Metres. */
export function leapTo({ up, far }: { up?: number; far?: number }): Demo {
  if (up) return leap({ deep: 84, vy: Math.sqrt(2 * G * up), vz: 0, tilt: 0, land: { knee: 158, lean: 12, feet: 0.02 }, deepest: 98 });
  const make = (vz: number) => leap({ deep: 80, vy: 2.75, vz, tilt: 38, land: { knee: 112, lean: 36, feet: 0.46 }, deepest: 78 });
  // The heels land where the number says: a few steps are enough, because distance grows evenly with speed.
  let a = 2.5, b = 6; for (let i = 0; i < 24; i++) { const v = (a + b) / 2, d = make(v), f = d.pose(d.long).joints, start = d.pose(0).joints; if (Math.min(f[29 * 3 + 2], f[30 * 3 + 2]) - Math.max(start[31 * 3 + 2], start[32 * 3 + 2]) > far!) b = v; else a = v; }
  return make((a + b) / 2);
}
const turned = (d: number): V => [Math.cos(rad(d)), 0, -Math.sin(rad(d))];
const throwing: Demo = {
  long: 2.5,
  pose: (t) => {
    const left = turned(T.hips(t)), chestLeft = turned(T.chest(t)), ahead: V = [chestLeft[2] * -1, 0, chestLeft[0]], up = unit(add(add(UP, AHEAD, Math.tan(rad(T.lean(t)))), [1, 0, 0], -0.05)), on = T.on(t), on2 = T.step(t);
    const l = foot(z, 0.12, on2, 4, 0, T.high(t)), r = foot(z, -0.12, 0, -68 + Math.max(0, T.heel(t) - 8), T.heel(t)), low = Math.min(legHeight(z, T.knee(t), Math.min(0.75, on2 - on)), legHeight(z, 172, Math.min(0.75, on)));
    const f = rad(T.fold(t)), fold = add(mul3(ahead, Math.cos(f)), up, Math.sin(f)), hips: V = [0, z.ankle + low, on];
    return body(t, {
      hips, up, left, chestLeft, legs: [l, r], face: unit(add(AHEAD, DOWN, 0.08)), shrug: 0.4,
      arms: [reach(z, 1, up, chestLeft, { raise: T.guide(t), out: 66, elbow: lerp(78, 150, there(t, 0.1, 0.5, 0.3, 0.3)), fold: unit(add(ahead, up, 0.5)) }), reach(z, -1, up, chestLeft, { raise: T.raise(t), out: T.out(t), elbow: T.elbow(t), fold, palm: ahead })],
    });
  },
  ball: (t) => {
    if (t > 2.35) return null;
    const f = throwing.pose(Math.min(t, 1.03)).joints;
    const joint = (i: number): V => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]];
    const fingers = mix(joint(16), mix(joint(18), joint(20), 0.5), 0.95);
    const release = add(fingers, unit(add(AHEAD, UP, 0.6)), 0.03);
    // Stay at the same point in the palm across the release, then free flight.
    const d = Math.max(0, t - 1.03);
    const at = add(release, [0, 2.2 * d - G * d * d / 2, 13 * d]);
    return at[1] < BALL * 0.33 ? null : { at, size: 0.33 };
  },
};
function mul3(a: V, k: number): V { return [a[0] * k, a[1] * k, a[2] * k]; }

// Ball handling. A drill is a list of dribbles: from which hand, where the ball hits the floor, and which hand takes it.
type Side = 'left' | 'right';
interface Beat { from: Side; to: Side; /** Where the hand lets go, where the ball bounces and where it is taken: across, height, ahead. */ go: V; floor: [x: number, at: number]; take: V; /** The hand carries the ball past this point first. */ by?: V }
interface Drill { /** How high the free hand waits. */ guard?: number; beat: number; beats: Beat[]; knee: number; lean: number; /** Left and right foot: across, ahead. */ feet: [V2, V2] }
type V2 = [number, number];
const HELD = 0.4;
const side = (s: Side, x: number, y: number, at: number): V => [s === 'left' ? x : -x, y, at];
const same = (s: Side, top = 0.7): Beat => ({ from: s, to: s, by: side(s, 0.38, top, 0.2), go: side(s, 0.37, 0.54, 0.22), floor: [s === 'left' ? 0.38 : -0.38, 0.22], take: side(s, 0.38, 0.6, 0.22) });
const other = (s: Side): Side => (s === 'left' ? 'right' : 'left');
const cross2 = (s: Side): Beat => ({ from: s, to: other(s), by: side(s, 0.45, 0.7, 0.22), go: side(s, 0.24, 0.54, 0.36), floor: [0, 0.42], take: side(other(s), 0.36, 0.62, 0.28) });
const DRILLS: Record<string, Drill> = {
  pound: { beat: 0.46, beats: [same('right', 0.79), same('right', 0.79)], knee: 124, lean: 26, feet: [[0.26, 0.1], [-0.26, -0.06]] },
  crossover: { beat: 0.48, beats: [same('right'), cross2('right'), same('left'), cross2('left')], knee: 122, lean: 28, feet: [[0.32, 0], [-0.32, 0]] },
  betweenlegs: { guard: 0.62, beat: 0.52, beats: [same('right', 0.65), { from: 'right', to: 'left', by: [-0.45, 0.64, 0.14], go: [-0.27, 0.54, 0.1], floor: [0.0, 0.0], take: [0.35, 0.58, 0.0] }, same('left', 0.65), { from: 'left', to: 'right', by: [0.45, 0.64, 0.1], go: [0.27, 0.54, 0.06], floor: [0.0, 0.0], take: [-0.36, 0.62, 0.06] }], knee: 117, lean: 29, feet: [[0.2, 0.34], [-0.2, -0.34]] },
  behindback: { guard: 0.76, beat: 0.5, beats: [same('right', 0.79), { from: 'right', to: 'left', by: [-0.47, 0.84, -0.02], go: [-0.16, 0.54, -0.36], floor: [0.2, -0.26], take: [0.4, 0.62, 0.04] }, same('left', 0.79), { from: 'left', to: 'right', by: [0.47, 0.84, -0.02], go: [0.16, 0.54, -0.36], floor: [-0.2, -0.26], take: [-0.4, 0.62, 0.04] }], knee: 132, lean: 22, feet: [[0.28, 0.04], [-0.28, 0.04]] },
  inandout: { beat: 0.5, beats: [same('right', 0.77), { from: 'right', to: 'right', by: [-0.1, 0.77, 0.4], go: [-0.36, 0.54, 0.3], floor: [-0.42, 0.26], take: [-0.38, 0.6, 0.22] }], knee: 124, lean: 26, feet: [[0.28, 0.06], [-0.28, -0.04]] },
};
export const DRILL_IDS = Object.keys(DRILLS);

function drill(d: Drill): Demo {
  const long = d.beat * d.beats.length, low = BALL + 0.003;
  const switches = d.beats.some(x => x.from !== x.to);
  /** The dribble at this time, how far it is, and where the ball was taken before it. */
  const now = (t: number) => { const u = (((t % long) + long) % long) / d.beat, i = Math.floor(u) % d.beats.length; return { b: d.beats[i], before: d.beats[(i + d.beats.length - 1) % d.beats.length], u: u - Math.floor(u) }; };
  const ball = (t: number): V => {
    const { b, before, u } = now(t);
    if (u < HELD) {
      // The hand gives way, takes the ball up or across, and pushes it down.
      const v = u / HELD, top = b.by ?? [(before.take[0] + b.go[0]) / 2, Math.max(before.take[1], b.go[1]) + 0.1, (before.take[2] + b.go[2]) / 2] as V, ctrl = add(mul3(top, 2), mix(before.take, b.go, 0.5), -1);
      const e = lerp(v, soft(v), 0.35), w = 1 - e;
      return [0, 1, 2].map((k) => w * w * before.take[k] + 2 * w * e * ctrl[k] + e * e * b.go[k]) as V;
    }
    const v = (u - HELD) / (1 - HELD), half = v < 0.46, w = half ? v / 0.46 : (v - 0.46) / 0.54, hit: V = [b.floor[0], low, b.floor[1]];
    // Between the palm and floor the horizontal velocity is constant.
    // Solve y'' = -g with both end points fixed, including on a quicker beat.
    const at = half ? mix(b.go, hit, w) : mix(hit, b.take, w);
    const duration = d.beat * (1 - HELD) * (half ? 0.46 : 0.54);
    at[1] += 0.5 * G * duration ** 2 * w * (1 - w);
    return at;
  };
  const hold = (t: number): [number, number] => {
    const { b, u } = now(t), press = u < HELD ? 1 - soft((u - HELD * 0.75) / (HELD * 0.25)) : 0, take = u > 0.9 ? soft((u - 0.9) / 0.1) : 0;
    return (['left', 'right'] as const).map((s) => Math.max(b.from === s ? press : 0, b.to === s ? take : 0)) as [number, number];
  };
  const hand = (s: Side, t: number): Arm => {
    const k = s === 'left' ? 1 : -1, { b, u } = now(t), at = ball(t), free = Math.max(0, (u - HELD) / (1 - HELD)), guard: V = [k * 0.42, d.guard ?? 0.68, 0.28];
    // The hand goes with the ball, follows it down a little, and then waits where the ball comes next. The other hand is ready beside it.
    let c: V = guard;
    if (b.from === s) c = u < HELD ? at : add(mix(b.go, b.to === s ? b.take : guard, soft(free)), DOWN, 0.07 * Math.sin(Math.PI * Math.min(1, free * 1.7)));
    else if (b.to === s) c = mix(guard, b.take, soft((u - 0.15) / 0.8));
    const behind = c[2] < -0.12 ? soft((-0.12 - c[2]) / 0.15) : 0;
    // On top of the ball, a little to the outside. Behind the back the hand lies on the back of the ball and brings it round.
    const palm = unit([-k * (0.28 + 0.2 * behind), -1 + 0.55 * behind, 0.1 + 0.75 * behind]), fingers = unit([-k * (0.25 + 0.7 * behind), -0.2, 1 - 0.95 * behind]);
    const flat = unit(add(fingers, palm, -(fingers[0] * palm[0] + fingers[1] * palm[1] + fingers[2] * palm[2])));
    return { wrist: add(add(c, palm, -(BALL + 0.018 * z.S)), flat, -0.095 * z.S), elbow: [k * (0.75 + 0.3 * behind), 0.05, -1 + 0.3 * behind], fingers: flat, palm };
  };
  return {
    long, ball: (t) => ({ at: ball(t), size: 1 }), hold,
    pose: (t) => {
      const { b, u } = now(t), beat = Math.sin(((u + 0.1) % 1) * 2 * Math.PI), sway = switches ? 0.05 * ((b.from === 'left' ? 1 : -1) * (1 - soft(u)) + (b.to === 'left' ? 1 : -1) * soft(u)) : -0.02;
      const mid: V2 = [(d.feet[0][0] + d.feet[1][0]) / 2, (d.feet[0][1] + d.feet[1][1]) / 2], hips: V = [mid[0] + sway, z.ankle + legHeight(z, d.knee + 2.5 * beat, Math.hypot((d.feet[0][0] - d.feet[1][0]) / 2 - z.hip, (d.feet[0][1] - d.feet[1][1]) / 2, 0.14)), mid[1] - 0.14];
      // Transfer weight through the knees first. The chest follows the hips
      // with a small delay, while the off hand stays up to protect the ball.
      const follow = now(t - 0.055);
      const trailing = (follow.b.from === 'left' ? 1 : -1) * (1 - soft(follow.u))
        + (follow.b.to === 'left' ? 1 : -1) * soft(follow.u);
      const up = unit(add(leaning(d.lean - 1.3 * beat), [1, 0, 0], sway * 0.6));
      const twist = switches ? trailing * 8 : 6 + 2 * beat;
      return body(t, { hips, up, chestLeft: turned(-twist), legs: [foot(z, d.feet[0][0], d.feet[0][1], 16), foot(z, d.feet[1][0], d.feet[1][1], -16)], face: unit([0, -0.06, 1]), arms: [hand('left', t), hand('right', t)] });
    },
  };
}


// Movements that only built paths use (form/build/drills.ts).
const joint = (f: PoseFrame, i: number): V => [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]];
/** Where a ball is that both hands hold. */
const inHands = (f: PoseFrame): V => mix(mix(joint(f, 15), joint(f, 19), 0.95), mix(joint(f, 16), joint(f, 20), 0.95), 0.5);
/** A ball that flies in, is held from `take` to `give`, and flies off. Times in seconds, places as seen from the hands. */
function played(d: Demo, o: { take: number; give: number; from: V; to: V; size: number; last?: number }): Demo {
  const IN = 0.42, OUT = o.last ?? 0.5, held = (t: number) => (o.take <= o.give ? t >= o.take && t <= o.give : t >= o.take || t <= o.give);
  const arc = (u: number, high: number): V => [0, 4 * high * u * (1 - u), 0], since = (t: number, at: number) => (((t - at) % d.long) + d.long) % d.long;
  return {
    ...d, hold: (t) => (held(t) ? [1, 1] : [0, 0]),
    ball: (t) => {
      if (held(t)) return { at: inHands(d.pose(t)), size: o.size };
      const gone = since(t, o.give) / OUT, left = since(o.take, t) / IN;
      if (left < 1) { const h = inHands(d.pose(o.take)); return { at: add(add(h, o.from, left), arc(left, 0.12)), size: o.size }; }
      if (gone < 1) { const h = inHands(d.pose(o.give)); return { at: add(add(h, o.to, gone), arc(gone, 0.15)), size: o.size }; }
      return null;
    },
  };
}
/** The right leg leaves the floor by `u` and goes to this thigh and knee. */
const lifted = (u: number, hips: V, thigh: number, knee: number, point = 0.35): Leg => {
  const down = foot(z, -0.1, 0, -5), air = freeLeg(add(hips, [-1, 0, 0], z.hip), thigh, knee, point);
  return { ankle: mix(down.ankle, air.ankle, u), toes: unit(mix(down.toes, air.toes, u)), top: unit(mix(down.top, air.top, u)), knee: AHEAD };
};
/** On the left foot, the right leg free. */
function onLeft(u: number, thigh: number, knee: number, lean: number, more: Partial<Shape> = {}): Shape {
  const hips: V = [lerp(0, 0.03, u), z.ankle + legHeight(z, 170, 0.03), 0];
  return { hips, up: leaning(lean), legs: [foot(z, 0.09, 0, 6), lifted(u, hips, thigh, knee)], ...more };
}
type Aim = { raise: number; out: number; elbow: number; fold?: V; palm?: V };
const arm = (s: 1 | -1, up: V, a: Aim) => reach(z, s, up, [1, 0, 0], a), two = (up: V, make: (s: 1 | -1) => Aim) => both((s) => arm(s, up, make(s)));
const GUARD = (s: 1 | -1): Aim => ({ raise: 34, out: 22, elbow: 52, fold: unit([-s * 0.25, 1, 0.45]), palm: [-s, 0, 0] });
const still = (pose: (t: number) => Shape, long = 6): Demo => ({ long, pose: (t) => body(t, pose(t)) });
const BALLS = { football: 0.95, base: 0.33, volley: 0.88, basket: 1 };

const BUILT: Record<string, Demo> = {
  catch: played(rep(0.45, 0.3, 0.55, 0.6, (u) => { const up = leaning(lerp(12, 7, u)); return { ...stand(lerp(142, 134, u), 0.07, 0.2, lerp(12, 7, u)), arms: two(up, (s) => ({ raise: lerp(78, 26, u), out: lerp(4, 16, u), elbow: lerp(154, 56, u), fold: unit([-s * 0.28, 0.9, 0.55]), palm: [-s * 0.6, 0.2, -0.75] })) }; }), { take: 0.42, give: 1.5, from: [0, 0.35, 3.4], to: [0, -0.2, 2.6], size: 0.75 }),
  highcatch: played(rep(0.45, 0.42, 0.35, 0.7, (u) => ({ ...stand(lerp(150, 172, u), lerp(0.06, 0, u), 0.17, 4), shrug: u, face: unit([0, lerp(0.15, 0.7, u), 1]), arms: two(leaning(4), (s) => ({ raise: lerp(38, 156, u), out: lerp(16, 8, u), elbow: lerp(98, 160, u), fold: UP, palm: [-s * 0.5, 0, 0.8] })) })), { take: 0.86, give: 1.75, from: [0, 1.0, 3.0], to: [0, -0.5, 2.4], size: 0.75 }),
  scoop: rep(0.45, 0.6, 0.3, 0.75, (u) => { const l = lerp(14, 58, u), up = leaning(l), s0 = stand(lerp(164, 84, u), lerp(0.04, 0.3, u), 0.36, l, {}, 16); return { ...s0, up, face: unit([0, lerp(-0.1, -0.7, u), 1]), arms: both((s) => (sh: V): Arm => ({ wrist: mix(add(sh, [s * 0.04, -0.42, 0.24]), [s * 0.1, 0.24, s0.hips[2] + 0.62], u), elbow: [s, -0.1, -0.6], fingers: unit([0, -0.75, 0.65]), palm: unit([-s * 0.35, 0.3, 0.9]) })) }; }),
  ready: still((t) => { const l = 27, up = leaning(l); return { ...stand(121 + breathe(t) * 200, 0.2, 0.34, l, {}, 14), up, face: unit([0, 0.02, 1]), arms: two(up, (s) => ({ raise: 44, out: 24, elbow: 96, fold: unit([-s * 0.2, 0.5, 1]), palm: [-s, 0, 0.2] })) }; }),
  hitup: rep(0.4, 0.34, 0.14, 0.95, (u) => { const up = leaning(lerp(-6, 9, u)); return { ...stand(lerp(150, 171, u), lerp(-0.02, 0.04, u), 0.18, 0), up, shrug: lerp(0.3, 1, u), face: unit([0, lerp(0.6, 0.35, u), 1]), chestLeft: turned(lerp(-34, 12, u)), arms: [arm(1, up, { raise: lerp(62, 34, u), out: 20, elbow: 120, fold: unit([0, 0.4, 1]) }), arm(-1, up, { raise: lerp(104, 166, u), out: lerp(78, 24, u), elbow: lerp(66, 172, u), fold: unit([0, 1, -0.35]), palm: AHEAD })] }; }),
  row: rep(0.4, 0.85, 0.25, 1.05, (u) => { const up = leaning(44); return { ...stand(148, 0.17, 0.15, 44), up, face: unit([0, -0.35, 1]), arms: two(up, (s) => ({ raise: lerp(42, 38, u), out: lerp(4, 168, soft(u)), elbow: lerp(168, 74, u), fold: unit([0, -0.15, 1]), palm: [-s, 0, 0] })) }; }, { props: ['dumbbells'] }),
  punchout: rep(0.3, 0.26, 0.08, 0.42, (u) => { const up = leaning(7); return { ...stand(152, 0.04, 0.2, 7), up, chestLeft: turned(lerp(-14, 26, u)), face: AHEAD, arms: [arm(1, up, GUARD(1)), arm(-1, up, { raise: lerp(34, 88, u), out: lerp(22, 2, u), elbow: lerp(52, 172, u), fold: unit([0.25, 1, 0.45]), palm: u > 0.5 ? DOWN : [1, 0, 0] })] }; }),
  frontkick: rep(0.4, 0.42, 0.12, 0.6, (u) => { const l = lerp(2, -14, u); return onLeft(soft(Math.min(1, u * 3)), lerp(0, 82, u), 172 - 62 * Math.sin(Math.PI * Math.min(1, u)) ** 1.2, l, { arms: two(leaning(l), GUARD) }); }),
  strike: rep(0.45, 0.34, 0.1, 0.65, (u) => { const l = lerp(4, 9, u); return onLeft(soft(Math.min(1, u * 3)), lerp(0, 56, u), 172 - 34 * Math.sin(Math.PI * u), l, { chestLeft: turned(lerp(0, -12, u)), arms: [arm(1, leaning(l), { raise: lerp(14, 66, u), out: 50, elbow: 156 }), arm(-1, leaning(l), { raise: lerp(12, 38, u), out: lerp(80, 170, u), elbow: 158 })] }); }),
  heelback: rep(0.3, 0.3, 0.06, 0.36, (u) => onLeft(soft(Math.min(1, u * 3)), lerp(0, 4, u), lerp(172, 62, u), 5, { arms: [arm(1, leaning(5), { raise: lerp(8, 38, u), out: 4, elbow: 92, fold: [0, 0.4, 1] }), arm(-1, leaning(5), { raise: lerp(8, 30, u), out: 176, elbow: 96, fold: [0, -0.3, 1] })] })),
  kneedrive: rep(0.32, 0.32, 0.12, 0.42, (u) => onLeft(soft(Math.min(1, u * 3)), lerp(0, 88, u), lerp(172, 78, u), lerp(4, 9, u), { arms: [arm(1, leaning(7), { raise: lerp(12, 48, u), out: 4, elbow: 88, fold: [0, 0.6, 1] }), arm(-1, leaning(7), { raise: lerp(12, 44, u), out: 176, elbow: 92, fold: [0, -0.3, 1] })] })),
  sidelunge: { long: 3.4, pose: (t) => {
    // Feet wide the whole time, the weight goes over the right foot and back.
    const u = there(t, 0.4, 1.2, 0.25, 1.1), wide = 0.46, x = -lerp(0, 0.34, u), l = lerp(4, 30, u), h = z.ankle + legHeight(z, lerp(160, 90, u), Math.hypot(Math.abs(-wide - x + z.hip), lerp(0.02, 0.2, u)));
    return body(t, { hips: [x, h, -lerp(0.02, 0.2, u)], up: leaning(l), legs: [foot(z, wide, 0, 10), foot(z, -wide, 0, -14)], arms: two(leaning(l), (s) => ({ raise: lerp(24, 74, u), out: 6, elbow: 84, fold: unit([-s * 0.5, 0.7, 0.6]), palm: [-s, 0, 0] })) });
  } },
  stork: still((t) => { const hips: V = [0.03, z.ankle + legHeight(z, 172, 0.03) + breathe(t), 0]; return { hips, up: leaning(2), legs: [foot(z, 0.05, 0, 5), freeLeg(add(hips, [-1, 0, 0], z.hip), 84, 84, 0.6)], arms: two(leaning(2), () => ({ raise: 82, out: 84, elbow: 168 })) }; }),
  armsup: still((t) => ({ ...stand(172, 0, 0.11, 0), shrug: 1, hips: [0, z.ankle + legHeight(z, 172, 0.02) + breathe(t) * 0.5, 0], arms: two(leaning(0), (s) => ({ raise: 174, out: 80, elbow: 172, fold: UP, palm: [-s, 0, 0] })) })),
  lungehold: still((t) => { const at = 0.34, h = z.ankle + legHeight(z, 98, 0.4) + breathe(t) * 0.6; return { hips: [0, h, at], up: leaning(2), legs: [foot(z, 0.1, at + 0.4, 4), foot(z, -0.12, at - 0.68, -6, 46, 0, [0, -0.25, 1])], shrug: 0.8, arms: two(leaning(2), (s) => ({ raise: 168, out: 60, elbow: 168, fold: UP, palm: [-s, 0, 0] })) }; }),
  boat: still((t) => {
    const back = 44, hips: V = [0, LAY + 0.01, 0], up: V = [0, Math.cos(rad(back)), -Math.sin(rad(back))], d: V = [0, Math.sin(rad(42 + breathe(t) * 200)), Math.cos(rad(42 + breathe(t) * 200))];
    return { hips, up, face: unit([0, 0.25, 1]), legs: both((s) => ({ ankle: add([s * 0.075, LAY + 0.01, 0], d, (z.thigh + z.shin) * 0.985), toes: unit(add([0, 1, 0], d, 0.45)), top: unit(add([0, 0, -1], d, 0.4)), knee: [0, 1, -0.2] })), arms: both((s) => (sh: V): Arm => ({ wrist: add(sh, [s * 0.02, -0.04, 1], (z.upper + z.fore) * 0.97), elbow: [s, -0.3, 0], fingers: AHEAD, palm: [-s, 0, 0] })) };
  }),
  plie: rep(0.4, 1.25, 0.25, 1.15, (u) => ({ ...stand(lerp(174, 112, u), 0.01, 0.17, 1, {}, 46), arms: two(leaning(1), (s) => ({ raise: lerp(34, 62, u), out: lerp(30, 56, u), elbow: 146, fold: unit([-s * 0.7, 0, 0.7]), palm: [-s, 0, 0] })) })),
  armwheel: { long: 2.4, pose: (t) => {
    const up = leaning(26), wheel = (k: number): Aim => { const p = ((t / 2.4 + k) % 1) * 360, front = p < 180; return { raise: front ? p : 360 - p, out: front ? 172 : 6, elbow: 158, fold: front ? UP : AHEAD }; };
    // Back and up behind the body, over the top, and down through the water in front.
    return body(t, { ...stand(158, 0.1, 0.17, 26), up, face: unit([0, -0.35, 1]), chestLeft: turned(14 * Math.sin((t / 2.4) * 2 * Math.PI)), arms: [arm(1, up, { ...wheel(0), out: wheel(0).out === 172 ? 120 : 30, fold: [1, 0, 0] }), arm(-1, up, { ...wheel(0.5), out: wheel(0.5).out === 172 ? 120 : 30, fold: [-1, 0, 0] })] });
  } },
  chestpass: played(rep(0.42, 0.3, 0.22, 0.75, (u) => { const up = leaning(lerp(6, 14, u)); return { ...stand(lerp(142, 158, u), lerp(0.06, 0.0, u), 0.2, lerp(6, 14, u)), arms: two(up, (s) => ({ raise: lerp(34, 84, u), out: lerp(26, 6, u), elbow: lerp(54, 168, u), fold: unit([-s * 0.22, 0.75, 0.8]), palm: [-s * 0.7, 0, 0.7] })) }; }), { take: 1.6, give: 0.7, from: [0, 0.1, 2.6], to: [0, -0.1, 3.4], size: BALLS.basket }),
  overheadpush: played(rep(0.42, 0.34, 0.25, 0.8, (u) => ({ ...stand(lerp(138, 172, u), lerp(0.07, 0, u), 0.19, 2), shrug: 1, face: unit([0, 0.7, 1]), arms: two(leaning(2), (s) => ({ raise: lerp(120, 160, u), out: lerp(34, 14, u), elbow: lerp(66, 168, u), fold: unit([-s * 0.15, 1, 0.1]), palm: [-s * 0.4, 0.8, 0.5] })) })), { take: 0.36, give: 0.72, from: [0, 1.1, 1.6], to: [0, 1.0, 2.2], size: BALLS.volley }),
  forearmpass: rep(0.42, 0.5, 0.14, 0.62, (u) => { const l = lerp(16, 26, u), up = leaning(l); return { ...stand(lerp(164, 112, u), lerp(0.05, 0.22, u), 0.27, l, {}, 12), up, face: unit([0, 0.12, 1]), arms: two(up, (s) => ({ raise: lerp(40, 62, u), out: -20, elbow: 170, palm: [s * 0.3, 1, 0] })) }; }),
  golfturn: rep(0.45, 1.1, 0.22, 0.95, (u) => {
    const up = leaning(24), a = 62 * u;
    return { ...stand(156, 0.13, 0.26, 24), up, face: unit([0, -0.55, 1]), chestLeft: turned(a), arms: both((s) => (sh: V): Arm => ({ wrist: mix([s * -0.02, sh[1] - 0.49, 0.3], [-0.46, sh[1] + 0.15, 0.12], u), elbow: s === 1 ? [0.2, -0.6, 0.5] : [-0.45, -1, -0.3], fingers: unit(mix([0, -1, 0.35], [-0.5, 0.85, 0], u)), palm: [-s, 0, 0.1] })) };
  }),
  batswing: rep(0.5, 0.34, 0.14, 0.9, (u) => { const up = leaning(12), l = lerp(140, 146, u); return { ...stand(l, 0.08, 0.3, 12), up, face: AHEAD, chestLeft: turned(lerp(-22, 14, u)), arms: two(up, (s) => ({ raise: lerp(56, 76, u), out: lerp(20, 2, u), elbow: lerp(70, 164, u), fold: unit([-s * 0.5 - 0.3, 0.75, 0.2]), palm: [-s, 0, 0] })) }; }),
  forehand: rep(0.5, 0.4, 0.16, 0.95, (u) => { const up = leaning(8); return { ...stand(lerp(136, 150, u), 0.07, 0.24, 8), up, face: AHEAD, chestLeft: turned(lerp(-38, 30, u)), arms: [arm(1, up, { raise: 34, out: 40, elbow: 112, fold: unit([-0.6, 0.6, 0.7]) }), arm(-1, up, { raise: lerp(20, 116, u), out: lerp(110, -26, u), elbow: lerp(150, 106, u), fold: unit([0.7, 0.5, 0.4]), palm: AHEAD })] }; }),
  underhand: rep(0.5, 0.42, 0.18, 0.85, (u) => { const l = lerp(20, 28, u), up = leaning(l); return { ...stand(lerp(150, 128, u), lerp(0.08, 0.2, u), 0.16, l), up, face: AHEAD, arms: [arm(1, up, { raise: 34, out: 80, elbow: 150 }), arm(-1, up, { raise: lerp(6, 92, u), out: 4, elbow: 170, palm: UP })] }; }),
  toetouch: rep(0.45, 1.5, 0.35, 1.4, (u) => { const l = lerp(2, 112, u), up = leaning(l), s0 = stand(lerp(173, 164, u), lerp(0, 0.17, u), 0.12, l, {}, 5); return { ...s0, up, face: unit(mix(AHEAD, [0, -0.8, 0.1], u)), arms: both((s) => (sh: V): Arm => ({ wrist: mix(add(sh, [s * 0.05, -0.5, 0.05]), [s * 0.13, 0.22, 0.2], soft(u)), elbow: [s, 0, 0.3], fingers: unit([0, -1, 0.3]), palm: [-s, 0, 0] })) }; }),
  drawbow: rep(0.5, 0.95, 0.4, 0.9, (u) => ({ ...stand(170, 0, 0.2, 0), shrug: 0.2, face: unit([1, 0.03, 0.12]), arms: [arm(1, leaning(0), { raise: 88, out: 88, elbow: 172, palm: DOWN }), (sh: V): Arm => ({ wrist: mix([sh[0] + 0.52, sh[1] - 0.02, 0.13], [sh[0] + 0.17, sh[1] + 0.09, 0.15], u), elbow: [-0.9, lerp(-0.1, 0.12, u), lerp(0.7, 0.1, u)], fingers: [1, 0, 0], palm: [0, -0.2, -1] })] })),
};

export const DEMOS: Record<string, Demo> = {
  broadjump: leap({ deep: 86, vy: 2.15, vz: 2.75, tilt: 36, land: { knee: 118, lean: 34, feet: 0.42 }, deepest: 82 }), highjump: leap({ deep: 92, vy: 2.95, vz: 0, tilt: 0, land: { knee: 158, lean: 12, feet: 0.02 }, deepest: 104 }),
  throw: throwing,
  squat: rep(0.4, 1.4, 0.2, 1.1, (u) => { const up = leaning(lerp(4, 38, u)); return { ...stand(lerp(172, 84, u), lerp(0.0, 0.25, u), 0.18, lerp(4, 38, u), {}, 14), up, arms: both((s) => reach(z, s, up, [1, 0, 0], { raise: lerp(8, 122, u), out: lerp(50, 8, u), elbow: 168 })) }; }),
  lunge: { long: 3.7, pose: (t) => {
    // A long step ahead, down until both knees are bent, and the front foot pushes back.
    const go = there(t, 0.3, 0.6, 1.35, 0.65), deep = there(t, 0.75, 0.85, 0.2, 0.75), air = 0.1 * Math.sin(Math.PI * go) * (go < 1 ? 1 : 0), up = leaning(lerp(2, 6, deep));
    const front = foot(z, 0.1, 0.84 * go, 3, 0, air), at = 0.42 * go, back = foot(z, -0.1, 0, -2, lerp(0, 34, go) + 22 * deep, 0, [0, -0.4 * go, 1]);
    const straight = z.ankle + Math.min(legHeight(z, 171, 0.84 * go - at), legHeight(z, 171, at) + (back.ankle[1] - z.ankle)), low = z.ankle + legHeight(z, 90, 0.42), h = lerp(straight, low, deep);
    return body(t, { hips: [0, h, at], up, legs: [front, back], arms: both((s) => ({ wrist: [s * 0.21, h + 0.08, at + 0.05], elbow: [s, 0, -0.4], fingers: [-s * 0.6, -0.4, 0.7], palm: [-s, 0, -0.2] })) });
  } },
  hinge: rep(0.4, 1.4, 0.2, 1.1, (u) => { const up = leaning(lerp(4, 72, u)); return { ...stand(lerp(170, 156, u), lerp(0.0, 0.25, u), 0.14, lerp(4, 72, u), {}, 6), up, face: unit([0, lerp(0, -0.5, u), 1]), arms: both((s) => ({ wrist: [s * 0.17, z.ankle + lerp(0.66, 0.3, u), lerp(0.06, 0.13, u)], elbow: [s, 0, -0.5], fingers: DOWN, palm: [-s * 0.3, 0, -1] })) }; }),
  pushup: rep(0.35, 1.2, 0.15, 0.9, (u) => facedown(lerp(0.575, 0.37, u) * z.S, 0.25, 0.38 * LONG - 0.02)),
  plank: { long: 6, pose: (t) => { const high = z.upper + 0.055, s = facedown(high + breathe(t), 0.17, 0); const at = plankLine(high).shoulder[2] - 0.01; return body(t, { ...s, arms: both((k) => ({ wrist: [k * 0.15, 0.05, at + z.fore * 0.98], elbow: [k * 0.05, -1, -0.02], fingers: [0, 0, 1], palm: [-k * 0.6, -0.8, 0] })), face: unit([0, -0.9, 0.45]) }); } },
  sideplank: { long: 6, pose: (t) => {
    // On the right forearm. The chest looks at +z, the head points to -x.
    const high = z.upper + 0.06, line: V = unit([-1, (high - 0.13 + z.shoulder) / LONG, 0]), ankle: V = [0.62 * LONG, 0.1, 0], left: V = unit([line[1], -line[0], 0]), hips = add(add(ankle, line, z.thigh + z.shin), left, 0.02 + breathe(t));
    const on = (s: 1 | -1): Leg => ({ ankle: add(ankle, left, s * 0.045 + 0.02), toes: [0.12, -0.1, 1], top: unit([-1, 0.1, 0.1]), knee: AHEAD }), sh = add(add(hips, line, z.trunk), left, -z.shoulder);
    return body(t, { hips, up: line, left, legs: [on(1), on(-1)], face: unit([0, 0.05, 1]), arms: [reach(z, 1, line, left, { raise: 20, out: 30, elbow: 118, fold: unit(add(line, [0, 0, 1], -0.4)) }), { wrist: [sh[0] + 0.02, 0.05, z.fore], elbow: DOWN, fingers: AHEAD, palm: DOWN }] });
  } },
  curlup: rep(0.4, 0.9, 0.25, 1.1, (u) => onBack(lerp(3, 31, u), 0, 48, { arms: both((s) => (sh: V): Arm => ({ wrist: add(sh, [s * -0.02, lerp(0.05, 0.02, u), lerp(0.47, 0.49, u) * z.S]), elbow: [s, -0.6, 0], fingers: [0, 0.1, 1], palm: DOWN })) })),
  situp: rep(0.4, 1.1, 0.2, 1.2, (u) => { const up = lerp(3, 66, u); return onBack(up, 0, 48, { arms: both((s) => (sh: V): Arm => ({ wrist: add(add(sh, [-s * 0.2, 0, 0]), unit([0, Math.cos(rad(up)), Math.sin(rad(up))]), 0.17), elbow: [s * 0.8, -Math.cos(rad(up)) * 0.2, 0.6], fingers: unit([-s, 0.2, 0]), palm: unit([0, -Math.cos(rad(up)), -Math.sin(rad(up))]) })) }); }),
  glutebridge: rep(0.4, 1.1, 0.35, 1.8, (u) => {
    // The shoulders stay on the floor and the hips come up.
    const lift = lerp(0, 0.27, u), slope = Math.asin(lift / z.trunk), s = onBack(-slope * (180 / Math.PI), lift, 50);
    return { ...s, hips: [0, LAY + lift, z.trunk * (Math.cos(slope) - 1)], arms: both((k) => ({ wrist: [k * 0.26, 0.04, -0.02], elbow: [k, 0, 0], fingers: AHEAD, palm: DOWN })), face: unit([0, 1, 0.2]) };
  }),
  legraise: rep(0.4, 1.1, 0.2, 1.3, (u) => { const a = lerp(4, 84, u), hips: V = [0, LAY, 0], d: V = [0, Math.sin(rad(a)), Math.cos(rad(a))]; return { hips, up: [0, 0.01, -1], face: unit([0, 1, 0.12]), arms: both((k) => ({ wrist: [k * 0.27, 0.04, 0.02], elbow: [k, 0, 0], fingers: AHEAD, palm: DOWN })), legs: both((s) => ({ ankle: add([s * 0.075, LAY, 0], d, (z.thigh + z.shin) * 0.996), toes: unit(add([0, 1, 0], d, 0.5)), top: unit(add(UP, d, -0.6)), knee: unit([0, Math.cos(rad(a)), -Math.sin(rad(a))]) })) }; }),
  wallsit: { long: 6, props: ['wall'], pose: (t) => { const back = z.thigh; return body(t, { hips: [0, z.ankle + z.shin + 0.01 + breathe(t), WALL + 0.15], up: leaning(-2), legs: both((s) => foot(z, s * 0.13, WALL + 0.15 + back * 0.985, s * 5)), arms: both((s) => ({ wrist: [s * 0.2, z.ankle + z.shin + 0.1, WALL + 0.15 + back * 0.72], elbow: [s, 0, -0.6], fingers: AHEAD, palm: DOWN })) }); } },
  pullup: rep(0.45, 1.0, 0.25, 1.3, (u) => hanging(lerp(171, 52, u), lerp(4, 16, u), lerp(168, 130, u)), { props: ['bar'] }),
  deadhang: { long: 6, props: ['bar'], pose: (t) => body(t, hanging(174, 4 + breathe(t) * 200, 168, breathe(t) * 120)) },
  hangingraise: rep(0.45, 1.0, 0.25, 1.3, (u) => hanging(173, lerp(4, 92, u), lerp(172, 168, u), lerp(0, -7, u)), { props: ['bar'] }),
  dip: rep(0.4, 1.1, 0.15, 1.0, (u) => {
    const arm = armLength(z, lerp(172, 86, u)), off = 0.29 - z.shoulder, up = leaning(lerp(6, 20, u)), shoulder = RAILS + 0.05 + Math.sqrt(arm ** 2 - off ** 2) * 0.985, hips = add([0, shoulder, lerp(0.02, 0.1, u)], up, -z.trunk);
    return { hips, up, legs: both((s) => freeLeg(add(hips, [s, 0, 0], z.hip), lerp(4, 12, u), 96, 0.9)), arms: both((s) => ({ wrist: [s * 0.29, RAILS + 0.05, 0.02], elbow: [s * 0.25, 0.1, -1], fingers: unit([0, -0.35, 1]), palm: unit([0, -1, -0.35]) })) };
  }, { props: ['rails'] }),
  bicepscurl: rep(0.4, 0.95, 0.2, 1.2, (u) => ({ ...stand(170, 0.0, 0.13, 2), arms: both((s) => reach(z, s, leaning(2), [1, 0, 0], { raise: lerp(5, 16, u), out: 12, elbow: lerp(168, 42, u), fold: [s * 0.08, 0, 1], palm: [0, lerp(0, 1, u), 1 - u] })) }), { props: ['dumbbells'] }),
  shoulderpress: rep(0.4, 1.0, 0.25, 1.1, (u) => ({ ...stand(170, 0.0, 0.16, 1), shrug: lerp(0.1, 1, u), arms: both((s) => reach(z, s, leaning(1), [1, 0, 0], { raise: lerp(52, 166, u), out: lerp(72, 82, u), elbow: lerp(58, 170, u), fold: UP, palm: AHEAD })) }), { props: ['dumbbells'] }),
  lateralraise: rep(0.4, 1.0, 0.25, 1.2, (u) => ({ ...stand(170, 0.0, 0.14, 2), shrug: 0.2 * u, arms: both((s) => reach(z, s, leaning(2), [1, 0, 0], { raise: lerp(8, 89, u), out: 84, elbow: 164, fold: AHEAD, palm: DOWN })) }), { props: ['dumbbells'] }),
  jumpingjack: { long: 1.1, pose: (t) => {
    // Feet only move apart or together while airborne. Load the knees
    // during contact, then spring into the next jump.
    const half = 0.55, flight = 0.255, local = t % half;
    const inAir = Math.min(1, local / flight), bend = Math.max(0, (local - flight) / (half - flight));
    const air = 0.5 * G * flight ** 2 * inAir * (1 - inAir);
    const apart = t < half ? soft(inAir) : 1 - soft(inAir);
    const u = (1 - Math.cos((t / 1.1) * 2 * Math.PI)) / 2;
    const wide = lerp(0.1, 0.44, apart), knee = 169 - 18 * Math.sin(bend * Math.PI) ** 2;
    return body(t, { hips: [0, z.ankle + air + legHeight(z, knee, Math.abs(wide - z.hip)), -0.01], up: leaning(3), shrug: u, legs: both((s) => foot(z, s * wide, 0, s * lerp(4, 22, apart), 4 + air * 250, air)), arms: both((s) => reach(z, s, leaning(3), [1, 0, 0], { raise: lerp(12, 164, u), out: 86, elbow: 162, fold: UP, palm: [0, 0, 1] })) });
  } },
  climber: { long: 1.0, pose: (t) => {
    const p = facedown(0.575 * z.S, 0.2, 0.38 * LONG - 0.04), { ankle, line } = plankLine(0.575 * z.S), u = t / 1.0, hips = p.hips;
    return body(t, { ...p, face: unit([0, -0.6, 0.8]), legs: both((s) => {
      const drive = soft(wave(s === 1 ? u : u + 0.5)), still = onToes(ankle, line, s * 0.09), knee = add(add(hips, [s * 0.1, 0, 0]), unit([0, -0.62, 0.78]), z.thigh), tucked: V = [s * 0.1, 0.17, knee[2] - 0.3];
      return { ...still, ankle: mix(still.ankle, tucked, drive), knee: unit(mix(DOWN, [0, -0.35, 1], drive)) };
    }) });
  } },
  running: { long: 0.72, pose: (t) => {
    const u = t / 0.72, bounce = 0.035 * Math.abs(Math.sin(u * 2 * Math.PI)), hips: V = [0, z.ankle + legHeight(z, 158, 0.03) + bounce, 0], up = leaning(7);
    return body(t, {
      hips, up, chestLeft: turned(7 * Math.sin(u * 2 * Math.PI)),
      legs: both((s) => {
        const p = s === 1 ? u : u + 0.5, lift = soft(wave(p)), down = foot(z, s * 0.07, lerp(0.05, -0.16, wave(p + 0.5)), s * 3, 26 * wave(p + 0.5)), air = freeLeg(add(hips, [s, 0, 0], z.hip), lerp(8, 74, lift), lerp(150, 78, lift), 0.35);
        return { ankle: mix(down.ankle, air.ankle, lift), toes: unit(mix(down.toes, air.toes, lift)), top: unit(mix(down.top, air.top, lift)), knee: AHEAD };
      }),
      arms: both((s) => reach(z, s, up, [1, 0, 0], { raise: 34 * Math.abs(Math.sin(u * 2 * Math.PI)) + 2, out: (s === 1 ? 1 : -1) * Math.sin(u * 2 * Math.PI) > 0 ? 188 : 6, elbow: 88, fold: unit([0, 0.35, 1]), palm: [-s, 0, 0] })),
    });
  } },
  ...Object.fromEntries(DRILL_IDS.map((id) => [id, drill(DRILLS[id])])), ...BUILT,
};
/** The dribbling drills in the wrong speed are still the same drill. `beat` is seconds per dribble. */
export const quicker = (id: string, share: number): Demo => drill({ ...DRILLS[id], beat: DRILLS[id].beat * share });

/** Several rounds as a film. With `aside` the camera stands beside the body, otherwise in front of it. */
export function filmOf(d: Demo, rounds: number, aside = false, fps = 60): PoseFrame[] {
  const out: PoseFrame[] = [], step = 1 / fps, to = d.long * rounds;
  for (let t = 0; t < to; t += step) {
    const f = d.pose(t % d.long), joints = [...f.joints];
    if (aside) for (let i = 0; i < 99; i += 3) { joints[i] = f.joints[i + 2]; joints[i + 2] = -f.joints[i]; }
    out.push({ joints, footHeight: f.footHeight, t: t * 1000 });
  }
  return out;
}
export type { Sizes };
