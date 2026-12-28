import { currentLesson, finishGraded, newProgress, starsFor, statusOf, type Progress } from '../learn';
import type { AirSample, HeadStatus } from '../head';
import type { PoseFrame } from '../types';
import { MOVES, type MoveId } from '../moves';
import { feedback } from './corrections';
import { repReader } from './find';
import { distanceStat, distanceValue } from './distance';
import { newMatch, nextTurn, scoreTurn, type Match } from './competition';
import { AIR_STATS, airValues } from './airpods';
import type { BestStore } from './best';
import { COURSES, fullCheck } from './courses';
import { pathId, realOf } from './build';
import { gradeOne, gradeSet } from './grade';
import { playerOf } from './players';
import { SKILLS, skillOf } from './skills';
import type { AirPlace, CameraChoice, Extra, FormActions, FormLesson, FormState, Skill, SkillInfo } from './types';

/** An open camera that can record. Made by film.ts, or by a test. Frame times start at 0 with the recording. */
export interface Camera {
  video: HTMLVideoElement;
  /** Every tracked picture, or null when no whole body is in view. */
  onFrame(tell: (frame: PoseFrame | null) => void): void;
  record(): void;
  /**
   * Ends the recording: the tracked frames, and the film as a link for this page. Never fails: with a lost camera it gives what there is.
   * `start` is the moment on performance.now() that is 0 in the frames, so AirPod readings can join them.
   */
  stop(): Promise<{ frames: PoseFrame[]; film: string | null; start?: number }>;
  close(): void;
  /** Tells at once and after every change. `hint` is one plain line for the player, or null when all is well. */
  onChange?(tell: (c: { cameras: CameraChoice[]; cameraId: string | null; hint: string | null }) => void): void;
  use?(id: string): Promise<void>;
  /** True while it still looks for the best picture. The countdown waits for it. */
  busy?(): boolean;
}
export interface FilmTools {
  /** Loads the body tracker ahead of time. */
  warm?(): void;
  open(skill?: string): Promise<Camera>;
  read(file: File, tell: (done: number, soFar: PoseFrame[]) => void, stopped: () => boolean, skill?: string): Promise<{ frames: PoseFrame[]; film: string | null }>;
}
/** AirPods motion from the Mac bridge. Made by airpods.ts. Times are on performance.now(). */
export interface AirTools {
  onStatus(tell: (s: HeadStatus) => void): () => void;
  between(from: number, to: number): AirSample[];
  connect(): void;
  close(): void;
}
export interface FormOptions {
  progress?: Progress; save(p: Progress): boolean | void; tools: FilmTools; skill?: string; today?: () => Date;
  height?: number | null; saveHeight?(cm: number | null): void;
  /** The player being copied, by id. */
  player?: string | null; savePlayer?(id: string | null): void;
  best?: BestStore;
  air?: AirTools;
}
/** A camera problem that the player can solve. Its message is shown as it is. */
export class CameraProblem extends Error {}

const COUNT = 3, MOST_SECONDS = 60, MAX_CAMERA_WAIT = 12;
// A custom course has its own progress key. The camera and counter must
// receive the underlying movement, including on the full-course check.
const requested = (id: string) => skillOf(id.startsWith('go:') ? pathId(id.slice(3)) : id);
const movement = (id: string) => realOf(id.startsWith('go:') && !id.includes('#') ? COURSES[id].at(-1)?.skill ?? id : id);
const pathKey = (id: string) => id.startsWith('go:') ? id.split('#')[0] : id;

/** While it records, look for finished attempts this often, in milliseconds. */
const LOOK_EVERY = 1200;
export const HEIGHTS = [90, 220] as const;
const goodHeight = (cm: number | null | undefined) => (cm != null && Number.isFinite(cm) && cm >= HEIGHTS[0] && cm <= HEIGHTS[1] ? Math.round(cm) : null);
type Of<P extends FormState['phase']> = Extract<FormState, { phase: P }>;

/** Runs the app: pick a movement, a lesson, record or pick a clip, and the grade. Screens draw `state` and call the actions. */
export class FormSession implements FormActions {
  private now: FormState;
  private listeners = new Set<(s: FormState) => void>();
  private camera: Camera | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private live = new Set<(f: PoseFrame | null) => void>();
  /** Grows with every new step, so an answer that comes late from an earlier step is thrown away. */
  private step = 0;
  private height: number | null;
  private player: string | null;
  private airpods: { status: HeadStatus; place: AirPlace | null } = { status: 'off', place: null };
  /** Tracked pictures of the recording so far, to count along. */
  private match?: Match;
  private matchHeights: [number | null, number | null] = [null, null];
  private get stature() { return this.match ? this.matchHeights[this.match.player] : this.height; }
  private soFar: PoseFrame[] | null = null;
  private reader: ReturnType<typeof repReader> | null = null;

