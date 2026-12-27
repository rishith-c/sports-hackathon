import { GameSpec, isJump, type Exercise, type JumpClip, type Rep, type RepMetrics } from '../../../web/src/contract';
import { HeadReader } from '../../../web/src/head';
import { checkFlight, JumpFinder, measureJump, type Contact } from '../../../web/src/jump';
import { dayOf, finishLesson, newProgress, readProgress, statusOf } from '../../../web/src/learn';
import type { PoseFrame } from '../../../web/src/types';
import type { BodyEvent, FromStage } from '../link';
import { inPosition, mirrored, Ready, visible } from './position';
import { PracticePlayer } from './practice';
import { Game, meets, score } from './standin/game';
import { RepCounter } from './standin/reps';
import type { CoachView, DayBest, Film, FlowActions, FlowPorts, FlowState, GoalPath, Moment, PathLesson, Step, Summary, Verdict } from './types';

/**
 * The order of everything, for the whole app. It owns the sensors and tells the 3D page, the sounds and the screens what to
 * do. Plain TypeScript: it never reads a clock or starts a timer by itself. Call tick() about ten times a second.
 */

const HOLD_MS = 2000;
/** Someone who shakes for a moment has not left. */
const GLITCH_MS = 400, LEFT_MS = 700, LOST_MS = 1500, BACK_MS = 600;
/** An answer nobody touches moves on by itself, so the player can stay where they are. */
const READ_MS = 12_000;
/** A jump was seen live, but its film did not come. Then the live frames are measured instead. */
const FILM_LATE_MS = 3500, FILM_READ_MS = 25_000;
const FROM_THE_SIDE: (keyof RepMetrics)[] = ['lowAngle', 'extendAngle', 'landAngle', 'armSwing'];
const KEYS = { progress: 'somatic.progress', paths: 'somatic.paths', open: 'somatic.open', days: 'somatic.days', history: 'somatic.history', height: 'somatic.height' };
const NO_COACH: CoachView = { state: 'off', part: 0, note: null, why: null, again: false, n: null };

/** What changes when practice is turned on, and comes back when it is turned off. */
type Profile = Pick<FlowState, 'paths' | 'path' | 'progress' | 'days' | 'history'>;

/** One lesson being played. */
interface Run {
  lesson: PathLesson;
  game: Game;
  head: HeadReader;
  ready: Ready;
  finder: JumpFinder;
  counter: RepCounter;
  player: PracticePlayer | null;
  bestStreak: number;
  /** Jumps in a row that were not side on. */
  turned: number;
  /** For each measured jump: which rules it met, and the AirPod's view. */
  verdicts: Map<number, Pick<FlowState, 'verdict' | 'check'>>;
}

export class Flow {
  state: FlowState;
  readonly actions: FlowActions;
  private readonly clock: () => number;
  private listeners = new Set<() => void>();

  private run: Run | null = null;
  private profile: Profile | null = null;
  /** Goes up when something started earlier must no longer have a say. */
  private planning = 0;
  private timers: { at: number; run: () => void }[] = [];

  private stopBody: (() => void) | null = null;
  private stopFilm: (() => void) | null = null;
  private stopAir: (() => void) | null = null;
  private stopCount: (() => void) | null = null;
  private stopCoach: (() => void) | null = null;
  private active = true;

  private seenAt = -Infinity;
  private wrongSince: number | null = null;
  private rightSince: number | null = null;
  private countAt = 0;
  private live: (Contact & { frames: PoseFrame[]; seen?: number[][]; at: number }) | null = null;
  private reading = 0;
  private restEnd = 0;
  private show: { from: number; heard: number; top: number; end: number; first: boolean; ended: number | null } | null = null;
  private held = false;

