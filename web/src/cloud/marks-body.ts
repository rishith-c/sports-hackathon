import type { JumpClip } from '../contract';
import { J, type PoseFrame } from '../types';

/** A tracked jump made ready for the gym, and the better version of one instant of it. Plain numbers, no 3D. */

const DEG = 180 / Math.PI;
export type Point = [x: number, y: number, z: number];
export const joint = (f: PoseFrame, i: number): Point => [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]];
const mid = (a: Point, b: Point, u = 0.5): Point => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
const between = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export interface Steady { frames: PoseFrame[]; /** The jump in the frames, take-off toe to landing heel or the height of the feet, in metres. */ seen: number }

/** Frames without the broken ones before the jump. No body moves its joints faster than this against its own hips, so there the tracker lost him. */
function whole(all: PoseFrame[], takeoff: number): PoseFrame[] {
  const parts = [J.leftShoulder, J.rightShoulder, J.leftElbow, J.rightElbow, J.leftKnee, J.rightKnee, J.leftAnkle, J.rightAnkle];
  const from = (f: PoseFrame) => { const h = mid(joint(f, J.leftHip), joint(f, J.rightHip)); return parts.map((i) => joint(f, i).map((v, k) => v - h[k]) as Point); };
  for (let i = all.length - 1; i > 0; i--) {
    if (all[i].t > takeoff - 250) continue;
    const a = from(all[i - 1]), b = from(all[i]), far = a.reduce((s, p, k) => s + between(p, b[k]), 0) / parts.length;
    if (far / (all[i].t - all[i - 1].t) > 0.0045) return all.slice(i);
  }
  return all;
}

/** Turned so it runs toward +x with the take-off toe at 0, the tracker's trembling taken out, and as long as the measured number says. */
export function steady(clip: JumpClip, measured: number | null): Steady {
  const src = whole(clip.frames, clip.takeoff), n = src.length, high = clip.exercise === 'highjump';
  const gap = (src[n - 1].t - src[0].t) / Math.max(1, n - 1), soft = Math.max(14, gap * 0.7);
  const frames = src.map((f, i) => {
    const sum = new Array<number>(f.joints.length).fill(0);
    let foot = 0, all = 0;
    for (let k = Math.max(0, i - 8); k <= Math.min(n - 1, i + 8); k++) {
      const w = Math.exp(-(((src[k].t - f.t) / soft) ** 2));
      all += w; foot += src[k].footHeight * w;
      for (let j = 0; j < sum.length; j++) sum[j] += src[k].joints[j] * w;
    }
    return { t: f.t, joints: sum.map((v) => v / all), footHeight: foot / all };
  });
  const near = (t: number) => frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
  const off = near(clip.takeoff - 120), down = near(clip.land + 60), x = (f: PoseFrame, i: number) => f.joints[i * 3];
  // A broad jump is turned the way it went. A jump straight up may be filmed from any side, so there he is turned the way his feet point.
  const feet = (f: PoseFrame, c: number) => f.joints[J.leftFoot * 3 + c] + f.joints[J.rightFoot * 3 + c] - f.joints[J.leftHeel * 3 + c] - f.joints[J.rightHeel * 3 + c];
  const stood = frames.filter((f) => f.t < clip.takeoff - 60), ahead = (c: number) => stood.reduce((s, f) => s + feet(f, c), 0) || feet(off, c);
  const back = !high && x(down, J.leftAnkle) + x(down, J.rightAnkle) < x(off, J.leftAnkle) + x(off, J.rightAnkle);
  const way = high ? Math.atan2(ahead(2), ahead(0)) : back ? Math.PI : 0, c = Math.cos(way), s = Math.sin(way);
  // A turn about the upright, never a mirror: left stays left.
  for (const f of frames) for (let i = 0; i < f.joints.length; i += 3) { const a = f.joints[i], b = f.joints[i + 2]; f.joints[i] = a * c + b * s; f.joints[i + 2] = b * c - a * s; }
  const toe = Math.max(x(off, J.leftFoot), x(off, J.rightFoot)), z = (off.joints[J.leftAnkle * 3 + 2] + off.joints[J.rightAnkle * 3 + 2]) / 2;
  for (const f of frames) for (let i = 0; i < f.joints.length; i += 3) { f.joints[i] -= toe; f.joints[i + 2] -= z; }
  const T = clip.land - clip.takeoff, part = (t: number) => Math.min(1, Math.max(0, (t - clip.takeoff) / T));
  let seen: number;
  if (high) {
    const top = sample(frames, clip.top);
    seen = Math.min(...[J.leftFoot, J.rightFoot, J.leftHeel, J.rightHeel].map((i) => top.joints[i * 3 + 1]));
    // The height comes from the time in the air. Tracked feet can read a little low, and must not hang under the bar.
    const lift = measured === null ? 0 : Math.min(0.12, Math.max(0, measured + 0.01 - seen));
    if (lift) for (const f of frames) { const u = part(f.t), up = lift * 4 * u * (1 - u); for (let i = 1; i < f.joints.length; i += 3) f.joints[i] += up; f.footHeight += up; }
  } else {
    seen = Math.min(x(down, J.leftHeel), x(down, J.rightHeel));
    // The number is measured at the ankles and the picture ends at the heel. A few centimetres are spread over the flight.
    const more = measured === null ? 0 : Math.min(0.15, Math.max(-0.15, measured - seen));
    if (more) for (const f of frames) { const by = more * part(f.t); for (let i = 0; i < f.joints.length; i += 3) f.joints[i] += by; }
  }
  return { frames, seen };
}

