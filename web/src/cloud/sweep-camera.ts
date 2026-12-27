import { viewOf } from '../jump';
import { J, type PoseFrame } from '../types';

/**
 * The maths behind the sweep, without a screen: where the phone stood, and a body that lies exactly over the person in the film.
 * Pictures are measured in picture heights: x from 0 to the aspect ratio, y from 0 at the top to 1. The lens is a length in
 * the same unit: 1.37 is a phone's 40 degrees from top to bottom.
 */
export interface Eye { at: V; yaw: number; pitch: number; roll: number; lens: number; aspect: number }
export type V = [number, number, number];

const LENS = 1.37;
/** The points that say most about where a body is, and how far each is believed. */
const TRUST: [number, number][] = [[J.nose, 0.4], [J.leftShoulder, 1], [J.rightShoulder, 1], [J.leftElbow, 0.6], [J.rightElbow, 0.6], [J.leftWrist, 0.4], [J.rightWrist, 0.4],
  [J.leftHip, 1], [J.rightHip, 1], [J.leftKnee, 1], [J.rightKnee, 1], [J.leftAnkle, 1], [J.rightAnkle, 1], [J.leftHeel, 0.6], [J.rightHeel, 0.6], [J.leftFoot, 0.6], [J.rightFoot, 0.6]];

/** The camera's own directions as columns: right, up, and back toward the eye. */
export function axes(e: Eye): [V, V, V] {
  const [sy, cy, sp, cp, sr, cr] = [e.yaw, e.pitch, e.roll].flatMap((a) => [Math.sin(a), Math.cos(a)]);
  const back: V = [sy * cp, sp, cy * cp], right: V = [cy, 0, -sy], up: V = [-sy * sp, cp, -cy * sp];
  const turn = (a: V, b: V, c: number, s: number) => a.map((v, i) => v * c + b[i] * s) as V;
  return [turn(right, up, cr, sr), turn(up, right, cr, -sr), back];
}

/** Where a point is in the picture, and how far in front of the camera. */
export function project(e: Eye, p: V, a = axes(e)): V {
  const d = p.map((v, i) => v - e.at[i]), on = (k: number) => d[0] * a[k][0] + d[1] * a[k][1] + d[2] * a[k][2], far = -on(2);
  return [e.aspect / 2 + (e.lens * on(0)) / far, 0.5 - (e.lens * on(1)) / far, far];
}
/** The point this far in front of the camera that is seen at x, y. */
export function lift(e: Eye, x: number, y: number, far: number, a = axes(e)): V {
  const u = ((x - e.aspect / 2) / e.lens) * far, v = ((0.5 - y) / e.lens) * far;
  return [0, 1, 2].map((i) => e.at[i] + a[0][i] * u + a[1][i] * v - a[2][i] * far) as V;
}

const spread = (v: number[]) => { const m = v.reduce((a, b) => a + b, 0) / v.length; return { m, s: Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) }; };

/**
 * The one camera that puts the tracked body over the person in all these frames at once, by least squares.
 * `miss` is how far a joint is off on average, and `worst` for the worst twentieth, in picture heights.
 */
