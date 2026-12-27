// A whole film in, every jump in it out: measured, with small pictures of each for Astra. Everything here runs in the page.
import { z } from 'zod';
import { delegateFor } from './app/track';
import { FrameClock } from './camera';
import type { JumpClip } from './contract';
import { JumpWatcher } from './jump';
import { createPoseWatcher, FloorTracker } from './pose';
import type { ToWorker } from './pose-worker';
import { ACROSS, closer, DOWN, GAP, plan, SIZE, type MoveTimes } from './shots';
import type { PoseFrame } from './types';
import { openWebm, type Webm } from './webm';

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
  /** One picture was looked at. `f` is null when nobody was seen. `picture` is that picture itself, only during this call, when the film is not playing. */
  frame(f: PoseFrame | null, picture?: CanvasImageSource): void;
  /** How much of the film has been looked at, 0 to 1, and the time in it in seconds. */
  at(part: number, seconds: number, whole: number): void;
  jump(j: Found): void;
}

/** How often a fresh look starts and how long it lasts, in ms. The best one started this long before the take-off, and none counts that started much earlier or later. */
const EVERY = 300, LASTS = 3600, BEFORE = 1050, FURTHEST = 600;
/**
 * The jumps of a whole film. Between two jumps the player walks back and stands nearer or further away, and then what was seen long before
 * a jump makes it look too short: 90 cm instead of 136 in one real film. So each jump is measured only with the second before its take-off.
 */
export class FilmJumps {
  private looks: { from: number; w: JumpWatcher }[] = [];
  private best: { clip: JumpClip; miss: number; at: number } | null = null;
  constructor(private readonly heightCm: number) {}
  push(f: PoseFrame): JumpClip | null {
    if (!this.looks.length || f.t >= this.looks[this.looks.length - 1].from + EVERY) { const w = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: this.heightCm }); w.begin(0); this.looks.push({ from: f.t, w }); }
    while (this.looks[0].from < f.t - LASTS) this.looks.shift();
    for (const { from, w } of this.looks) {
      const clip = w.push(f), miss = clip ? Math.abs(clip.takeoff - from - BEFORE) : Infinity;
      if (clip && miss < FURTHEST && miss < (this.best?.miss ?? Infinity)) this.best = { clip, miss, at: this.best?.at ?? f.t };
    }
    // All looks at one jump end within a few pictures.
    return this.best && f.t > this.best.at + 250 ? this.end() : null;
  }
  /** The film is over: whatever is still waiting. */
  end(): JumpClip | null { const c = this.best?.clip ?? null; this.best = null; if (c) this.looks = this.looks.filter((l) => l.from > c.takeoff); return c; }
}

/** Finds the jumps in tracked pictures, and keeps the last few pictures small, for Astra. */
function finder(aspect: number, heightCm: number | null, on: Pick<Reading, 'frame' | 'jump'>) {
  const used = heightCm ?? SOME_HEIGHT, jumps = new FilmJumps(used), kept: Kept[] = [], spare: OffscreenCanvas[] = [];
  let count = 0;
  const give = (clip: JumpClip | null) => {
    if (!clip || count >= MOST) return;
    count++;
    const zero = clip.frames[0].t, r = clip.rep, times: MoveTimes = { start: r.start - zero, bottom: r.bottom - zero, takeoff: clip.takeoff - zero, top: clip.top - zero, land: clip.land - zero, end: r.end - zero };
    on.jump({ clip, length: r.distanceCm == null ? null : r.distanceCm / used, off: (clip.distanceErrorCm ?? 0) / used, times, sheets: sheetsOf([...kept], clip, times, aspect).catch(() => []) });
  };
  return {
    keep(from: CanvasImageSource, t: number) {
      while (kept.length && kept[0].t < t - KEPT_MS) spare.push(kept.shift()!.c);
      const c = spare.pop() ?? new OffscreenCanvas(WIDE, Math.round(WIDE / aspect));
      c.getContext('2d')!.drawImage(from, 0, 0, c.width, c.height); kept.push({ t, c });
    },
    tracked(f: PoseFrame | null, picture?: CanvasImageSource) { on.frame(f, picture); if (f) give(jumps.push(f)); },
    end() { give(jumps.end()); },
  };
}