/** The body at any time, on a curve through the frames: straight lines between them would show as jerks in slow motion. */
export function sample(frames: PoseFrame[], t: number): PoseFrame {
  let a = 0, b = frames.length - 1;
  if (t <= frames[0].t) return frames[0];
  if (t >= frames[b].t) return frames[b];
  while (b - a > 1) { const m = (a + b) >> 1; if (frames[m].t <= t) a = m; else b = m; }
  const p = frames[a], q = frames[b], o = frames[Math.max(0, a - 1)], r = frames[Math.min(frames.length - 1, b + 1)], h = q.t - p.t || 1, u = (t - p.t) / h, u2 = u * u, u3 = u2 * u;
  const kp = h / (q.t - o.t || 1), kq = h / (r.t - p.t || 1);
  const curve = (vo: number, vp: number, vq: number, vr: number) => (2 * u3 - 3 * u2 + 1) * vp + (u3 - 2 * u2 + u) * (vq - vo) * kp + (3 * u2 - 2 * u3) * vq + (u3 - u2) * (vr - vp) * kq;
  return { t, joints: p.joints.map((v, i) => curve(o.joints[i], v, q.joints[i], r.joints[i])), footHeight: p.footHeight + (q.footHeight - p.footHeight) * u };
}

/** The middle of the body's weight, from Winter's shares of body mass. */
export function centre(f: PoseFrame): Point {
  const p = (i: number) => joint(f, i), out: Point = [0, 0, 0];
  let all = 0;
  const add = (w: number, q: Point) => { all += w; for (let i = 0; i < 3; i++) out[i] += w * q[i]; };
  add(0.081, mid(p(J.leftEar), p(J.rightEar))); add(0.497, mid(mid(p(J.leftShoulder), p(J.rightShoulder)), mid(p(J.leftHip), p(J.rightHip))));
  for (const l of [true, false]) {
    const [sh, el, wr, hi, kn, an, he, to] = l ? [J.leftShoulder, J.leftElbow, J.leftWrist, J.leftHip, J.leftKnee, J.leftAnkle, J.leftHeel, J.leftFoot] : [J.rightShoulder, J.rightElbow, J.rightWrist, J.rightHip, J.rightKnee, J.rightAnkle, J.rightHeel, J.rightFoot];
    add(0.028, mid(p(sh), p(el), 0.436)); add(0.022, mid(p(el), p(wr), 0.68)); add(0.1, mid(p(hi), p(kn), 0.433)); add(0.0465, mid(p(kn), p(an), 0.433)); add(0.0145, mid(p(he), p(to)));
  }
  return [out[0] / all, out[1] / all, out[2] / all];
}