  constructor(private o: FormOptions) {
    this.height = goodHeight(o.height); this.player = playerOf(o.player ?? '')?.id ?? null;
    this.now = this.home(o.progress ?? newProgress(), requested(o.skill ?? '') ?? SKILLS[0]);
    o.air?.onStatus((status) => { this.airpods = { ...this.airpods, status }; if (this.airpods.place) this.set(this.now); });
  }

  get state() { return this.now; }
  subscribe(tell: (s: FormState) => void) { this.listeners.add(tell); tell(this.now); return () => { this.listeners.delete(tell); }; }
  /** The body in the camera right now, for the 3D athlete. */
  onLive(tell: (f: PoseFrame | null) => void) { this.live.add(tell); return () => { this.live.delete(tell); }; }

  private set(state: FormState) { const next = { ...state, match: this.match, height: this.stature, airpods: this.airpods, player: this.player } as FormState; this.now = next; for (const tell of this.listeners) { if (this.now !== next) break; tell(next); } }
  private patch<P extends FormState['phase']>(phase: P, part: Partial<Of<P>>) { if (this.now.phase === phase) this.set({ ...this.now, ...part } as FormState); }

  private info(p: Progress, s: Skill): SkillInfo {
    const path = COURSES[s.id], best = [...path.filter((l) => l.stats.length > 1).map((l) => l.id), `${s.id}-check`].map((id) => p.lessons[id]?.best ?? 0);
    return { id: s.id, name: s.name, group: s.group, noun: s.noun, setup: s.setup, done: path.filter((l) => starsFor(p, l.id) > 0).length, total: path.length, best: Math.max(...best) || null };
  }
  private home(progress: Progress, skill: Skill, message: string | null = null): FormState {
    const path = COURSES[skill.id];
    return {
      phase: 'home', progress, message, height: this.height, airpods: this.airpods, player: this.player, skills: SKILLS.map((s) => this.info(progress, s)), skill: this.info(progress, skill),
      path: path.map((lesson) => ({ lesson, status: statusOf(progress, lesson.id, path), stars: starsFor(progress, lesson.id) })),
      current: currentLesson(progress, path)?.id ?? null,
    };
  }
  private closeCamera() {
    const camera = this.camera;
    this.camera = null; this.soFar = null; this.reader = null;
    try { camera?.close(); } catch { /* A disconnected device can already be gone. */ }
  }
  private leave() {
    this.step++; clearInterval(this.timer); this.closeCamera();
    if (this.now.phase === 'result' && this.now.film) URL.revokeObjectURL(this.now.film);
  }
  private blocked(message: string) {
    this.leave();
    this.patch('record', { camera: 'blocked', message, countdown: null, seconds: null, inView: false, video: null, hint: null });
  }
  private open(lesson: FormLesson, message: string | null = null) {
    this.o.tools.warm?.();
    const p = this.now.progress, own = COURSES[lesson.skill].find((l) => l.id === lesson.id) ?? fullCheck(skillOf(lesson.skill)!);
    // "Quick like Klay" stays with Klay. Every other lesson of this movement shows the player that is being copied.
    const pro = this.player && playerOf(this.player)!.skills.includes(movement(lesson.skill)) && !own.title.includes(' like ') ? this.player : own.pro;
    this.set({ phase: 'lesson', progress: p, message, skill: this.info(p, skillOf(lesson.skill)!), lesson: { ...lesson, pro } });
  }

