import type { JumpClip } from '../contract';
import type { JumpFilm } from '../film';
import { filmed, Sweep, type Picture, type SweepClip, type SweepMoment } from './sweep';

/** No picture is kept wider than this. The film is only on the screen for about a second. */
const WIDE = 1280;

/** The sweep for a jump, ready for stage.show(). Null when there is nothing to show: then go on without it. Never throws. */
export async function sweepFor(clip: JumpClip, film: JumpFilm | null, cb: { moment?(m: SweepMoment): void; words?(text: string | null): void } = {}, o: { long?: boolean; late?: number | null } = {}): Promise<Sweep | null> {
  try { const c = await sweepClip(clip, film, o); return c && new Sweep(c, cb, { long: o.long, once: true }); } catch (e) { console.error('No sweep for this jump', e); return null; }
}

/** The same for a made-up jump, which has no film: it starts as its points. */
export function sweepMadeUp({ exercise, takeoff, top, land, frames, rep }: JumpClip, cb: { moment?(m: SweepMoment): void; words?(text: string | null): void } = {}, long = false): Sweep {
  return new Sweep({ exercise, takeoff, top, land, frames, pictures: [], aspect: 16 / 9, cm: (exercise === 'broadjump' ? rep.distanceCm : rep.heightCm) ?? null, madeUp: true }, cb, { long });
}

/** Everything the sweep needs from a measured jump and its film. Null when there is no sweep to show: no film, or no tracked points in it. */
export async function sweepClip(clip: JumpClip, film: JumpFilm | null, o: { long?: boolean; late?: number | null } = {}): Promise<SweepClip | null> {
  if (!film || clip.frames.filter((f) => f.picture).length < 10) return null;
  const [from, to] = filmed(clip, !!o.long), shots = await pictures(film, clip.frames.map((f) => f.t), from, to, o.late ?? 0), far = clip.exercise === 'broadjump';
  if (shots.length < 5) return null;
  const { width, height } = shots[0].image, { exercise, takeoff, top, land, frames, rep } = clip;
  return { exercise, takeoff, top, land, frames, pictures: shots, aspect: width / height, cm: (far ? rep.distanceCm : rep.heightCm) ?? null };
}

/**
 * The film's pictures between two moments, on the clock of the tracked frames. They stay in this page's memory.
 * `times` are the tracked frames: there is one for each picture of the camera, so each is looked up once.
 * `late` is how many milliseconds the frames lag behind the film. An empty list when the film cannot be read. It never throws.
 */
export async function pictures(film: JumpFilm, times: number[], from: number, to: number, late = 0): Promise<Picture[]> {
  const want = times.filter((t) => t >= from && t <= to), url = URL.createObjectURL(film.blob);
  // Looking up one picture takes the browser about 60 ms, whatever its size. Three readers take turns.
  const parts = await Promise.all([0, 1, 2].map((k) => read(url, want.filter((_, i) => i % 3 === k).map((t) => t - film.startMs - late))));
  URL.revokeObjectURL(url);
  return parts.flat().map((p) => ({ ...p, t: p.t + film.startMs + late })).sort((a, b) => a.t - b.t).filter((p, i, all) => !i || p.t > all[i - 1].t + 2);
}

/** The pictures at these milliseconds of the film. */
async function read(url: string, times: number[]): Promise<Picture[]> {
  const v = document.createElement('video'), out: Picture[] = [];
  const on = (what: string, ms: number) => new Promise<boolean>((done) => { const end = (ok: boolean) => () => { clearTimeout(late); v.removeEventListener(what, yes); done(ok); }, yes = end(true), late = setTimeout(end(false), ms); v.addEventListener(what, yes); });
  try {
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    if (!(await on('loadeddata', 3000))) return [];
    const size = Math.min(1, WIDE / v.videoWidth), set: ImageBitmapOptions = size < 1 ? { resizeWidth: Math.round(v.videoWidth * size), resizeHeight: Math.round(v.videoHeight * size), resizeQuality: 'medium' } : {};
    for (const t of times) {
      // The browser says when the picture it shows was filmed. Now and then it still names an old one: then the place asked for counts.
      let media = -1; const call = v.requestVideoFrameCallback((_, m) => { media = m.mediaTime; });
      const there = on('seeked', 1000); v.currentTime = Math.max(0, t / 1000);
      if (await there) {
        for (let i = 0; i < 6 && media < 0; i++) await new Promise((r) => setTimeout(r, 4));
        out.push({ t: Math.abs(media * 1000 - t) < 40 ? media * 1000 : t, image: await createImageBitmap(v, set) });
      }
      v.cancelVideoFrameCallback(call);
    }
  } catch (e) { console.error('The film could not be read', e); } finally { v.removeAttribute('src'); v.load(); }
  return out;
}