/** On the live camera, while it is being recorded. `begin` gets the page time when the recorder was started: that is the beginning of its film. */
export async function readLive(video: HTMLVideoElement, heightCm: number | null, on: Reading, signal: AbortSignal): Promise<{ begin(at: number): void; end(): void }> {
  const find = finder(video.videoWidth / video.videoHeight, heightCm, on), clock = new FrameClock(), watch = await createPoseWatcher('full', (f) => { if (!signal.aborted) find.tracked(f); });
  signal.throwIfAborted();
  let zero = Infinity;
  const each = (now: number, m: VideoFrameCallbackMetadata) => {
    if (signal.aborted) return;
    const page = clock.at(now, m), t = page === null ? 0 : page - zero + 1;
    if (t >= 1) { find.keep(video, t); watch(video, t); on.at(1, t / 1000, t / 1000); }
    video.requestVideoFrameCallback(each);
  };
  video.requestVideoFrameCallback(each);
  return { begin(at) { zero = at; }, end: find.end };
}

export interface Read { pictures: number; missed: number; ms: number; way: 'every picture' | 'played' }

/** Finds every jump in a film. The film is ready to play in `video` afterwards, on the same clock: a picture at `t` is at (t - 1) / 1000 seconds. */
export async function readFilm(video: HTMLVideoElement, blob: Blob, heightCm: number | null, on: Reading, signal: AbortSignal): Promise<Read> {
  const began = performance.now();
  video.src = URL.createObjectURL(blob); video.muted = true; video.playsInline = true; video.preload = 'auto';
  await once(video, 'loadeddata', signal);
  if (!video.videoWidth) throw new Error('no-film');
  const find = finder(video.videoWidth / video.videoHeight, heightCm, on), film = typeof VideoDecoder === 'undefined' ? null : openWebm(new Uint8Array(await blob.arrayBuffer()));
  signal.throwIfAborted();
  if (film) {
    let seen = 0;
    try { seen = await everyPicture(film, video.videoWidth / video.videoHeight, find, on, signal); find.end(); return { pictures: seen, missed: 0, ms: performance.now() - began, way: 'every picture' }; }
    catch (e) { if (signal.aborted || !(e instanceof NotThisWay)) throw e; console.warn('study: the film is played instead.', e.message); }
  }
  const plain = await played(video, find, on, signal);
  find.end();
  return { ...plain, ms: performance.now() - began, way: 'played' };
}

/** Nothing was looked at yet, so the other way can still start from the beginning. */
class NotThisWay extends Error {}

