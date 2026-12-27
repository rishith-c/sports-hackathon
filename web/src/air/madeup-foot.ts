import { HeadReader, type AirSample } from '../head';

/** A made-up broad jump as an AirPod on the foot would feel it, for practice without AirPods and for the tests. Never shown as measured. */
export interface FootPlan {
  /** Toes at the line to heels at the landing, as with a tape measure. */
  distanceCm: number;
  airMs: number;
  /** Heel up to take-off. */
  pushMs: number;
  /** Furthest the foot tips in the air, in degrees from standing. */
  tucked: number;
  /** Toes up at the landing, in degrees. Below 0 the toes come first. */
  toesUp: number;
  /** A step after the landing. */
  step: boolean;
  /** How much the foot trembles after the landing, in degrees a second. */
  wobble: number;
  /** Heel to toe, in centimetres. */
  shoeCm: number;
  /** Degrees the AirPod tips forward in the crouch, while the heel is still down. 0 under the laces; at the ankle it leans with the shin. */
  shin: number;
}
export const GOOD_FOOT: FootPlan = { distanceCm: 180, airMs: 440, pushMs: 200, tucked: 85, toesUp: 20, step: false, wobble: 12, shoeCm: 28, shin: 0 };
export interface FootSet { rate?: number; seed?: number; /** Page clock of the first reading. */ from?: number; /** Most the sensor can feel along one axis, in g. Apple does not say. */ most?: number; /** Degrees the AirPod rocks in a loose sock. */ loose?: number; lost?: number }

type V = [number, number, number];
type Q = [number, number, number, number];
const G = 9.81, RAD = Math.PI / 180;
const times = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const back = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
const about = (axis: V, deg: number): Q => { const h = (deg * RAD) / 2, s = Math.sin(h); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)]; };
const turn = (q: Q, v: V): V => { const r = times(times(q, [...v, 0]), back(q)); return [r[0], r[1], r[2]]; };

/** Place, speed and acceleration at both ends, one smooth curve between them. Times in seconds. */
function curve(T: number, a: V, b: V) {
  const d = b[0] - a[0] - a[1] * T - (a[2] * T * T) / 2, v = b[1] - a[1] - a[2] * T, c = b[2] - a[2];
  const c3 = (10 * d - 4 * v * T + (c * T * T) / 2) / T ** 3, c4 = (-15 * d + 7 * v * T - c * T * T) / T ** 4, c5 = (6 * d - 3 * v * T + (c * T * T) / 2) / T ** 5;
  return (t: number) => a[0] + a[1] * t + (a[2] * t * t) / 2 + c3 * t ** 3 + c4 * t ** 4 + c5 * t ** 5;
}