/**
 * The way the body's centre went from take-off to landing, 0 to 1. In the air nothing but gravity moves it, so it is a throw:
 * the one that fits every tracked frame best. Arms and legs that tremble in the tracking do not bend it.
 */
export function flight(frames: PoseFrame[], from: number, to: number): (u: number) => Point {
  const seen = Array.from({ length: 41 }, (_, i) => centre(sample(frames, from + ((to - from) * i) / 40)));
  const fit = (c: number, bent: boolean) => {
    // Least squares on u in -1 to 1, where the three shapes 1, u and u² - mean do not mix.
    let a = 0, b = 0, d = 0, bb = 0, dd = 0; const n = seen.length, u = (i: number) => (i / (n - 1)) * 2 - 1, mean = seen.reduce((s, _, i) => s + u(i) ** 2, 0) / n;
    seen.forEach((p, i) => { const x = u(i), q = x * x - mean; a += p[c] / n; b += p[c] * x; bb += x * x; d += p[c] * q; dd += q * q; });
    return (v: number) => { const x = v * 2 - 1; return a + (b / bb) * x + (bent ? (d / dd) * (x * x - mean) : 0); };
  };
  const x = fit(0, false), y = fit(1, true), z = fit(2, false);
  return (u) => [x(u), y(u), z(u)];
}

/** Turns the shoulders and then the head toward the camera, by degrees. For after the jump, when he looks at his number. */
export function look(f: PoseFrame, chest: number, head: number, down: number): PoseFrame {
  const j = [...f.joints], out = { ...f, joints: j };
  const turn = (upTo: number, [ox, , oz]: Point, deg: number) => { const c = Math.cos(deg / DEG), s = Math.sin(deg / DEG); for (let i = 0; i <= upTo; i++) { const x = j[i * 3] - ox, z = j[i * 3 + 2] - oz; j[i * 3] = ox + x * c - z * s; j[i * 3 + 2] = oz + x * s + z * c; } };
  turn(22, mid(joint(out, J.leftShoulder), joint(out, J.rightShoulder)), chest);
  turn(10, mid(joint(out, J.leftEar), joint(out, J.rightEar)), head);
  j[J.nose * 3 + 1] -= 0.1 * Math.sin(down / DEG);
  return out;
}

/** The measured angle that can be better. `is` is measured, `want` is what the lesson asks for, both in degrees. */
/** What the change is called after its degrees, when the angle has to get smaller and when it has to grow. */
const SENSE = { lowAngle: ['deeper', 'less deep'], landAngle: ['deeper', 'less deep'], armSwing: ['less far back', 'further back'], extendAngle: ['less straight', 'straighter'] } as const;
/** The change in words, like 26° deeper. */
export const says = ({ metric, is, want }: Fix, degrees: number) => `${degrees}° ${SENSE[metric][want > is ? 1 : 0]}`;
export interface Fix { metric: 'lowAngle' | 'armSwing' | 'extendAngle' | 'landAngle'; is: number; want: number }

/** Knee angle of one leg in degrees: 180 is straight. */
export function kneeAngle(f: PoseFrame, left: boolean) {
  const h = joint(f, left ? J.leftHip : J.rightHip), k = joint(f, left ? J.leftKnee : J.rightKnee), a = joint(f, left ? J.leftAnkle : J.rightAnkle);
  const p = between(h, k), q = between(k, a), r = between(h, a);
  return Math.acos(Math.min(1, Math.max(-1, (p * p + q * q - r * r) / (2 * p * q)))) * DEG;
}

/** The instant of the clip a fix is about. */
export function instant(clip: JumpClip, frames: PoseFrame[], metric: Fix['metric']): number {
  if (metric === 'extendAngle') return clip.takeoff;
  const [from, to] = metric === 'landAngle' ? [clip.land, clip.land + 650] : [clip.takeoff - 900, clip.takeoff - 60];
  const cost = (f: PoseFrame) => metric === 'armSwing' ? -swing(f) : kneeAngle(f, true) + kneeAngle(f, false);
  let best = from, low = Infinity;
  for (const f of frames) if (f.t >= from && f.t <= to) { const v = cost(f); if (v < low) { low = v; best = f.t; } }
  return best;
}

