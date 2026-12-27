import type { JumpClip } from './contract';
import type { JumpFilm } from './film';
import { J, type PoseFrame } from './types';

/**
 * The player's own body in 3D, from the film of one jump. Our tracker knows when and where in the picture; Apple's body
 * model, inside macOS, knows better how far each joint is from the camera. This asks for Apple's view and joins the two.
 */

export const MOMENTS = ['stand', 'dip', 'takeoff', 'top', 'land'] as const;
export type Moment = (typeof MOMENTS)[number];
/** Milliseconds from the start of the film. */
export type Moments = Partial<Record<Moment, number>>;

/** What the server sends. Times in ms from the start of the film, places in the picture from 0 to 1 with 0,0 at the top left. */
export interface BodyFilm {
  width: number;
  height: number;
  /** Apple's 2D joints in every picture: x, y and how sure it is. */
  flat: { t: number; points: Record<string, [number, number, number]> }[];
  /** Apple's 3D joints about 12 times a second: metres from the hips (x right, y up, z toward the camera), then x, y in the picture. */
  deep: { t: number; joints: Record<string, [number, number, number, number, number]> }[];
  cutouts: { what: Moment; t: number; png: string; box: [number, number, number, number] }[];
  /** How long each step took. */
  ms: Record<string, number>;
}

export interface Twin {
  /** The tracked frames with Apple's depth and proportions, on the same clock. */
  frames: PoseFrame[];
  /** Where the joints are in the picture: 33 times x, y (0 to 1, from the top left) and how sure, 0 when nobody saw it. */
  pictures: { t: number; points: number[] }[];
  /** The player without the room: a PNG with a clear background, and where it was in the picture: x, y, width, height. */
  cutouts: { what: Moment; t: number; url: string; box: [number, number, number, number] }[];
  width: number;
  height: number;
}

/** Later than this and the page keeps the tracker's version. */
const PATIENCE = 8000;

/** Never throws. null when anything goes wrong, takes too long or is called off for the next jump: then use the clip's own frames. */
export async function twin(film: JumpFilm, clip: JumpClip, gone?: AbortSignal): Promise<Twin | null> {
  try {
    const r = await fetch('/api/body', { method: 'POST', body: film.blob, headers: { 'x-moments': JSON.stringify(momentsOf(clip, film.startMs)) }, signal: AbortSignal.any([AbortSignal.timeout(PATIENCE), ...(gone ? [gone] : [])]) });
    return r.ok ? join(clip.frames, (await r.json()) as BodyFilm, film.startMs) : null;
  } catch { return null; }
}

export function momentsOf(clip: JumpClip, startMs: number): Moments {
  const at = { stand: clip.rep.start, dip: clip.rep.bottom, takeoff: clip.takeoff, top: clip.top, land: clip.land };
  return Object.fromEntries(MOMENTS.flatMap((k) => { const t = Math.round(at[k] - startMs); return t >= 0 ? [[k, t]] : []; }));
}