export function madeUpFoot(plan: Partial<FootPlan> = {}, set: FootSet = {}): AirSample[] {
  const p = { ...GOOD_FOOT, ...plan }, { rate = 25, from = 0, most = 8, loose = 0, lost = 0.02 } = set;
  let s = ((set.seed ?? 1) * 48271 + 11) % 2147483647;
  const next = () => { s = (s * 48271) % 2147483647; return s / 2147483647; }, bell = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  for (let i = 0; i < 5; i++) next();

  // Seconds: heel up, take-off, landing, stopped, flat, step.
  const up = 1, off = up + p.pushMs / 1000, land = off + p.airMs / 1000, stop = 0.05, flat = land + 0.13, again = land + 0.45, STEP = 0.32, end = land + 2.2;
  const travel = (p.distanceCm + p.shoeCm) / 100, tipOff = 55, rateOff = (2 * tipOff) / (off - up);
  // The AirPod sits behind and above the ball of the foot, which stays down until take-off.
  const arm = (deg: number): [number, number] => { const a = deg * RAD; return [-0.14 * Math.cos(a) + 0.08 * Math.sin(a) + 0.14, 0.14 * Math.sin(a) + 0.08 * Math.cos(a)]; };
  const tipUp = (t: number) => tipOff * ((t - up) / (off - up)) ** 2, e = 0.001;
  const atOff = [arm(tipUp(off - 2 * e)), arm(tipUp(off - e)), arm(tipUp(off))], speed = [0, 1].map((k) => (atOff[2][k] - atOff[1][k]) / e), gain = [0, 1].map((k) => (atOff[2][k] - 2 * atOff[1][k] + atOff[0][k]) / e ** 2);
  const hitX = 2.2, hitZ = -1.8, T = land - off, high = 0.08 + 0.05 * Math.sin(Math.abs(p.toesUp) * RAD) + 0.03;
  const flyX = curve(T, [atOff[2][0], speed[0], gain[0]], [travel - (hitX * stop) / 2, hitX, 0]), flyZ = curve(T, [atOff[2][1], speed[1], gain[1]], [high, hitZ, 0]);
  const toTuck = curve(T * 0.45, [tipOff, rateOff, 0], [p.tucked, 0, 0]), toLand = curve(T * 0.55, [p.tucked, 0, 0], [-p.toesUp, 0, 0]);
  const settleX = curve(stop, [travel - (hitX * stop) / 2, hitX, 0], [travel, 0, 0]), settleZ = curve(flat - land, [high, hitZ, 0], [0.08, 0, 0]), roll = curve(flat - land, [-p.toesUp, 0, 0], [0, 0, 0]);
  const shake = next() * 6, heading = next() * 360, sway = p.wobble / 0.64 / (2 * Math.PI * 3);
  /** The crouch takes half a second, and the shin comes back until the take-off. */
  const crouch = (t: number) => { const u = Math.max(0, t < up ? (t - up + 0.5) / 0.5 : 1 - (t - up) / (off - up)); return p.shin * u * u * (3 - 2 * u); };
  const foot = (t: number) => { const f = path(t); return { ...f, tip: f.tip + crouch(t) }; };
  const path = (t: number): { x: number; z: number; tip: number } => {
    if (t < up) return { x: 0, z: 0.08, tip: 0 };
    if (t < off) { const tip = tipUp(t), [x, z] = arm(tip); return { x, z, tip }; }
    // Knees that come up lift the foot higher in the middle of the flight.
    if (t < land) { const u = (t - off) / T; return { x: flyX(t - off), z: flyZ(t - off) + 16 * 0.12 * u ** 2 * (1 - u) ** 2, tip: t - off < T * 0.45 ? toTuck(t - off) : toLand(t - off - T * 0.45) }; }
    const k = t - land, sag = k > 0.13 ? sway * Math.min(1, (k - 0.13) / 0.2) * Math.sin(2 * Math.PI * 3 * t + shake) : 0;
    const u = p.step ? Math.min(1, Math.max(0, (t - again) / STEP)) : 0, bump = 16 * u ** 2 * (1 - u) ** 2;
    return { x: (k < stop ? settleX(k) : travel) + 0.28 * (u * u * (3 - 2 * u)), z: (k < flat - land ? settleZ(k) : 0.08) + 0.07 * bump, tip: (k < flat - land ? roll(k) : 0) + sag + 30 * bump };
  };

  const a = [bell(), bell(), bell()], n = Math.hypot(...a), mount = about([a[0] / n, a[1] / n, a[2] / n], next() * 180), lean: V = [bell() * 1.2, bell() * 1.2, 0];
  const held = (t: number): Q => {
    const rock = loose * Math.sin(2 * Math.PI * 7 * t) * (t > up && t < land + 0.5 ? 1 : 0), drift = Math.min(1, Math.max(0, (t - up) / (land - up)));
    // Apple's own idea of "down" slips by a degree or so in a hard movement.
    return times(times(about([1, 0, 0], lean[0] * drift), about([0, 1, 0], lean[1] * drift)), times(times(about([0, 0, 1], heading), about([0, 1, 0], foot(t).tip + rock)), mount));
  };
  const real = (t: number): Q => times(times(about([0, 0, 1], heading), about([0, 1, 0], foot(t).tip + loose * Math.sin(2 * Math.PI * 7 * t) * (t > up && t < land + 0.5 ? 1 : 0))), mount);
  const reader = new HeadReader(), out: AirSample[] = [], o = (v: V) => ({ x: v[0], y: v[1], z: v[2] }), clip = (v: number) => Math.max(-most, Math.min(most, v));
  for (let i = 0, t = next() / rate; t < end; i++, t += 1 / rate) {
    if (next() < lost) continue;
    const h = 0.002, [x0, x1, x2] = [foot(t - h), foot(t), foot(t + h)], ahead = turn(about([0, 0, 1], heading), [1, 0, 0]);
    const ax = (x0.x - 2 * x1.x + x2.x) / h ** 2 / G, az = (x0.z - 2 * x1.z + x2.z) / h ** 2 / G, room: V = [ahead[0] * ax, ahead[1] * ax, az];
    const q = held(t), r = real(t), down = turn(back(q), [0, 0, -1]);
    // What the sensor feels, clipped, and then Apple takes its own gravity out. Apple's sign is against the real movement.
    const felt = turn(back(r), [-room[0], -room[1], -room[2] - 1]).map((v) => clip(v + bell() * 0.02)) as V, push = felt.map((v, k) => v - down[k]) as V;
    const w = times(back(real(t - h)), real(t + h)), spin = [w[0], w[1], w[2]].map((v) => ((w[3] < 0 ? -v : v) * 2) / (2 * h) + bell() * 0.02) as V;
    const got = reader.read(JSON.stringify({ type: 'motion', timestamp: 100 + t, sensorLocation: 'right', gravity: o(down), userAcceleration: o(push), rotationRate: o(spin), quaternion: { x: q[0], y: q[1], z: q[2], w: q[3] } }), from + t * 1000);
    if (got) out.push(got);
  }
  return out;
}
/** When things really happen in the made-up jump, in milliseconds after `from`. */
export const footTimes = (p: FootPlan) => ({ heelUp: 1000, takeoff: 1000 + p.pushMs, land: 1000 + p.pushMs + p.airMs });