  compete(id: string) {
    const match = newMatch(id), skill = skillOf(id);
    if (!match || !skill) return;
    this.leave();
    this.matchHeights = [null, null];
    this.match = match;
    this.open(fullCheck(skill));
  }
  passTurn() {
    if (this.now.phase !== 'result' || !this.match) return;
    const next = nextTurn(this.match);
    if (next === this.match) return;
    this.leave();
    this.match = next;
    this.open(fullCheck(skillOf(next.event.id)!));
  }
  pick(id: string) { const s = requested(id); if (s) { this.leave(); this.match = undefined; this.set(this.home(this.now.progress, s)); } }
  choose(id: string) {
    const path = COURSES[this.now.skill.id], lesson = path.find((l) => l.id === id);
    if (!lesson) return;
    if (statusOf(this.now.progress, id, path) === 'locked') return this.patch('home', { message: 'Finish the lesson before it first.' });
    this.leave(); this.open(lesson);
  }
  /** Opens the camera right away. A clip can still be picked from there. */
  check(camera = true) { this.leave(); this.open(fullCheck(skillOf(this.now.skill.id)!)); if (camera) void this.openCamera(); }
  again() { if (this.match?.marks[this.match.player]) return; if ('lesson' in this.now) { const { lesson } = this.now; this.leave(); this.open(lesson); } }
  next() { if (this.now.phase !== 'result') return; const { next } = this.now; this.leave(); if (next) this.open(next); else this.back(); }
  back() { this.pick(pathKey(this.now.skill.id)); }
  copy(id: string | null) {
    this.player = playerOf(id ?? '')?.id ?? null; this.o.savePlayer?.(this.player);
    if (this.now.phase === 'lesson') this.open(this.now.lesson); else this.set(this.now);
  }
  setHeight(cm: number | null) {
    if (this.match) this.matchHeights[this.match.player] = goodHeight(cm);
    else { this.height = goodHeight(cm); this.o.saveHeight?.(this.height); }
    this.set(this.now);
  }
  wear(place: AirPlace | null) {
    this.airpods = { ...this.airpods, place };
    if (place) this.o.air?.connect(); else this.o.air?.close();
    this.set(this.now);
  }
  useCamera(id: string) {
    const step = this.step;
    void this.camera?.use?.(id).catch(() => {
      if (step === this.step) this.patch('record', { hint: 'This camera did not start. Try another one.' });
    });
  }

