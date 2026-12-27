import { currentLesson, finishGraded, newProgress, starsFor, statusOf, type Progress } from '../learn';
import type { PoseFrame } from '../types';
import { COURSES, fullCheck } from './courses';
import { gradeSet } from './grade';
import { SKILLS, skillOf } from './skills';
import type { FormActions, FormLesson, FormState, Skill, SkillInfo } from './types';

/** An open camera that can record. Made by film.ts, or by a test. Frame times start at 0 with the recording. */
export interface Camera {
  video: HTMLVideoElement;
  /** Every tracked picture, or null when no whole body is in view. */
  onFrame(tell: (frame: PoseFrame | null) => void): void;
  record(): void;
  /** Ends the recording: the tracked frames, and the film as a link for this page. */
  stop(): Promise<{ frames: PoseFrame[]; film: string | null }>;
  close(): void;
}
export interface FilmTools {
  open(): Promise<Camera>;
  read(file: File, tell: (done: number, soFar: PoseFrame[]) => void, stopped: () => boolean): Promise<{ frames: PoseFrame[]; film: string | null }>;
}
export interface FormOptions { progress?: Progress; save(p: Progress): boolean | void; tools: FilmTools; skill?: string; today?: () => Date }

const COUNT = 3, MOST_SECONDS = 60;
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

  constructor(private o: FormOptions) { this.now = this.home(o.progress ?? newProgress(), skillOf(o.skill ?? '') ?? SKILLS[0]); }

  get state() { return this.now; }
  subscribe(tell: (s: FormState) => void) { this.listeners.add(tell); tell(this.now); return () => { this.listeners.delete(tell); }; }
  /** The body in the camera right now, for the 3D athlete. */
  onLive(tell: (f: PoseFrame | null) => void) { this.live.add(tell); return () => { this.live.delete(tell); }; }

  private set(next: FormState) { this.now = next; for (const tell of this.listeners) { if (this.now !== next) break; tell(next); } }
  private patch<P extends FormState['phase']>(phase: P, part: Partial<Of<P>>) { if (this.now.phase === phase) this.set({ ...this.now, ...part } as FormState); }

  private info(p: Progress, s: Skill): SkillInfo {
    const path = COURSES[s.id], best = [...path.filter((l) => l.stats.length > 1).map((l) => l.id), `${s.id}-check`].map((id) => p.lessons[id]?.best ?? 0);
    return { id: s.id, name: s.name, group: s.group, noun: s.noun, setup: s.setup, done: path.filter((l) => starsFor(p, l.id) > 0).length, total: path.length, best: Math.max(...best) || null };
  }
  private home(progress: Progress, skill: Skill, message: string | null = null): FormState {
    const path = COURSES[skill.id];
    return {
      phase: 'home', progress, message, skills: SKILLS.map((s) => this.info(progress, s)), skill: this.info(progress, skill),
      path: path.map((lesson) => ({ lesson, status: statusOf(progress, lesson.id, path), stars: starsFor(progress, lesson.id) })),
      current: currentLesson(progress, path)?.id ?? null,
    };
  }
  private leave() { this.step++; clearInterval(this.timer); this.camera?.close(); this.camera = null; if (this.now.phase === 'result' && this.now.film) URL.revokeObjectURL(this.now.film); }
  private open(lesson: FormLesson, message: string | null = null) { const p = this.now.progress; this.set({ phase: 'lesson', progress: p, message, skill: this.info(p, skillOf(lesson.skill)!), lesson }); }

  pick(id: string) { const s = skillOf(id); if (s) { this.leave(); this.set(this.home(this.now.progress, s)); } }
  choose(id: string) {
    const path = COURSES[this.now.skill.id], lesson = path.find((l) => l.id === id);
    if (!lesson) return;
    if (statusOf(this.now.progress, id, path) === 'locked') return this.patch('home', { message: 'Finish the lesson before it first.' });
    this.leave(); this.open(lesson);
  }
  check() { this.leave(); this.open(fullCheck(skillOf(this.now.skill.id)!)); }
  again() { if ('lesson' in this.now) { const { lesson } = this.now; this.leave(); this.open(lesson); } }
  next() { if (this.now.phase !== 'result') return; const { next } = this.now; this.leave(); if (next) this.open(next); else this.pick(this.now.skill.id); }
  back() { this.pick(this.now.skill.id); }

  async openCamera() {
    if (!('lesson' in this.now)) return;
    this.leave();
    const { progress, skill, lesson } = this.now, step = this.step;
    this.set({ phase: 'record', progress, skill, lesson, message: null, video: null, camera: 'starting', countdown: null, seconds: null, inView: false, found: 0 });
    try {
      const camera = await this.o.tools.open();
      if (step !== this.step) return camera.close();
      this.camera = camera;
      camera.onFrame((f) => { for (const tell of this.live) tell(f); if (this.now.phase === 'record' && this.now.inView !== !!f) this.patch('record', { inView: !!f }); });
      this.patch('record', { camera: 'on', video: camera.video });
    } catch {
      if (step === this.step) this.patch('record', { camera: 'blocked', message: 'The camera did not open. Allow it in the browser, or pick a clip.' });
    }
  }
  record() {
    if (this.now.phase !== 'record' || this.now.camera !== 'on' || this.now.countdown !== null || this.now.seconds !== null) return;
    let left = COUNT;
    this.patch('record', { countdown: left });
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (this.now.phase !== 'record') return;
      if (this.now.seconds !== null) { if (this.now.seconds + 1 >= MOST_SECONDS) return void this.stop(); return this.patch('record', { seconds: this.now.seconds + 1 }); }
      left--;
      if (left > 0) return this.patch('record', { countdown: left });
      this.camera!.record(); this.patch('record', { countdown: null, seconds: 0 });
    }, 1000);
  }
  async stop() {
    if (this.now.phase !== 'record' || this.now.seconds === null || !this.camera) return;
    const { progress, skill, lesson } = this.now, { camera } = this;
    clearInterval(this.timer);
    this.set({ phase: 'reading', progress, skill, lesson, message: null, done: 0, found: 0 });
    const step = this.step, got = await camera.stop();
    if (step !== this.step) return;
    camera.close(); this.camera = null;
    this.grade(got.frames, got.film);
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
      }, () => step !== this.step);
      if (step === this.step) this.grade(got.frames, got.film);
    } catch { if (step === this.step) this.open(lesson, 'This film could not be read. Try an MP4 or MOV from your phone.'); }
  }

  /** Grades tracked frames. Also used for made-up films in tests and in the demo. */
  grade(frames: PoseFrame[], film: string | null) {
    if (!('lesson' in this.now)) return;
    const { lesson } = this.now, skill = skillOf(lesson.skill)!, path = COURSES[skill.id], onPath = path.some((l) => l.id === lesson.id);
    const attempts = skill.find(frames), g = gradeSet(attempts, lesson.stats, skill.stats);
    const { progress, earned } = finishGraded(this.now.progress, lesson, g.points, lesson.attempts, this.o.today?.() ?? new Date(), onPath ? path : null);
    const saved = earned.measured ? this.o.save(progress) : true, at = path.findIndex((l) => l.id === lesson.id);
    const next = onPath && earned.stars > 0 ? path[at + 1] ?? null : null;
    this.set({
      phase: 'result', progress, skill: this.info(progress, skill), lesson, attempts: g.graded, score: g.score, earned, rows: g.rows, fix: g.fix, good: g.good, next, film,
      message: !attempts.length ? `No ${skill.noun[1]} found in this film. ${skill.setup}` : saved === false ? 'Your progress could not be saved. The result is still here.' : null,
    });
  }
}
