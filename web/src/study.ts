// A whole film in, every jump in it out: measured, with small pictures of each for Astra. Everything here runs in the page.
import { z } from 'zod';
import type { JumpClip } from './contract';
import { JumpWatcher } from './jump';
import { createPoseWatcher } from './pose';
import { ACROSS, closer, DOWN, GAP, plan, SIZE, type MoveTimes } from './shots';
import type { PoseFrame } from './types';

/** The parts of a jump that Astra gives a mark, 0 to 4, and the skill of ours that trains each. */
export const PARTS = { arms: { name: 'Arms', skill: 'arms' }, dip: { name: 'Dip', skill: 'dip' }, takeoff: { name: 'Take-off', skill: 'legs' }, air: { name: 'In the air', skill: 'angle' }, landing: { name: 'Landing', skill: 'landing' } } as const;
export type Part = keyof typeof PARTS;
export type Skill = (typeof PARTS)[Part]['skill'];
const KEYS = Object.keys(PARTS) as Part[];

/** What Astra thinks of all jumps together. An opinion from still pictures: nothing in it is measured. `best` counts from 0. */
export interface Study { marks: Record<Part, number>[]; best: number; why: string; change: string; part: Part; drill: string; cue: string }
const mark = z.number().int().min(0).max(4), says = z.string().min(1).max(220);
const Answer = z.object({ study: z.object({ marks: z.array(z.object({ arms: mark, dip: mark, takeoff: mark, air: mark, landing: mark })), best: z.number().int().min(0), why: says, change: says, part: z.enum(KEYS as [Part, ...Part[]]), drill: says, cue: says }) });

/** One sheet of pictures, as /api/study takes it. */
export interface Sheet { jpeg: string; pictures: { t: number }[] }
/** One jump of the film. Lengths are in body heights, so a height that is typed later needs no second look at the film. */
export interface Found { clip: JumpClip; length: number | null; off: number; times: MoveTimes; sheets: Promise<Sheet[]> }

/** Stands in while nobody has typed a height. Only the length in body heights is shown then. */
const SOME_HEIGHT = 175;
/** More do not fit on the runway or in one question. */
export const MOST = 6;
/** The small pictures kept while the film plays: wide enough for Astra, and enough of them for the longest jump. */
const WIDE = 800, KEPT_MS = 5200;

interface Kept { t: number; c: OffscreenCanvas }