  async openCamera() {
    if (!('lesson' in this.now)) return;
    this.leave();
    const { progress, skill, lesson } = this.now, step = this.step;
    this.set({ phase: 'record', progress, skill, lesson, message: null, video: null, camera: 'starting', countdown: null, seconds: null, inView: false, found: 0 });
    try {
      const camera = await this.o.tools.open(movement(lesson.skill));
      if (step !== this.step) return camera.close();
      this.camera = camera;
      const stats = skillOf(skill.id)!.stats;
      camera.onFrame((f) => {
        if (step !== this.step || camera !== this.camera || this.now.phase !== 'record') return;
        for (const tell of this.live) tell(f);
        if (f && this.soFar) {
          this.soFar.push(f);
          const attempt = this.reader?.push(f);
          if (attempt) {
            const result = feedback(attempt, stats);
            this.patch('record', { inView: true, found: this.now.found + 1,
              clean: (this.now.clean ?? 0) + Number(result.clean),
              unverified: (this.now.unverified ?? 0) + Number(!result.clean && !result.correction),
              correction: result.correction });
            return;
          }
        }
        if (this.now.inView !== !!f) this.patch('record', { inView: !!f, correction: null });
      });
      camera.onChange?.((c) => { if (step === this.step) this.patch('record', c); });
      this.patch('record', { camera: 'on', video: camera.video });
    } catch (e) {
      if (step === this.step) this.blocked(e instanceof CameraProblem ? e.message : 'The camera did not open. Try again, or upload a clip.');
    }
  }
  record() {
    if (this.now.phase !== 'record' || this.now.camera !== 'on' || this.now.countdown !== null || this.now.seconds !== null) return;
    const skill = skillOf(this.now.lesson.skill)!;
    const id = movement(skill.id), move = skill.group === 'Strength' ? MOVES[id as MoveId] : undefined;
    let left = COUNT, looked = 0, waiting = 0;
    this.patch('record', { countdown: left });
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (this.now.phase !== 'record') return;
      if (this.now.seconds !== null) {
        const seconds = this.now.seconds + 1;
        if (seconds >= MOST_SECONDS) return void this.stop();
        if (!this.reader && ++looked * 1000 >= LOOK_EVERY) {
          looked = 0;
          const attempts = skill.find(this.soFar ?? [], { height: this.stature });
          const found = attempts.length, last = attempts.at(-1);
          if (last && found > this.now.found) {
            const { correction } = feedback(last, skill.stats);
            return this.patch('record', { seconds, found, correction });
          }
        }
        return this.patch('record', { seconds });
      }
      if (left > 1 || !this.camera?.busy?.()) left--;
      else if (++waiting >= MAX_CAMERA_WAIT) return this.blocked('The camera stopped responding. Try again or upload a clip.');
      if (left > 0) return this.patch('record', { countdown: left });
      this.soFar = [];
      this.reader = move?.kind === 'reps' ? repReader(move, id) : null;
      try { this.camera!.record(); }
      catch { return this.blocked('Recording could not start. Try again or upload a clip.'); }
      this.patch('record', { countdown: null, seconds: 0, clean: this.reader ? 0 : undefined, correction: null });
    }, 1000);
  }
  async stop() {
    if (this.now.phase !== 'record' || this.now.seconds === null || !this.camera) return;
    const { progress, skill, lesson } = this.now, { camera } = this;
    clearInterval(this.timer);
    this.set({ phase: 'reading', progress, skill, lesson, message: null, done: 0, found: 0 });
    // A camera that drops out at the end still leaves the pictures that were tracked.
    const step = this.step, seen = this.soFar ?? [];
    let got: Awaited<ReturnType<Camera['stop']>>;
    try { got = await camera.stop(); } catch { got = { frames: seen, film: null }; }
    if (step !== this.step) { if (got.film) URL.revokeObjectURL(got.film); return; }
    this.closeCamera();
    const { start, frames } = got, worn = this.airpods.place;
    const air = start !== undefined && worn && frames.length ? (this.o.air?.between(start, start + frames[frames.length - 1].t + 500) ?? []).map((s) => ({ ...s, t: s.t - start })) : [];
    this.grade(frames, got.film, { air, place: worn });
  }
  async clip(file: File) {
    if (!('lesson' in this.now)) return;
    const { progress, skill, lesson } = this.now;
    this.leave();
    const step = this.step, find = skillOf(lesson.skill)!.find;
    this.set({ phase: 'reading', progress, skill, lesson, message: null, done: 0, found: 0 });
    try {
      let looked = 0;
      const got = await this.o.tools.read(file, (done, soFar) => {
        if (step !== this.step) return;
        const found = done - looked > 0.08 ? find(soFar).length : null;
        if (found !== null) looked = done;
        this.patch('reading', found === null ? { done } : { done, found });
      }, () => step !== this.step, movement(lesson.skill));
      if (step === this.step) this.grade(got.frames, got.film); else if (got.film) URL.revokeObjectURL(got.film);
    } catch { if (step === this.step) this.open(lesson, 'This film could not be read. Try an MP4 or MOV from your phone.'); }
  }

  /** Grades tracked frames. Also used for made-up films in tests and in the demo. */
  grade(frames: PoseFrame[], film: string | null, more: Extra = {}) {
    if (!('lesson' in this.now)) return;
    const { lesson } = this.now, skill = skillOf(lesson.skill)!, path = COURSES[skill.id], onPath = path.some((l) => l.id === lesson.id);
    const attempts = skill.find(frames, { height: this.stature, ...more }), { air, place } = more;
    const id = movement(skill.id), range = distanceStat(id);
    for (const a of attempts) a.values[range.id] = distanceValue(a);
    if (air?.length && place) for (const a of attempts) Object.assign(a.values, airValues(a, air, place));
    const g = gradeSet(attempts, lesson.stats, [...skill.stats, range, ...AIR_STATS]), best = this.match ? null : this.o.best?.load(skill.id) ?? null;
    // Every check counts for the best attempt, whatever the lesson was about.
    const whole = skill.stats.filter((s) => s.points > 0), top = attempts.map((attempt) => ({ attempt, score: gradeOne(attempt, whole).score ?? -1 })).sort((a, b) => b.score - a.score)[0];
    if (!this.match && top && top.score > (best?.score ?? 0)) this.o.best?.save(skill.id, top);
    const { progress, earned } = finishGraded(this.now.progress, lesson, g.points, lesson.attempts, this.o.today?.() ?? new Date(), onPath ? path : null);
    const reviews = attempts.map(a => feedback(a, skill.stats));
    const clean = skill.group === 'Strength' && MOVES[id as MoveId]?.kind === 'reps'
      ? reviews.filter(r => r.clean).length : undefined;
    const unverified = reviews.filter(r => !r.clean && !r.correction).length;
    let saved = true;
    if (this.match) this.match = scoreTurn(this.match, g.graded);
    else if (earned.measured) {
      try { saved = this.o.save(progress) !== false; } catch { saved = false; }
    }
    const at = path.findIndex((l) => l.id === lesson.id);
    const next = onPath && earned.stars > 0 ? path[at + 1] ?? null : null;
    this.set({
      phase: 'result', progress: this.match ? this.now.progress : progress, skill: this.info(this.match ? this.now.progress : progress, skill), lesson, attempts: g.graded, clean, unverified, corrections: reviews.map(r => r.correction), score: g.score, earned, rows: g.rows, fix: g.fix, good: g.good, best, next, film,
      message: !attempts.length ? `No ${skill.noun[1]} found in this film. ${skill.setup}`
        : g.score === null ? `Only ${g.rows.filter((r) => r.stat.points && r.you !== null).length} of ${lesson.stats.length} checks could be seen from there. ${skill.setup}`
        : saved === false ? 'Your progress could not be saved. The result is still here.' : null,
    });
  }
}