/** Takes the film apart and gives the tracker one picture after the other, as fast as it can look. None is left out. */
async function everyPicture(film: Webm, aspect: number, find: ReturnType<typeof finder>, on: Reading, signal: AbortSignal): Promise<number> {
  const setup = { codec: film.codec, optimizeForLatency: true }, whole = film.pictures[film.pictures.length - 1].ms / 1000, floor = new FloorTracker(), waiting: VideoFrame[] = [], asked: { now: number; t: number; show: VideoFrame; answer: Promise<any> }[] = [];
  if (!(await VideoDecoder.isConfigSupported(setup).catch(() => null))?.supported) throw new NotThisWay('no decoder');
  const worker = new Worker(new URL('./pose-worker.ts', import.meta.url), { type: 'module' });
  let wake = () => {}, broken: Error | null = null, seen = 0, all = false;
  const news = () => new Promise<void>((done) => { wake = done; }), fail = (e: unknown) => { broken ??= e instanceof Error ? e : new Error(String(e)); wake(); };
  const decoder = new VideoDecoder({ output(f) { waiting.push(f); wake(); }, error: fail }), stop = () => fail(signal.reason);
  signal.addEventListener('abort', stop);
  try {
    const line: ((d: any) => void)[] = [];
    const ask = (m: ToWorker, move: Transferable[] = [], ms = 15_000) => new Promise<any>((done, no) => { const late = setTimeout(() => no(new Error('The tracker does not answer.')), ms); line.push((d) => { clearTimeout(late); if (d?.error) no(new Error(d.error)); else done(d); }); worker.postMessage(m, move); });
    worker.onmessage = ({ data }) => line.shift()?.(data); worker.onerror = (e) => line.shift()?.({ error: e.message || 'The tracker did not load.' });
    try { await ask({ base: new URL('./', document.baseURI).href, model: 'full', delegate: delegateFor(navigator.userAgent) }); decoder.configure(setup); } catch (e) { throw new NotThisWay((e as Error).message); }
    void (async () => {
      for (const p of film.pictures) {
        // Only a few open pictures at a time: they are large.
        while (!broken && (decoder.decodeQueueSize > 6 || waiting.length > 6)) await new Promise((r) => setTimeout(r, 2));
        if (broken) return;
        decoder.decode(new EncodedVideoChunk({ type: p.key ? 'key' : 'delta', timestamp: Math.round(p.ms * 1000), data: p.data }));
      }
      await decoder.flush(); all = true; wake();
    })().catch(fail);
    for (;;) {
      if (broken) throw broken;
      // Two at a time, so the tracker has the next one while the page draws this one.
      while (asked.length < 2 && waiting.length) {
        const f = waiting.shift()!, now = f.timestamp / 1e6, t = now * 1000 + 1, show = f.clone();
        find.keep(f, t);
        const answer = ask({ picture: f, t }, [f]); answer.catch(() => {});
        asked.push({ now, t, show, answer });
      }
      const next = asked.shift();
      if (!next) { if (all) return seen; await news(); continue; }
      try {
        const { world, image } = await next.answer;
        seen++;
        find.tracked(world && image ? floor.place(next.t, world, image, aspect) : null, next.show);
        on.at(Math.min(1, next.now / whole), next.now, whole);
      } finally { next.show.close(); }
    }
  } finally { signal.removeEventListener('abort', stop); broken ??= new Error('over'); worker.terminate(); if (decoder.state !== 'closed') decoder.close(); for (const f of waiting) f.close(); for (const a of asked) a.show.close(); }
}

/** Plays the film as fast as the tracker can follow. Not from picture to picture: many films have few whole pictures in them, and then every step starts far back. */
async function played(video: HTMLVideoElement, find: ReturnType<typeof finder>, on: Reading, signal: AbortSignal): Promise<{ pictures: number; missed: number }> {
  // A film straight from a recorder does not know how long it is, until somebody goes to its end.
  if (!Number.isFinite(video.duration)) { video.currentTime = 1e7; await once(video, 'seeked', signal); }
  const whole = Number.isFinite(video.duration) ? video.duration : video.currentTime;
  if (video.currentTime > 0) { video.currentTime = 0; await once(video, 'seeked', signal); }
  let sent = 0, back = 0, missed = 0, shown = 0, calm = 0;
  const watch = await createPoseWatcher('full', (f) => { back++; if (!signal.aborted) find.tracked(f); });
  signal.throwIfAborted();
  const each = (_: number, m: VideoFrameCallbackMetadata) => {
    if (signal.aborted) return;
    const gone = shown ? Math.max(0, m.presentedFrames - shown - 1) : 0, t = m.mediaTime * 1000 + 1, late = sent - back > 2;
    missed += gone; shown = m.presentedFrames;
    find.keep(video, t); sent++; watch(video, t);
    on.at(Math.min(1, m.mediaTime / whole), m.mediaTime, whole);
    // As fast as every picture is still looked at.
    if (late || gone) { video.playbackRate = Math.max(0.5, video.playbackRate * 0.85); calm = 0; if (late) { missed++; back = sent - 1; } } else if (++calm > 24) { video.playbackRate = Math.min(4, video.playbackRate * 1.1); calm = 0; }
    video.requestVideoFrameCallback(each);
  };
  video.requestVideoFrameCallback(each);
  const over = once(video, 'ended', signal);
  await video.play();
  await over;
  // The tracker is still busy with the last ones.
  await new Promise((done) => setTimeout(done, 250));
  on.at(1, whole, whole);
  return { pictures: sent, missed };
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