/** The pictures Astra gets of one jump: cut to where the body was, on sheets of four by three. */
async function sheetsOf(kept: Kept[], clip: JumpClip, times: MoveTimes, aspect: number): Promise<Sheet[]> {
  const from = clip.frames[0].t, last = clip.frames[clip.frames.length - 1].t, all = kept.filter((k) => k.t >= from - 1 && k.t <= last + 1);
  if (all.length < 8) return [];
  const chosen = new Set<Kept>();
  for (const s of closer(plan(times, last - from + 1)).shots) chosen.add(all.reduce((a, b) => (Math.abs(b.t - from - s.t) < Math.abs(a.t - from - s.t) ? b : a)));
  let x0 = aspect, x1 = 0, y0 = 1, y1 = 0;
  for (const { picture: p } of clip.frames) for (let i = 0; p && i < p.length; i += 3) if (p[i + 2] > 0.4) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
  const high = all[0].c.height, left = Math.max(0, x0 - 0.12) * high, top = Math.max(0, y0 - 0.14) * high, w = Math.min(aspect, x1 + 0.12) * high - left, h = Math.min(1, y1 + 0.08) * high - top;
  const k = SIZE / Math.max(w, h), cw = Math.round(w * k), ch = Math.round(h * k), list = [...chosen].sort((a, b) => a.t - b.t), out: Sheet[] = [], each = ACROSS * DOWN;
  for (let s = 0; s < list.length; s += each) {
    const part = list.slice(s, s + each), c = new OffscreenCanvas(ACROSS * (cw + GAP) - GAP, Math.ceil(part.length / ACROSS) * (ch + GAP) - GAP), g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
    part.forEach((p, i) => g.drawImage(p.c, left, top, w, h, (i % ACROSS) * (cw + GAP), Math.floor(i / ACROSS) * (ch + GAP), cw, ch));
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
    const jpeg = await new Promise<string>((done, no) => { const r = new FileReader(); r.onload = () => done(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
    out.push({ jpeg, pictures: part.map((p) => ({ t: Math.round(p.t - from) })) });
  }
  return out;
}

const once = (el: HTMLVideoElement, name: string, signal: AbortSignal) => new Promise<void>((done, no) => {
  const stop = new AbortController(), end = (f: () => void) => { stop.abort(); f(); };
  el.addEventListener(name, () => end(done), { signal: stop.signal });
  el.addEventListener('error', () => end(() => no(new Error('no-film'))), { signal: stop.signal });
  signal.addEventListener('abort', () => end(() => no(signal.reason)), { signal: stop.signal });
});

export interface Reading {
  /** One picture was looked at. `f` is null when nobody was seen. */
  frame(f: PoseFrame | null): void;
  /** How much of the film has been looked at, 0 to 1, and the time in it in seconds. */
  at(part: number, seconds: number, whole: number): void;
  jump(j: Found): void;
}

/**
 * Plays the film as fast as the tracker can follow and gives back every jump. Playing and not jumping from picture to picture:
 * a film from a browser has few whole pictures in it, and then every step has to start far back.
 */
export async function readFilm(video: HTMLVideoElement, blob: Blob, heightCm: number | null, on: Reading, signal: AbortSignal): Promise<{ pictures: number; seen: number; ms: number }> {
  const began = performance.now(), used = heightCm ?? SOME_HEIGHT;
  video.src = URL.createObjectURL(blob); video.muted = true; video.playsInline = true; video.preload = 'auto';
  await once(video, 'loadeddata', signal);
  if (!video.videoWidth) throw new Error('no-film');
  // A film straight from a recorder does not know how long it is, until somebody goes to its end.
  if (!Number.isFinite(video.duration)) { video.currentTime = 1e7; await once(video, 'seeked', signal); }
  const whole = Number.isFinite(video.duration) ? video.duration : video.currentTime;
  if (video.currentTime > 0) { video.currentTime = 0; await once(video, 'seeked', signal); }

  const jumps = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: used }), aspect = video.videoWidth / video.videoHeight, kept: Kept[] = [], spare: OffscreenCanvas[] = [];
  jumps.begin(0);
  let sent = 0, back = 0, missed = 0, shown = 0, count = 0, calm = 0, ends = () => {};
  const watch = await createPoseWatcher('full', (f) => {
    back++;
    if (signal.aborted) return;
    on.frame(f);
    const clip = f && count < MOST ? jumps.push(f) : null;
    if (clip) {
      count++;
      const zero = clip.frames[0].t, r = clip.rep, times: MoveTimes = { start: r.start - zero, bottom: r.bottom - zero, takeoff: clip.takeoff - zero, top: clip.top - zero, land: clip.land - zero, end: r.end - zero };
      on.jump({ clip, length: r.distanceCm == null ? null : r.distanceCm / used, off: (clip.distanceErrorCm ?? 0) / used, times, sheets: sheetsOf([...kept], clip, times, aspect).catch(() => []) });
    }
  });
  signal.throwIfAborted();
  const each = (_: number, m: VideoFrameCallbackMetadata) => {
    if (signal.aborted) return;
    const t = m.mediaTime * 1000 + 1;
    if (shown) missed += Math.max(0, m.presentedFrames - shown - 1);
    shown = m.presentedFrames;
    while (kept.length && kept[0].t < t - KEPT_MS) spare.push(kept.shift()!.c);
    const c = spare.pop() ?? new OffscreenCanvas(WIDE, Math.round(WIDE / aspect));
    c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height); kept.push({ t, c });
    sent++; watch(video, t);
    on.at(Math.min(1, m.mediaTime / whole), m.mediaTime, whole);
    // As fast as every picture is still looked at.
    const late = sent - back > 2;
    if (late) { video.playbackRate = Math.max(0.5, video.playbackRate * 0.8); calm = 0; back = sent - 1; } else if (++calm > 20) { video.playbackRate = Math.min(4, video.playbackRate * 1.12); calm = 0; }
    video.requestVideoFrameCallback(each);
  };
  video.requestVideoFrameCallback(each);
  const over = once(video, 'ended', signal);
  await video.play();
  await over;
  await new Promise<void>((done) => { ends = done; setTimeout(ends, 250); });
  on.at(1, whole, whole);
  Object.assign(window, { __read: { sent, missed, rate: video.playbackRate } });
  return { pictures: sent, seen: back, ms: performance.now() - began };
}

/** Shows Astra the small pictures of all jumps at once. They leave this Mac here, so the page says so before. Null when there is no answer, and then the measured part stands alone. */
export async function askStudy(jumps: Found[], signal: AbortSignal): Promise<Study | null> {
  try {
    const body = { jumps: await Promise.all(jumps.map(async (j) => ({ times: j.times, sheets: await j.sheets }))) };
    if (body.jumps.some((j) => !j.sheets.length)) return null;
    const r = await fetch('/api/study', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(55_000)]) });
    if (!r.ok) return null;
    const { study } = Answer.parse(await r.json());
    return study.marks.length === jumps.length && study.best < jumps.length ? study : null;
  } catch { return null; }
}

/** Two jumps are equally far when either could be the longer one. */
export const equal = (a: Found, b: Found) => a.length !== null && b.length !== null && Math.abs(a.length - b.length) <= a.off + b.off;
/** The furthest jump and all that went equally far, as places in the list. Empty when none has a distance. */
export function furthest(all: Found[]): number[] {
  const top = all.reduce<Found | null>((m, j) => (j.length !== null && (m?.length ?? 0) < j.length ? j : m), null);
  return top ? all.flatMap((j, i) => (equal(j, top) ? [i] : [])) : [];
}