/** Everything together, or null when Apple did not see enough of the player. */
export function join(frames: PoseFrame[], body: BodyFilm, startMs: number): Twin | null {
  const merged = merge(frames, body, startMs);
  return merged && {
    frames: merged, width: body.width, height: body.height,
    pictures: body.flat.map(({ t, points }) => {
      const all = new Array<number>(99).fill(0);
      for (const [name, p] of Object.entries(points)) if (name in J) all.splice(J[name as keyof typeof J] * 3, 3, ...p);
      return { t: t + startMs, points: all };
    }),
    cutouts: body.cutouts.map(({ png, t, ...c }) => ({ ...c, t: t + startMs, url: `data:image/png;base64,${png}` })),
  };
}

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const long = (a: V) => Math.hypot(...a);
const unit = (a: V): V => { const l = long(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
const joint = (f: PoseFrame, i: number): V => [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]];
const middle = (a: V, b: V): V => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/** The bones, from the hips outward, each with the number of the same bone on the other side. HIPS and CHEST stand for the point half way between the two hips or shoulders. */
type End = keyof typeof J | 'HIPS' | 'CHEST';
const BONES: [from: End, to: End, pair: number][] = [
  ['HIPS', 'CHEST', 0], ['HIPS', 'leftHip', 2], ['HIPS', 'rightHip', 1], ['CHEST', 'leftShoulder', 4], ['CHEST', 'rightShoulder', 3],
  ['leftHip', 'leftKnee', 6], ['rightHip', 'rightKnee', 5], ['leftKnee', 'leftAnkle', 8], ['rightKnee', 'rightAnkle', 7],
  ['leftShoulder', 'leftElbow', 10], ['rightShoulder', 'rightElbow', 9], ['leftElbow', 'leftWrist', 12], ['rightElbow', 'rightWrist', 11],
];
/** What Apple does not know in 3D goes along with the nearest joint, the way the tracker saw it. 1 to 10 is the face. */
const ALONG: [with_: End, joints: number[]][] = [
  ['CHEST', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]], ['leftWrist', [17, 19, 21]], ['rightWrist', [18, 20, 22]], ['leftAnkle', [29, 31]], ['rightAnkle', [30, 32]],
];
const FEET = [{ hip: J.leftHip, knee: J.leftKnee, ankle: J.leftAnkle, sole: [J.leftHeel, J.leftFoot] }, { hip: J.rightHip, knee: J.rightKnee, ankle: J.rightAnkle, sole: [J.rightHeel, J.rightFoot] }];

/** The tracker's timing, place and picture, with Apple's depth and proportions. null when Apple saw too little. */
export function merge(frames: PoseFrame[], body: BodyFilm, startMs: number): PoseFrame[] | null {
  const deep = body.deep.map(({ t, joints }) => {
    const p = (k: string): V => { const [x, y, z] = joints[k]; return [x, y, z]; };
    const at = (e: End) => (e === 'HIPS' ? middle(p('leftHip'), p('rightHip')) : e === 'CHEST' ? middle(p('leftShoulder'), p('rightShoulder')) : p(e));
    return { t: t + startMs, bones: BONES.map(([a, b]) => sub(at(b), at(a))) };
  });
  if (deep.length < 8 || !frames.length) return null;
  level(deep, frames);

  const track = frames.map((f) => { const at = (e: End) => (e === 'HIPS' ? middle(joint(f, J.leftHip), joint(f, J.rightHip)) : e === 'CHEST' ? middle(joint(f, J.leftShoulder), joint(f, J.rightShoulder)) : joint(f, J[e])); return { at, bones: BONES.map(([a, b]) => sub(at(b), at(a))) }; });
  // Apple takes everybody for 1.80 m tall, so only its proportions count. The size is the tracker's.
  const size = (list: { bones: V[] }[]) => BONES.map(([, , pair], i) => median(list.map((d) => (long(d.bones[i]) + long(d.bones[pair])) / 2)));
  const apple = size(deep), ours = size(track), tall = (l: number[]) => l[0] + l[5] + l[7], scale = tall(ours) / tall(apple);
  const length = apple.map((l) => l * scale);

  return frames.map((f, n) => {
    const seen = depthAt(deep, f.t), { at, bones } = track[n], out = [...f.joints], placed: Partial<Record<End, V>> = { HIPS: at('HIPS') };
    BONES.forEach(([from, to], i) => {
      const mine = unit(bones[i]);
      let dir = mine;
      if (seen) {
        // The angle in the picture is the tracker's. How far the bone points at the camera is Apple's.
        const z = mine[2] + (seen.z[i] - mine[2]) * seen.trust, flat = Math.hypot(mine[0], mine[1]), k = Math.sqrt(1 - z * z) / (flat || 1);
        dir = flat > 1e-3 ? [mine[0] * k, mine[1] * k, z] : mine;
      }
      placed[to] = add(placed[from]!, dir, length[i]);
    });
    const put = (i: number, v: V) => { out[i * 3] = v[0]; out[i * 3 + 1] = v[1]; out[i * 3 + 2] = v[2]; };
    for (const [end, v] of Object.entries(placed)) if (end in J) put(J[end as keyof typeof J], v);
    for (const [end, list] of ALONG) { const by = sub(placed[end]!, at(end)); for (const i of list) put(i, add(joint(f, i), by)); }
    return stand({ ...f, joints: out }, f);
  });
}