export function fitEye(frames: PoseFrame[], aspect: number): { eye: Eye; miss: number; worst: number } | null {
  const seen: { p: V; x: number; y: number; w: number }[] = [], every = Math.max(1, Math.floor(frames.length / 40));
  frames.forEach(({ joints: j, picture: q }, n) => {
    if (!q || n % every) return;
    for (const [i, trust] of TRUST) { const w = trust * Math.max(0.1, q[i * 3 + 2]); seen.push({ p: [j[i * 3], j[i * 3 + 1], j[i * 3 + 2]], x: q[i * 3], y: q[i * 3 + 1], w }); }
  });
  if (seen.length < 60) return null;
  const all = seen.reduce((s, o) => s + o.w, 0), X = spread(seen.map((o) => o.p[0])), Y = spread(seen.map((o) => o.p[1])), Z = spread(seen.map((o) => o.p[2]));
  const x = spread(seen.map((o) => o.x)), y = spread(seen.map((o) => o.y)), size = Math.hypot(X.s, Y.s) / Math.hypot(x.s, y.s);
  const make = (v: number[]): Eye => ({ at: [v[0], v[1], v[2]], yaw: v[3], pitch: v[4], roll: v[5], lens: Math.exp(v[6]), aspect });
  /** All misses in hundredths of the picture height. The last ones hold what a flat jump cannot show: the lens, and a level phone. */
  const misses = (v: number[]) => {
    const e = make(v), a = axes(e), r: number[] = [];
    for (const o of seen) { const [u, w] = project(e, o.p, a), k = Math.sqrt(o.w / all) * 100, far = Math.hypot(u - o.x, w - o.y), soft = far > 0.03 ? Math.sqrt(0.03 / far) : 1; r.push((u - o.x) * k * soft, (w - o.y) * k * soft); }
    r.push((v[6] - Math.log(LENS)) / 0.2, v[5] / 0.06, v[4] / 0.25, v[3] / 0.6);
    return r;
  };
  const cost = (r: number[]) => r.reduce((s, q) => s + q * q, 0);
  let v = [X.m - (x.m - aspect / 2) * size, Y.m + (y.m - 0.5) * size, Z.m + LENS * size, 0, 0, 0, Math.log(LENS)], r = misses(v), best = cost(r), damp = 1e-3;
  for (let round = 0; round < 40; round++) {
    const slope = v.map((_, k) => { const w = [...v], h = 1e-5; w[k] += h; const q = misses(w); return q.map((b, i) => (b - r[i]) / h); });
    const M = slope.map((a) => slope.map((b) => a.reduce((s, q, i) => s + q * b[i], 0))), g = slope.map((a) => -a.reduce((s, q, i) => s + q * r[i], 0));
    let better = false;
    for (let go = 0; go < 6 && !better; go++) {
      const d = solve(M.map((row, i) => row.map((q, k) => (i === k ? q * (1 + damp) + 1e-9 : q))), g), w = v.map((q, i) => q + d[i]), rw = misses(w), c = cost(rw);
      if (c < best) { better = best - c > 1e-7 * best; v = w; r = rw; best = c; damp = Math.max(1e-7, damp / 5); if (!better) return done(); } else damp *= 6;
    }
    if (!better) break;
  }
  return done();
  function done() {
    const eye = make(v), a = axes(eye), off = seen.map((o) => { const [u, w] = project(eye, o.p, a); return Math.hypot(u - o.x, w - o.y); }).sort((p, q) => p - q);
    return { eye, miss: off.reduce((s, q) => s + q, 0) / off.length, worst: off[Math.floor(off.length * 0.95)] };
  }
}

function solve(M: number[][], b: number[]) {
  const n = b.length, A = M.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < n; r++) { if (r === c || !A[c][c]) continue; const k = A[r][c] / A[c][c]; for (let q = c; q <= n; q++) A[r][q] -= k * A[c][q]; }
  }
  return A.map((r, i) => (r[i] ? r[n] / r[i] : 0));
}

/**
 * The same body, with every joint moved sideways onto the line from the camera through its point in the picture. How far away
 * a joint is stays as tracked. So the body in space lies over the person in the film to the pixel, not only on average.
 */
export function onto(e: Eye, f: PoseFrame): PoseFrame {
  if (!f.picture) return f;
  const a = axes(e), joints = [...f.joints];
  for (let i = 0; i < 33; i++) {
    const far = project(e, [joints[i * 3], joints[i * 3 + 1], joints[i * 3 + 2]], a)[2];
    lift(e, f.picture[i * 3], f.picture[i * 3 + 1], far, a).forEach((v, k) => { joints[i * 3 + k] = v; });
  }
  return { ...f, joints };
}

/**
 * The body at any moment between and on the frames. A curve is laid through the frames around it, so slow motion has no
 * corners, and the tracker's trembling is evened out while quick movement stays.
 */