/** How far the arms are behind the line of the back, in degrees. He faces +x. */
function swing(f: PoseFrame) {
  const s = mid(joint(f, J.leftShoulder), joint(f, J.rightShoulder)), h = mid(joint(f, J.leftHip), joint(f, J.rightHip)), e = mid(joint(f, J.leftElbow), joint(f, J.rightElbow));
  let turn = (Math.atan2(h[1] - s[1], h[0] - s[0]) - Math.atan2(e[1] - s[1], e[0] - s[0])) * DEG;
  if (turn > 180) turn -= 360; if (turn < -180) turn += 360;
  return turn < 110 ? turn : 0;
}

const LEGS = [[J.leftHip, J.leftKnee, J.leftAnkle], [J.rightHip, J.rightKnee, J.rightAnkle]] as const;
const ARMS = [[J.leftShoulder, J.leftElbow, J.leftWrist, 17, J.leftIndex, 21], [J.rightShoulder, J.rightElbow, J.rightWrist, 18, J.rightIndex, 22]];

/** The same instant done better, as an example: `u` goes from 0, as it was, to 1. Bones keep their length and feet stay where they are. */
export function better(f: PoseFrame, fix: Fix, u: number): PoseFrame {
  const j = [...f.joints], by = ((fix.want - fix.is) * u) / DEG;
  const spin = (i: number, [ox, oy]: number[], a: number) => {
    const x = j[i * 3] - ox, y = j[i * 3 + 1] - oy, c = Math.cos(a), s = Math.sin(a);
    j[i * 3] = ox + x * c - y * s; j[i * 3 + 1] = oy + x * s + y * c;
  };
  if (fix.metric === 'armSwing') {
    for (const [s, ...rest] of ARMS) for (const i of rest) spin(i, joint(f, s), -by);
    return { ...f, joints: j };
  }
  // The thigh turns about the knee. Both hips move together, so the hips keep their shape.
  const move = [0, 0];
  for (const [h, k] of LEGS) { const o = joint(f, k), p = joint(f, h); spin(h, o, -by); move[0] += (j[h * 3] - p[0]) / 2; move[1] += (j[h * 3 + 1] - p[1]) / 2; }
  for (let i = 0; i <= J.rightHip; i++) { j[i * 3] = f.joints[i * 3] + move[0]; j[i * 3 + 1] = f.joints[i * 3 + 1] + move[1]; }
  for (const [h, k, a] of LEGS) {
    // Where two bones of fixed length meet, on the side the knee was.
    const H = [j[h * 3], j[h * 3 + 1], j[h * 3 + 2]] as Point, A = joint(f, a), K = joint(f, k), p = between(joint(f, h), K), q = between(K, A), d = Math.min(between(H, A), (p + q) * 0.9999);
    const along = (p * p - q * q + d * d) / (2 * d), out = Math.sqrt(Math.max(0, p * p - along * along)), w = [(A[0] - H[0]) / d, (A[1] - H[1]) / d, (A[2] - H[2]) / d];
    const v = [K[0] - H[0], K[1] - H[1], K[2] - H[2]], dot = v[0] * w[0] + v[1] * w[1] + v[2] * w[2], side = v.map((x, i) => x - w[i] * dot), l = Math.hypot(...side) || 1;
    for (let i = 0; i < 3; i++) j[k * 3 + i] = H[i] + w[i] * along + (side[i] / l) * out;
  }
  if (fix.metric === 'extendAngle') return { ...f, joints: j };
  // Hips further back need the chest further forward, or he would fall over.
  const g = { ...f, joints: j }, want = centre(f)[0], o = mid(joint(g, J.leftHip), joint(g, J.rightHip)), up = [...j];
  let lo = -0.5, hi = 0.24;
  const lean = (a: number) => { for (let i = 0; i < J.leftHip; i++) { j[i * 3] = up[i * 3]; j[i * 3 + 1] = up[i * 3 + 1]; spin(i, o, -a); } return centre(g)[0]; };
  for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (lean(m) < want) lo = m; else hi = m; }
  return g;
}