/** How much each bone points at the camera, between two of Apple's pictures. Trust falls to 0 where Apple saw nobody. */
function depthAt(deep: { t: number; bones: V[] }[], t: number) {
  let all = 0, near = Infinity;
  const z = new Array<number>(BONES.length).fill(0);
  for (const d of deep) {
    const far = Math.abs(d.t - t), w = Math.exp(-((far / 60) ** 2));
    near = Math.min(near, far); all += w;
    d.bones.forEach((b, i) => { z[i] += (b[2] / (long(b) || 1)) * w; });
  }
  if (all < 1e-6) return null;
  return { z: z.map((v) => v / all), trust: 1 - Math.min(1, Math.max(0, (near - 90) / 90)) };
}

/** Apple looks at a cut-out of the picture and takes its middle for the horizon. A player who stands still is upright, so that shows how far to tilt it back. */
function level(deep: { t: number; bones: V[] }[], frames: PoseFrame[]) {
  const up = (b: V[]): V => add(b[0], middle(add(b[5], b[7]), add(b[6], b[8])), -1);
  const straight = (b: V[]) => long(up(b)) / (long(b[0]) + (long(b[5]) + long(b[7]) + long(b[6]) + long(b[8])) / 2);
  const start = frames[0].t, first = deep.filter((d) => d.t > start - 400 && straight(d.bones) > 0.96).slice(0, 6), upright = first.length ? first : [...deep].sort((a, b) => straight(b.bones) - straight(a.bones)).slice(0, 4);
  const tilt = median(upright.map((d) => { const u = up(d.bones); return Math.atan2(u[2], u[1]); })), c = Math.cos(tilt), s = Math.sin(tilt);
  for (const d of deep) d.bones = d.bones.map(([x, y, z]) => [x, y * c + z * s, z * c - y * s]);
}

/** Puts the lowest foot at the height the tracker measured, and both feet flat on the floor when the tracker had both there. */
function stand(f: PoseFrame, tracked: PoseFrame): PoseFrame {
  const out = [...f.joints], y = (i: number) => out[i * 3 + 1];
  const low = (g: PoseFrame, sole: number[]) => Math.min(...sole.map((i) => g.joints[i * 3 + 1]));
  const drop = f.footHeight - Math.min(...FEET.map(({ sole }) => low(f, sole)));
  for (let i = 0; i < 33; i++) out[i * 3 + 1] += drop;
  const both = FEET.map(({ sole }) => low(tracked, sole));
  if (f.footHeight > 0 || Math.abs(both[0] - both[1]) > 0.06) return { ...f, joints: out };
  for (const { hip, knee, ankle, sole } of FEET) {
    const by = -Math.min(...sole.map(y));
    if (Math.abs(by) < 1e-4) continue;
    const at = (i: number): V => [out[i * 3], out[i * 3 + 1], out[i * 3 + 2]], h = at(hip), k = at(knee), a = at(ankle), thigh = long(sub(k, h)), shin = long(sub(a, k));
    // The ankle goes down with the foot and the knee finds its new place, so both bones stay as long as they are.
    const to = add(a, [0, by, 0]), way = sub(to, h), far = Math.min(long(way), (thigh + shin) * 0.9999), dir = unit(way);
    const along = (thigh ** 2 - shin ** 2 + far ** 2) / (2 * far), side = sub(k, h), out_ = unit(add(side, dir, -(side[0] * dir[0] + side[1] * dir[1] + side[2] * dir[2])));
    const bent = add(add(h, dir, along), out_, Math.sqrt(Math.max(0, thigh ** 2 - along ** 2))), end = add(h, dir, far), shift = sub(end, a);
    const put = (i: number, v: V) => { out[i * 3] = v[0]; out[i * 3 + 1] = v[1]; out[i * 3 + 2] = v[2]; };
    put(knee, bent); put(ankle, end);
    for (const i of sole) put(i, add(at(i), shift));
  }
  return { ...f, joints: out };
}