export function moment(frames: PoseFrame[], t: number, sigma = 34): PoseFrame {
  const n = frames.length, at = Math.min(frames[n - 1].t, Math.max(frames[0].t, t));
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (frames[m].t <= at) lo = m; else hi = m; }
  const from = Math.max(0, lo - 5), to = Math.min(n, lo + 7), S = [0, 0, 0, 0, 0], w: number[] = [];
  const wide = Math.max(sigma, (frames[hi].t - frames[lo].t) * 0.95);
  for (let i = from; i < to; i++) { const x = (frames[i].t - at) / wide, k = Math.exp(-0.5 * x * x) + 1e-9; w.push(k); for (let p = 0; p < 5; p++) S[p] += k * x ** p; }
  const [a, b, c] = solve([[S[0], S[1], S[2]], [S[1], S[2], S[3]], [S[2], S[3], S[4]]].map((r, i) => { r[i] += 1e-6 * S[0]; return r; }), [1, 0, 0]);
  const share = w.map((k, i) => { const x = (frames[from + i].t - at) / wide; return k * (a + b * x + c * x * x); });
  const mix = (of: (f: PoseFrame) => number[]) => { const out = new Array<number>(of(frames[from]).length).fill(0); share.forEach((s, i) => { const v = of(frames[from + i]); for (let q = 0; q < out.length; q++) out[q] += s * v[q]; }); return out; };
  const whole = frames.slice(from, to).every((f) => f.picture);
  return { t: at, joints: mix((f) => f.joints), footHeight: Math.max(0, mix((f) => [f.footHeight])[0]), ...(whole ? { picture: mix((f) => f.picture!) } : {}) };
}

/** Trunk and legs, and the arms with the shoulder they hang on. */
const FIRM = [J.leftShoulder, J.rightShoulder, J.leftHip, J.rightHip, J.leftKnee, J.rightKnee, J.leftAnkle, J.rightAnkle, J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot];
/**
 * One camera sees badly how far each leg is from it. Someone who jumps side on keeps left and right the same distance apart,
 * so each joint of trunk and legs gets its middle distance over the whole jump, and a leg does not swing out when the
 * tracker's depth jumps. Turned towards the camera, knees really come nearer, and the depth stays as it was.
 */
export function steady(frames: PoseFrame[]): PoseFrame[] {
  if (frames.length < 5) return frames;
  const { turned } = viewOf(frames), u = Math.min(1, Math.max(0, (45 - turned) / 20)), z = (f: PoseFrame, i: number) => f.joints[i * 3 + 2], hips = (f: PoseFrame) => (z(f, J.leftHip) + z(f, J.rightHip)) / 2;
  if (!u) return frames;
  const middle = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1], firm = new Map<number, number>(FIRM.map((i) => [i, middle(frames.map((f) => z(f, i) - hips(f)))]));
  return frames.map((f) => {
    const joints = [...f.joints], put = (i: number, v: number) => { joints[i * 3 + 2] += (v - joints[i * 3 + 2]) * u; };
    for (const [i, v] of firm) put(i, hips(f) + v);
    const l = firm.get(J.leftShoulder)! + hips(f) - z(f, J.leftShoulder), r = firm.get(J.rightShoulder)! + hips(f) - z(f, J.rightShoulder);
    for (let i = 0; i < 23; i++) if (!firm.has(i)) put(i, z(f, i) + (i < 11 ? (l + r) / 2 : i % 2 ? l : r));
    return { ...f, joints };
  });
}

/** An arm behind the body is only guessed by the tracker, and for one picture the guess can be far off. Such a point goes between its neighbours. */
export function calm(frames: PoseFrame[]): PoseFrame[] {
  return frames.map((f, k) => {
    const a = frames[k - 1], b = frames[k + 1];
    if (!a?.picture || !b?.picture || !f.picture) return f;
    const p = f.picture, joints = [...f.joints], picture = [...p], u = (f.t - a.t) / (b.t - a.t || 1);
    for (let i = 0; i < 33; i++) {
      if (p[i * 3 + 2] > 0.5) continue;
      const x = a.picture[i * 3], y = a.picture[i * 3 + 1], dx = b.picture[i * 3] - x, dy = b.picture[i * 3 + 1] - y;
      if (Math.hypot(p[i * 3] - x - dx * u, p[i * 3 + 1] - y - dy * u) < Math.max(0.04, 0.6 * Math.hypot(dx, dy))) continue;
      picture[i * 3] = x + dx * u; picture[i * 3 + 1] = y + dy * u;
      for (let c = 0; c < 3; c++) joints[i * 3 + c] = a.joints[i * 3 + c] * (1 - u) + b.joints[i * 3 + c] * u;
    }
    return { ...f, joints, picture };
  });
}