  constructor(private readonly ports: FlowPorts, options: { clock?: () => number } = {}) {
    this.clock = options.clock ?? Date.now;
    this.state = {
      step: 'goal', loaded: false, practice: false,
      paths: [], path: null, building: false, lesson: null, answered: null, progress: newProgress(), earned: null, days: [], history: [],
      pairing: { state: 'none', why: null },
      game: null, cue: null, bodyHeightCm: null, hold: 0, todo: null, count: null, measuring: false, problem: null, restLeft: null, paused: null,
      camera: 'off', airpods: 'off', trouble: { camera: null, airpods: null }, reps: [], jumps: [], jump: null, verdict: null, check: null, moment: null,
      coach: NO_COACH, before: null, newBest: false, summary: null,
    };
    this.actions = this.makeActions();
    void this.load();
  }

  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };

  /** Milliseconds until the next tick is useful. Practice needs every made-up frame. */
  get pace(): number { return this.run?.player && (this.state.step === 'setup' || this.state.step === 'jump') ? 33 : 100; }

  dispose() { this.leave(); this.planning++; this.stopCoach?.(); this.listeners.clear(); }

  private set(patch: Partial<FlowState>) {
    const s = this.state;
    if (!(Object.keys(patch) as (keyof FlowState)[]).some((k) => !Object.is(s[k], patch[k]))) return;
    this.state = { ...s, ...patch };
    for (const fn of [...this.listeners]) fn();
  }

  private after(ms: number, run: () => void) { this.timers.push({ at: this.clock() + ms, run }); }

  // Kept between sessions

  private async load() {
    const get = async (k: string) => { try { return (await this.ports.store?.get(k)) ?? null; } catch { return null; } };
    const list = <T>(text: string | null, ok: (v: T) => boolean): T[] => { try { const v = JSON.parse(text ?? '[]'); return Array.isArray(v) ? v.filter((x) => { try { return ok(x); } catch { return false; } }) : []; } catch { return []; } };
    const [progress, paths, open, days, history, height] = await Promise.all([KEYS.progress, KEYS.paths, KEYS.open, KEYS.days, KEYS.history, KEYS.height].map(get));
    const good = list<GoalPath>(paths, (p) => typeof p.id === 'string' && p.lessons.length > 0 && p.lessons.every((l) => typeof l.id === 'string' && Array.isArray(l.how) && GameSpec.safeParse(l.spec).success));
    const cm = Number(height);
    const found: Profile = {
      paths: good, path: good.find((p) => p.id === open) ?? good[good.length - 1] ?? null, progress: readProgress(progress),
      days: list<string>(days, (d) => /^\d{4}-\d{2}-\d{2}$/.test(d)), history: list<DayBest>(history, (h) => typeof h.day === 'string' && Number.isFinite(h.cm)),
    };
    const start = this.state.step === 'goal' && found.path && !this.state.practice ? { step: 'path' as Step } : {};
    if (this.state.practice) this.profile = found; else this.set(found);
    this.set({ loaded: true, bodyHeightCm: this.state.bodyHeightCm ?? (cm >= 90 && cm <= 240 ? cm : null), ...start });
    this.ports.stage({ k: 'scene', name: 'home' });
    try { if (await this.ports.coach?.paired()) this.set({ pairing: { state: 'paired', why: null } }); } catch {}
  }

  private save(what: Partial<Record<keyof typeof KEYS, string>>, always = false) {
    if (this.state.practice && !always) return;
    for (const [k, v] of Object.entries(what)) void Promise.resolve(this.ports.store?.set(KEYS[k as keyof typeof KEYS], v)).catch(() => {});
  }

  private keepPath(path: GoalPath) {
    const paths = [...this.state.paths.filter((p) => p.id !== path.id), path];
    this.set({ paths, path });
    this.save({ paths: JSON.stringify(paths), open: path.id });
  }

  // Goals

  private build(goal: string) {
    const text = goal.trim(), mine = ++this.planning;
    if (!text) return;
    this.leave();
    this.set({ step: 'building', building: true, path: null });
    const grow = (p: GoalPath) => { if (mine === this.planning) this.set({ path: p }); };
    const done = (p: GoalPath) => {
      if (mine !== this.planning) return;
      this.keepPath(p);
      this.set({ building: false });
      // The last lesson lands before the screen moves on.
      this.after(1500, () => { if (mine === this.planning && this.state.step === 'building') this.set({ step: 'path' }); });
    };
    if (this.state.practice) {
      const p = this.ports.savedPath(text);
      p.lessons.forEach((_, i) => this.after(500 + i * 450, () => (i === p.lessons.length - 1 ? done(p) : grow({ ...p, lessons: p.lessons.slice(0, i + 1) }))));
      return;
    }
    this.ports.planPath(text, grow).then(done, () => done({ ...this.ports.savedPath(text), note: 'The AI on this phone did not answer, so this is a saved path.' }));
  }

  // A lesson

  private open(lesson: PathLesson, step: 'cards' | 'setup') {
    this.leave();
    const x = lesson.spec.exercise;
    this.run = {
      lesson, game: new Game(lesson.spec), head: new HeadReader(), ready: new Ready(), finder: new JumpFinder(), counter: new RepCounter(x === 'pushup' ? 'pushup' : 'squat'),
      player: this.state.practice ? new PracticePlayer({ ...lesson.spec, airpods: lesson.place }, this.clock()) : null, bestStreak: 0, turned: 0, verdicts: new Map(),
    };
    this.set({
      step, lesson, answered: null, earned: null, summary: null, game: this.run.game.state, reps: [], jumps: [], jump: null, verdict: null, check: null, moment: null,
      cue: null, problem: null, newBest: false, before: isJump(x) ? this.bestEver(x) : null, trouble: { camera: null, airpods: null }, coach: NO_COACH,
    });
    if (step === 'setup') { this.startAir(); this.enterSetup(); } else this.showMove(x);
  }

  private showMove(x: Exercise) {
    this.ports.stage({ k: 'move', name: x });
    this.ports.stage({ k: 'scene', name: 'plan' });
  }

  private bestEver(x: Exercise): number | null {
    const all = this.state.history.filter((h) => h.exercise === x).map((h) => h.cm);
    return all.length ? Math.max(...all) : null;
  }

  /** Stops everything that belongs to a running lesson. */
  private leave() {
    if (this.run) this.ports.feel({ k: 'stop' });
    this.endCount();
    this.stopSensors();
    this.stopAir?.();
    this.stopAir = null;
    this.stopCoach?.();
    this.stopCoach = null;
    this.timers = [];
    this.run = null;
    this.live = this.show = null;
    this.reading++;
    this.set({ hold: 0, todo: null, measuring: false, paused: null, restLeft: null, camera: 'off', airpods: 'off' });
  }

  private stopSensors() {
    this.stopBody?.();
    this.stopFilm?.();
    this.stopBody = this.stopFilm = null;
    this.set({ camera: 'off' });
  }

  private startAir() {
    if (this.stopAir || !this.run) return;
    this.set({ airpods: 'looking' });
    if (this.run.player) return;
    const run = this.run;
    this.stopAir = this.ports.airpods(
      (e) => { if (this.run === run) this.onAir(e.json, this.clock()); },
      (why) => { if (this.run === run) this.set({ airpods: 'off', trouble: { ...this.state.trouble, airpods: why } }); },
    );
  }

  private startCamera() {
    const run = this.run;
    if (!run) return;
    this.seenAt = this.clock();
    if (this.stopBody) return;
    this.set({ camera: 'looking' });
    if (run.player) return;
    this.stopBody = this.ports.body(
      { exercise: run.lesson.spec.exercise, bodyHeightCm: this.state.bodyHeightCm },
      (e) => { if (this.run === run) this.onBody(e); },
      (why) => { if (this.run === run) this.set({ camera: 'off', trouble: { ...this.state.trouble, camera: why } }); },
    );
    if (isJump(run.lesson.spec.exercise)) this.stopFilm = this.ports.onFilm?.((c) => { if (this.run === run) void this.onFilm(c.uri); }) ?? null;
  }

  private enterSetup() {
    const run = this.run;
    if (!run) return;
    this.endCount();
    run.ready.reset();
    run.finder.reset();
    this.live = this.show = null;
    this.wrongSince = this.rightSince = null;
    this.set({ step: 'setup', hold: 0, todo: 'step-in', count: null, measuring: false, problem: null, restLeft: null, paused: null, jump: null, verdict: null, check: null, moment: null, newBest: false });
    this.ports.stage({ k: 'move', name: null });
    this.ports.stage({ k: 'scene', name: 'ready' });
    run.player?.ready(this.clock());
    this.startCamera();
  }

  // 3, 2, 1

  private startCount() {
    this.wrongSince = null;
    this.countTo(3);
    this.stopCount = this.ports.countdown?.((n) => this.countTo(n)) ?? null;
  }

  private countTo(n: 3 | 2 | 1 | 0) {
    if (this.state.step !== 'setup' || (this.state.count !== null && n >= this.state.count)) return;
    this.countAt = this.clock();
    if (n === 0) this.go(); else this.set({ count: n, hold: 1, todo: null });
  }

  private endCount() {
    this.stopCount?.();
    this.stopCount = null;
    this.set({ count: null });
  }

  private go() {
    const run = this.run;
    if (!run) return;
    this.stopCount = null;
    run.game.tick(this.clock());
    run.counter = new RepCounter(run.lesson.spec.exercise === 'pushup' ? 'pushup' : 'squat');
    this.wrongSince = this.rightSince = null;
    this.seenAt = this.clock();
    this.set({ step: 'jump', count: null, hold: 0, todo: null, game: run.game.state });
    this.ports.stage({ k: 'scene', name: 'play' });
    this.practiseNext();
  }

  private practiseNext() {
    const { player, lesson: { spec } } = this.run!;
    player?.go(this.clock(), this.state.reps.length, spec.sets * spec.repsPerSet);
  }

  // What the sensors say

  private onAir(json: string, t: number) {
    const run = this.run;
    if (!run || !this.active) return;
    const s = run.head.read(json, t);
    this.set({ airpods: run.head.status(t) === 'streaming' ? 'on' : 'looking' });
    // With one AirPod somewhere else nobody knows which one Apple reads, so shake and tilt only count with both in the ears.
    if (s && this.state.step === 'jump' && run.lesson.place === 'ears') run.counter.pushHead(s);
  }

  private onBody(e: BodyEvent) {
    const run = this.run, now = this.clock(), step = this.state.step;
    if (!run || !this.active || (step !== 'setup' && step !== 'jump')) return;
    const x = run.lesson.spec.exercise;
    if (visible(e)) {
      this.seenAt = now;
      this.ports.stage({ k: 'pose', f: e.frame });
      this.set({ camera: 'on', trouble: this.state.trouble.camera ? { ...this.state.trouble, camera: null } : this.state.trouble });
    } else this.set({ camera: 'looking' });

    if (step === 'setup') this.holdStill(e, x, now);
    else if (isJump(x)) {
      if (visible(e)) this.back();
      const found = visible(e) && !this.state.measuring && !this.live ? run.finder.push(e.frame, e.seen) : null;
      if (found) this.live = { ...found, at: now };
    } else this.count(e, x, now);
  }

  private holdStill(e: BodyEvent, x: Exercise, now: number) {
    const todo = this.run!.ready.look(e, x);
    if (this.state.count !== null) {
      // Getting ready to jump is allowed while it counts. Walking away is not.
      if (todo === null || todo === 'stand-still') this.wrongSince = null;
      else if (now - (this.wrongSince ??= now) > LEFT_MS) { this.endCount(); this.rightSince = this.wrongSince = null; this.set({ hold: 0, todo }); }
      return;
    }
    if (todo !== null) {
      this.wrongSince ??= now;
      if (this.rightSince === null || now - this.wrongSince > GLITCH_MS) { this.rightSince = null; this.set({ hold: 0, todo }); }
      return;
    }
    this.wrongSince = null;
    this.rightSince ??= now;
    const hold = Math.min(1, (now - this.rightSince) / HOLD_MS);
    this.set({ todo: null, hold: Math.round(hold * 25) / 25 });
    if (hold >= 1) this.startCount();
  }

  /** Push-ups and squats: every frame goes to the counter, and a player who left is waited for. */
  private count(e: BodyEvent, x: Exercise, now: number) {
    const run = this.run!;
    if (!visible(e)) return;
    if (this.state.paused) {
      if (!inPosition(e, x)) this.rightSince = null;
      else if (now - (this.rightSince ??= now) >= BACK_MS) { run.counter = new RepCounter(x === 'pushup' ? 'pushup' : 'squat'); this.wrongSince = null; this.back(); }
      return;
    }
    // Standing up in the middle of a push-up set.
    const away = x === 'pushup' && !this.level(e);
    if (!away) this.wrongSince = null;
    else if (now - (this.wrongSince ??= now) > LOST_MS) { this.rightSince = null; this.set({ paused: 'away' }); return; }
    const rep = run.counter.push(mirrored(e));
    if (rep) this.onRep(rep);
  }

  private level(e: BodyEvent): boolean {
    const j = mirrored(e).joints, tall = j[12 * 3 + 1] - j[28 * 3 + 1], long = Math.hypot(j[12 * 3] - j[28 * 3], j[12 * 3 + 2] - j[28 * 3 + 2]);
    return tall < long * 0.9;
  }

  private back() { if (this.state.paused) this.set({ paused: null }); }

  private onRep(found: Rep) {
    const run = this.run!, { spec } = run.lesson, rep = { ...found, n: this.state.reps.length + 1 }, game = run.game.onRep(rep), { broken, seen } = score(spec, rep);
    run.bestStreak = Math.max(run.bestStreak, game.streak);
    this.set({ reps: [...this.state.reps, rep], game, cue: broken[0] ? { text: broken[0].cue, from: 'rule' } : null });
    const good = !broken.length && seen > 0, left = spec.repsPerSet - game.rep;
    this.ports.stage({ k: 'rep', good: !broken.length });
    this.ports.stage({ k: 'form', v: game.form });
    this.ports.feel({ k: 'rep', good, rep: game.rep, left });
    if (broken[0] && left > 0) this.ports.feel({ k: 'cue', text: broken[0].cue });
    if (game.phase === 'playing') return;
    this.stopSensors();
    if (game.phase === 'rest') { this.ports.feel({ k: 'setDone', rest: true }); this.enterRest(this.clock()); } else this.complete();
  }

  // One jump

  private async onFilm(uri: string) {
    const run = this.run;
    if (!run || this.state.step !== 'jump' || this.state.measuring || !this.ports.readFilm) return;
    const mine = ++this.reading, late = this.live;
    this.set({ measuring: true, problem: null });
    let film: Film | null = null, why: string | null = null;
    // A film that takes far too long must not hold the player up.
    this.after(FILM_READ_MS, () => { if (mine === this.reading && this.state.measuring) { this.reading++; this.noJump('Reading that film took too long. Jump once more.'); } });
    try { film = await this.ports.readFilm(uri, this.state.bodyHeightCm ?? 175, run.lesson.spec.exercise); } catch { why = 'That film could not be read. Jump once more.'; }
    if (mine !== this.reading || this.run !== run) return;
    this.reading++;
    // Knees and arms only show from the side. Asked twice, then the height counts without them.
    if (film && !film.problem && film.facing === 0 && run.lesson.spec.rules.some((r) => FROM_THE_SIDE.includes(r.metric)) && run.turned++ < 2) {
      this.noJump('I need to see you from the side. Turn, and jump once more.');
      return;
    }
    const clip = film && !film.problem ? this.measure(film) : null;
    if (clip) this.landed(clip);
    else if (late) this.fromLive(late);
    else this.noJump(film?.problem ?? why ?? 'I could not see that jump clearly. Jump once more.');
  }

  private measure(film: Film): JumpClip | null {
    const run = this.run!, events = film.events.filter(visible), x = run.lesson.spec.exercise;
    if (x !== 'broadjump' && x !== 'highjump') return null;
    return measureJump({
      exercise: x, n: this.state.jumps.length + 1, frames: events.map((e) => e.frame), seen: events.map((e) => e.seen), side: film.side, facing: film.facing,
      contact: film.contact, air: run.head.samples, place: run.lesson.place, bodyHeightCm: run.player ? this.state.bodyHeightCm ?? 178 : this.state.bodyHeightCm, scaled: true, video: film.video || null,
    });
  }

  private fromLive(found: NonNullable<Flow['live']>) {
    const run = this.run!, x = run.lesson.spec.exercise;
    this.live = null;
    const clip = x === 'broadjump' || x === 'highjump' ? measureJump({
      exercise: x, n: this.state.jumps.length + 1, frames: found.frames, seen: found.seen, contact: found,
      air: run.head.samples, place: run.lesson.place, bodyHeightCm: this.state.bodyHeightCm, scaled: true, video: null,
    }) : null;
    if (clip) this.landed(clip); else this.noJump('I could not see that jump clearly. Jump once more.');
  }

  private noJump(problem: string) {
    this.live = null;
    this.run?.finder.reset();
    this.set({ measuring: false, problem });
  }

  private landed(clip: JumpClip) {
    const run = this.run!, { spec, place } = run.lesson, { rep } = clip;
    this.stopSensors();
    this.live = null;
    const { broken, seen } = score(spec, rep), cm = valueOf(clip);
    const verdict: Verdict = {
      right: seen ? !broken.length : null, worst: broken[0] ?? null,
      rules: spec.rules.map((rule) => { const value = rep[rule.metric] ?? null; return { rule, value, met: value === null ? null : meets(rule, value) }; }),
    };
    const check = checkFlight(clip, run.head.samples, place), game = run.game.onRep(rep);
    run.bestStreak = Math.max(run.bestStreak, game.streak);
    run.verdicts.set(rep.n, { verdict, check });
    const earlier = [this.state.before, ...this.state.jumps.map(valueOf)].filter((v): v is number => v !== null);
    const newBest = cm !== null && earlier.length > 0 && Math.round(cm) > Math.round(Math.max(...earlier));
    this.restEnd = this.clock() + spec.restSeconds * 1000;
    this.set({
      step: 'answer', measuring: false, problem: null, paused: null, game, reps: [...this.state.reps, rep], jumps: [...this.state.jumps, clip],
      jump: clip, verdict, check, newBest, cue: broken[0] ? { text: broken[0].cue, from: 'rule' } : null, coach: this.coachFor(clip),
    });
    this.remember(clip.exercise, cm, clip.exercise === 'highjump' ? clip.heightError : null);
    this.held = false;
    this.play(clip, true);
    this.ports.stage({ k: 'form', v: game.form });
  }

  private coachFor(clip: JumpClip): CoachView {
    const why = this.state.practice ? 'Practice jumps are made up, so there is no film to send.' : !clip.video ? 'This jump has no film.' : !this.ports.coach || this.state.pairing.state !== 'paired' ? 'Connect your Mac in settings to ask Astra.' : null;
    return { ...NO_COACH, state: why ? 'off' : 'ask', why, n: clip.rep.n };
  }

  private remember(exercise: DayBest['exercise'], cm: number | null, offCm: number | null) {
    if (cm === null) return;
    const day = dayOf(new Date(this.clock())), old = this.state.history.find((h) => h.day === day && h.exercise === exercise);
    if (old && old.cm >= cm) return;
    const history = [...this.state.history.filter((h) => h !== old), { day, exercise, cm, offCm }];
    this.set({ history });
    this.save({ history: JSON.stringify(history) });
  }

  // The replay

  private play(clip: JumpClip, first: boolean) {
    const now = this.clock(), toTop = (clip.top - clip.frames[0].t) * 1.6 + 1800;
    this.show = { from: now, heard: now, top: now + toTop, end: now + toTop + 4500, first, ended: null };
    this.set({ moment: null });
    this.ports.stage({ k: 'scene', name: 'replay' });
    this.ports.stage({ k: 'replay', jump: clip });
  }

  private onMoment(at: Moment) {
    const { show } = this, { step, jump } = this.state;
    if (!show || !jump || (step !== 'answer' && step !== 'coach') || show.ended !== null) return;
    const order: Moment[] = ['dip', 'takeoff', 'top', 'land', 'end'], was = this.state.moment;
    if (was && order.indexOf(at) <= order.indexOf(was)) return;
    show.heard = this.clock();
    this.set({ moment: at });
    this.ports.feel({ k: 'moment', at });
    if (at !== 'end') return;
    show.ended = this.clock();
    const cm = valueOf(jump);
    if (!show.first) return;
    if (cm !== null) this.ports.feel({ k: 'measured', cm: Math.round(cm), best: this.state.newBest });
    if (this.state.cue) this.ports.feel({ k: 'cue', text: this.state.cue.text });
  }

  // Astra

  private sendFilm() {
    const { jump, coach, step } = this.state, run = this.run;
    if (!jump?.video || !run || !this.ports.coach || (step !== 'answer' && step !== 'coach') || !(coach.state === 'ask' || (coach.state === 'failed' && coach.again))) return;
    const n = jump.rep.n, put = (c: Partial<CoachView>) => { if (this.run === run && this.state.coach.n === n) this.set({ coach: { ...this.state.coach, ...c } }); };
    this.stopCoach?.();
    this.set({ step: 'coach', coach: { ...NO_COACH, state: 'sending', n } });
    this.stopCoach = this.ports.coach.watch(jump, run.lesson.spec, (s) => {
      if (s.k === 'sending') put({ state: 'sending', part: s.part });
      else if (s.k === 'watching') put({ state: 'watching', part: 1 });
      else if (s.k === 'none') put({ state: 'failed', why: s.text, again: s.again });
      else if (s.k === 'cancelled') put({ state: 'ask', part: 0 });
      else if (this.run === run) {
        put({ state: 'done', part: 1, note: s.note });
        // Only the newest jump decides what to do next. A note can come while the player is already resting.
        if (s.note.clear && s.note.cue && n === this.state.reps.length) this.set({ cue: { text: s.note.cue, from: 'astra' } });
      }
    });
  }

  private nextJump() {
    const run = this.run;
    if (!run || (this.state.step !== 'answer' && this.state.step !== 'coach')) return;
    this.show = null;
    const phase = run.game.state.phase;
    if (phase === 'done') this.complete();
    else if (phase === 'rest') this.enterRest(this.restEnd - run.lesson.spec.restSeconds * 1000);
    else this.enterSetup();
  }

  // Rest and the end

  private enterRest(from: number) {
    this.restEnd = from + this.run!.lesson.spec.restSeconds * 1000;
    if (this.clock() >= this.restEnd) { this.endRest(); return; }
    this.set({ step: 'rest', restLeft: Math.ceil((this.restEnd - this.clock()) / 1000) });
    this.ports.stage({ k: 'scene', name: 'home' });
  }

  private endRest() {
    const run = this.run!;
    this.set({ game: run.game.tick(Number.MAX_SAFE_INTEGER), restLeft: null });
    this.ports.feel({ k: 'restOver' });
    this.enterSetup();
  }

  private complete() {
    const run = this.run!, { lesson } = run, game = run.game.state, now = new Date(this.clock()), { path, jumps, reps } = this.state;
    const early = game.phase !== 'done', before = this.state.progress, lessons = path?.lessons ?? [lesson];
    const { progress, earned } = finishLesson(before, lesson, game, reps, now);
    // web/src/learn looks for the next lesson on its own path. This one is the player's.
    const unlocked = lessons.find((l) => statusOf(before, l.id, lessons) === 'locked' && statusOf(progress, l.id, lessons) === 'open')?.id ?? null;
    const best = jumps.reduce<JumpClip | null>((a, b) => ((valueOf(b) ?? -1) > (a ? valueOf(a) ?? -1 : -1) ? b : a), null);
    this.endCount();
    this.stopSensors();
    this.stopAir?.();
    this.stopAir = null;
    this.reading++;
    this.show = null;
    this.set({
      step: 'complete', progress, earned: { ...earned, unlocked }, summary: summarize(lesson.spec, reps, game.score, run.bestStreak, best, early),
      airpods: 'off', measuring: false, restLeft: null, paused: null, hold: 0, todo: null,
    });
    if (earned.finished && earned.measured) {
      const today = dayOf(now), days = this.state.days.includes(today) ? this.state.days : [...this.state.days, today].sort();
      this.set({ days });
      this.save({ progress: JSON.stringify(progress), days: JSON.stringify(days) });
    }
    if (best) this.ports.stage({ k: 'replay', jump: best });
    this.ports.stage({ k: 'scene', name: 'result' });
    // With stars, the screen plays its own sounds as they land.
    if (!earned.stars) this.ports.feel({ k: 'gameDone' });
  }

  // Time

  tick() {
    if (!this.active) return;
    const now = this.clock();
    for (const t of [...this.timers]) if (now >= t.at && this.timers.includes(t)) { this.timers = this.timers.filter((x) => x !== t); t.run(); }
    const run = this.run;
    if (!run) return;

    if (run.player) this.feedPractice(run, now);
    else if (this.stopAir && this.state.airpods === 'on' && run.head.status(now) !== 'streaming') this.set({ airpods: 'looking' });

    const { step } = this.state;
    if (step === 'setup') {
      if (now - this.seenAt > LOST_MS) {
        if (this.state.count !== null) this.endCount();
        this.rightSince = null;
        this.set({ hold: 0, todo: 'step-in', camera: this.state.camera === 'off' ? 'off' : 'looking' });
      } else if (this.state.count !== null && now - this.countAt > (this.stopCount ? 1600 : 1000)) {
        // The voice went quiet, so the clock counts on by itself.
        this.countTo((this.state.count - 1) as 2 | 1 | 0);
      }
    } else if (step === 'jump') {
      if (this.live && !this.state.measuring && now - this.live.at > FILM_LATE_MS) this.fromLive(this.live);
      else if (!this.state.measuring && !this.state.paused && now - this.seenAt > LOST_MS) {
        this.rightSince = null;
        this.set({ paused: 'lost', camera: this.state.camera === 'off' ? 'off' : 'looking' });
        this.ports.feel({ k: 'lost' });
      }
    } else if (step === 'answer' || step === 'coach') {
      const { show } = this;
      if (show && show.ended === null) {
        if (now > show.end && now - show.heard > 4000) this.onMoment('end');
        else if (now > show.top && now - show.heard > 4000 && this.state.moment !== 'top' && this.state.moment !== 'land') this.onMoment('top');
      } else if (show?.ended && !this.held && step === 'answer' && now - show.ended > READ_MS) this.nextJump();
    } else if (step === 'rest') {
      const left = Math.max(0, Math.ceil((this.restEnd - now) / 1000));
      if (left <= 0) this.endRest(); else this.set({ restLeft: left });
    }
  }

  private feedPractice(run: Run, now: number) {
    const { bodies, air, film } = run.player!.pump(now);
    if (this.stopAir || this.state.airpods !== 'off') for (const a of air) if (this.run === run) this.onAir(a.json, a.t);
    if (this.state.camera !== 'off') for (const b of bodies) if (this.run === run) this.onBody(b);
    if (!film || this.run !== run || this.state.step !== 'jump') return;
    const clip = this.measure(film);
    if (clip) this.landed(clip);
    else { this.noJump('I could not see that jump clearly. Jump once more.'); this.practiseNext(); }
  }

  // What the player does

  private makeActions(): FlowActions {
    const at = (...steps: Step[]) => steps.includes(this.state.step);
    const lessonOf = (id: string) => this.state.path?.lessons.find((l) => l.id === id) ?? null;
    return {
      submit: (goal) => this.build(goal),
      newGoal: () => { this.planning++; this.leave(); this.set({ step: 'goal', building: false, lesson: null }); },
      openPath: (id) => {
        const path = this.state.paths.find((p) => p.id === id);
        if (!path) return;
        this.leave();
        this.set({ path, step: 'path', lesson: null });
        this.save({ open: id });
      },
      openLesson: (id) => {
        const lesson = lessonOf(id);
        if (lesson && statusOf(this.state.progress, id, this.state.path!.lessons) !== 'locked') this.open(lesson, 'cards');
      },
      answerCard: (i) => { if (at('cards') && this.state.answered === null) this.set({ answered: i }); },
      cardsDone: () => { if (at('cards')) { this.set({ step: 'place' }); this.startAir(); } },
      placed: () => { if (at('place')) this.enterSetup(); },
      setBodyHeight: (cm) => { if (cm >= 90 && cm <= 240) { this.set({ bodyHeightCm: Math.round(cm) }); this.save({ height: String(Math.round(cm)) }, true); } },
      setPractice: (on) => {
        if (on === this.state.practice) return;
        this.planning++;
        this.leave();
        if (on) {
          const { paths, path, progress, days, history } = this.state;
          this.profile = { paths, path, progress, days, history };
          // Practice starts with nothing earned, and nothing from it is saved.
          this.set({ practice: true, progress: newProgress(), days: [], history: [] });
        } else {
          this.set({ practice: false, ...this.profile });
          this.profile = null;
        }
        this.set({ step: this.state.path ? 'path' : 'goal', building: false, lesson: null, earned: null, summary: null });
      },
      startNow: () => { if (at('setup')) { this.endCount(); this.go(); } },
      replay: (n) => {
        if (!at('answer', 'coach')) return;
        const clip = n === undefined ? this.state.jump : this.state.jumps.find((j) => j.rep.n === n) ?? null;
        if (!clip) return;
        const { coach } = this.state;
        this.set({ jump: clip, ...this.run?.verdicts.get(clip.rep.n), coach: coach.n === clip.rep.n ? coach : this.coachFor(clip) });
        this.held = true;
        this.play(clip, false);
      },
      sendFilm: () => this.sendFilm(),
      nextJump: () => this.nextJump(),
      touched: () => { this.held = true; },
      skipRest: () => { if (at('rest')) this.endRest(); },
      finish: () => {
        if (!this.run) return;
        if (this.state.reps.length) this.complete(); else this.goHome();
      },
      again: () => { const l = this.state.lesson; if (l) this.open(l, 'setup'); },
      home: () => this.goHome(),
      openYou: () => { this.leave(); this.set({ step: 'you' }); },
      openSettings: () => { this.leave(); this.set({ step: 'settings' }); },
      pairCoach: (address, code) => {
        if (!this.ports.coach) return;
        this.set({ pairing: { state: 'looking', why: null } });
        this.ports.coach.pair(address, code).then(
          (r) => this.set({ pairing: r.ok ? { state: 'paired', why: null } : { state: 'failed', why: r.text } }),
          () => this.set({ pairing: { state: 'failed', why: 'That did not work. Check the address and the code.' } }),
        );
      },
      unpairCoach: () => { void this.ports.coach?.unpair().catch(() => {}); this.set({ pairing: { state: 'none', why: null } }); },
      fromStage: (m: FromStage) => { if (m.k === 'moment') this.onMoment(m.at); },
      setActive: (active) => this.setActive(active),
    };
  }

  private goHome() {
    this.leave();
    this.set({ step: this.state.path ? 'path' : 'goal', lesson: null });
    this.ports.stage({ k: 'scene', name: 'home' });
  }

  private away = 0;
  private setActive(active: boolean) {
    if (active === this.active) return;
    this.active = active;
    const now = this.clock(), step = this.state.step;
    if (!active) {
      this.away = now;
      this.endCount();
      this.stopSensors();
      this.stopAir?.();
      this.stopAir = null;
      if (this.run) this.ports.feel({ k: 'stop' });
      return;
    }
    // Every moment that was planned moves by the time spent away.
    const gone = now - this.away;
    this.restEnd += gone;
    this.timers = this.timers.map((t) => ({ ...t, at: t.at + gone }));
    if (this.show) { this.show.heard += gone; this.show.top += gone; this.show.end += gone; if (this.show.ended !== null) this.show.ended += gone; }
    if (!this.run) return;
    if (step !== 'cards' && step !== 'complete') this.startAir();
    if ((step === 'setup' || step === 'jump') && !this.state.measuring) this.enterSetup();
  }
}

