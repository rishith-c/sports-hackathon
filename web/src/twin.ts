import type { JumpClip } from './contract';
import type { JumpFilm } from './film';
import { J, type PoseFrame } from './types';

/**
 * The player cut out of the film of one jump, by Apple's body models inside macOS. The 3D replay does not use them: against a
 * drawn player with known joints our own tracker was 8 cm off on average and Apple's 3D model 16 cm.
 */

export const MOMENTS = ['stand', 'dip', 'takeoff', 'top', 'land'] as const;
export type Moment = (typeof MOMENTS)[number];
/** Milliseconds from the start of the film. */
export type Moments = Partial<Record<Moment, number>>;

/** What the server sends. Times in ms from the start of the film, places in the picture from 0 to 1 with 0,0 at the top left. */
export interface BodyFilm {
  width: number;
  height: number;
  /** Apple's joints in every picture: x, y and how sure it is. */
  flat: { t: number; points: Record<string, [number, number, number]> }[];
  cutouts: { what: Moment; t: number; png: string; box: [number, number, number, number] }[];
  /** How long each step took. */
  ms: Record<string, number>;
}

export interface Twin {
  /** The player without the room: a PNG with a clear background, and where it was in the picture: x, y, width, height. `t` is the time in the film, on the page's clock. */
  cutouts: { what: Moment; t: number; url: string; box: [number, number, number, number] }[];
  /** How many ms the tracked frames trail the film: a tracked frame at t belongs to the picture at t - late. null when it could not be measured. */
  late: number | null;
  width: number;
  height: number;
}

/** Later than this and the page goes on without it. */
const PATIENCE = 8000;

/** Never throws. null when anything goes wrong, takes too long or is called off for the next jump. */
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

/** On the page's clock. null when there is no cut-out, or when Apple followed somebody else. */
export function join(frames: PoseFrame[], body: BodyFilm, startMs: number): Twin | null {
  const fit = delay(frames, body, startMs);
  if (!body.cutouts.length || (fit && fit.gap > 0.15)) return null;
  return {
    width: body.width, height: body.height, late: fit && fit.clear ? fit.late : null,
    cutouts: body.cutouts.map(({ png, t, ...c }) => ({ ...c, t: t + startMs, url: `data:image/png;base64,${png}` })),
  };
}

/** Moves the tracked points in time until they lie best on Apple's in the same film. `gap` is what is left, in picture heights. */
function delay(frames: PoseFrame[], { flat, width, height }: BodyFilm, startMs: number) {
  const tries: { late: number; gap: number }[] = [];
  for (let late = -100; late <= 100; late += 5) {
    const off: number[] = [];
    for (const f of frames) {
      const t = f.t - startMs - late, i = flat.findIndex((p) => p.t >= t);
      if (!f.picture || i < 1 || flat[i].t - flat[i - 1].t > 70) continue;
      const a = flat[i - 1], b = flat[i], k = (t - a.t) / (b.t - a.t);
      for (const [name, p] of Object.entries(a.points)) {
        const q = b.points[name], j = J[name as keyof typeof J] * 3;
        if (j >= 33 && q && p[2] > 0.3 && q[2] > 0.3 && f.picture[j + 2] > 0.5) off.push(Math.hypot(((p[0] + (q[0] - p[0]) * k) * width) / height - f.picture[j], p[1] + (q[1] - p[1]) * k - f.picture[j + 1]));
      }
    }
    if (off.length > 100) tries.push({ late, gap: off.sort((x, y) => x - y)[off.length >> 1] });
  }
  if (!tries.length) return null;
  const best = tries.reduce((a, b) => (b.gap < a.gap ? b : a));
  // A player who hardly moves fits everywhere, and a best place at the end of the search is no answer.
  return { ...best, clear: tries.length === 41 && Math.abs(best.late) < 100 && Math.min(tries[0].gap, tries[40].gap) > best.gap * 1.3 };
}