/** The number of a jump: distance for a broad jump, height for a high jump. */
export const valueOf = (j: JumpClip): number | null => (j.exercise === 'broadjump' ? j.rep.distanceCm : j.rep.heightCm) ?? null;

/** For these a smaller value is the better one. */
const SMALLER: (keyof RepMetrics)[] = ['lowAngle', 'lineOff', 'shake', 'headTilt', 'landAngle', 'impact'];

export function summarize(spec: GameSpec, reps: Rep[], points: number, bestStreak: number, bestJump: JumpClip | null, early: boolean): Summary {
  const metrics: Summary['metrics'] = {}, seenBy: Summary['seenBy'] = { camera: 0, airpods: 0, both: 0 };
  for (const r of reps) seenBy[r.seenBy]++;
  const keys: (keyof RepMetrics)[] = ['lowAngle', 'lineOff', 'downMs', 'upMs', 'shake', 'headTilt', 'heightCm', 'distanceCm', 'flightMs', 'extendAngle', 'armSwing', 'takeoffAngle', 'landAngle', 'impact'];
  for (const k of keys) {
    const v = reps.map((r) => r[k]).filter((x): x is number => x != null && Number.isFinite(x));
    if (v.length) metrics[k] = { average: v.reduce((a, b) => a + b, 0) / v.length, best: SMALLER.includes(k) ? Math.min(...v) : Math.max(...v), from: v.length };
  }
  const asked = spec.sets * spec.repsPerSet;
  return {
    score: points, most: asked * spec.rules.reduce((a, r) => a + r.points, 0), reps: reps.length, asked,
    clean: reps.filter((r) => { const s = score(spec, r); return s.seen > 0 && !s.broken.length; }).length, bestStreak, metrics, seenBy, bestJump, early,
  };
}
