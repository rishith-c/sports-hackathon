import type { Unseen } from './app';
import type { GameSpec, Rep, Rule } from './contract';
import type { Lesson } from './learn';
import { metricName } from './screens/stats';
import { cueText, SKILLS, type SkillId } from '../server/goal/skills';

/**
 * Learning one jump, round after round: two jumps to see where you stand, the one measured thing that is furthest from its
 * target, three tries that train only this, two full jumps again, and before against after. Nothing here is a guess: every
 * number comes from a try the sensors saw, and "better" is only said when a change is bigger than what both numbers can be off.
 */
type Metric = Rule['metric'];
export type LoopKind = 'broadjump' | 'highjump';
export type LoopStep = 'before' | 'weakest' | 'drill' | 'after' | 'result';
export type Verdict = 'better' | 'same' | 'worse';
export interface Thing {
  metric: Metric; name: string; unit: string;
  /** Where the player stood, in the middle of the two jumps, and where to get to. */
  value: number; target: number; is: Rule['is'];
  cue: string; how: string[];
  /** Everything measured was on target already. This one is only the nearest to it. */
  met: boolean;
}
export interface Try { value: number | null; cm: number | null; /** Against the try before. Null when one of the two was not seen. */ verdict: Verdict | null }
export interface Stand { cm: number | null; cmOff: number | null; value: number | null }
export interface LoopState {
  exercise: LoopKind; round: number; step: LoopStep;
  done: number; of: number;
  thing: Thing | null; tries: Try[];
  before: Stand | null; after: Stand | null;
  /** Null means one of the two could not be measured. */
  won: { cm: Verdict | null; thing: Verdict | null } | null;
  nothing: Unseen | null;
}
/** One finished try, with how far its distance or height can be off. */
export interface Seen { rep: Rep; off: number | null }

/** `off` is what one try can be off, from made-up jumps filmed at 30 pictures a second (95 of 100). `wide` is how far people differ, so that gaps can be compared. */
interface Aim { metric: Metric; is: Rule['is']; target: number; off: number; wide: number; skill: SkillId }
const AIMS: Record<LoopKind, Aim[]> = {
  broadjump: [
    { metric: 'armSwing', is: 'atLeast', target: 45, off: 12, wide: 30, skill: 'arms' },
    { metric: 'extendAngle', is: 'atLeast', target: 160, off: 9, wide: 15, skill: 'legs' },
    { metric: 'lowAngle', is: 'atMost', target: 105, off: 10, wide: 20, skill: 'dip' },
    { metric: 'landAngle', is: 'atMost', target: 115, off: 10, wide: 20, skill: 'landing' },
    { metric: 'takeoffAngle', is: 'atMost', target: 42, off: 5, wide: 10, skill: 'angle' },
  ],
  highjump: [
    { metric: 'armSwing', is: 'atLeast', target: 45, off: 12, wide: 30, skill: 'arms' },
    { metric: 'extendAngle', is: 'atLeast', target: 160, off: 9, wide: 15, skill: 'legs' },
    { metric: 'lowAngle', is: 'atMost', target: 105, off: 10, wide: 20, skill: 'dip' },
    { metric: 'landAngle', is: 'atMost', target: 115, off: 10, wide: 20, skill: 'landing' },
  ],
};
const FULL = 2, DRILL = 3;

const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const values = (reps: Seen[], metric: Metric) => reps.map((r) => r.rep[metric]).filter((v): v is number => v != null && Number.isFinite(v));
const far = (kind: LoopKind): Metric => (kind === 'broadjump' ? 'distanceCm' : 'heightCm');

/** The change has to be bigger than what both numbers can be off together. Less than that is too close to call. */
export function compare(is: Rule['is'], was: number, now: number, offWas: number, offNow: number): Verdict {
  const gain = is === 'atLeast' ? now - was : was - now, off = Math.hypot(offWas, offNow);
  return gain > off ? 'better' : gain < -off ? 'worse' : 'same';
}

/** What is furthest from its target, measured against how much people differ in it. Null when no try showed any of them. */
export function weakest(kind: LoopKind, reps: Seen[], not?: Metric): Thing | null {
  const found = AIMS[kind].flatMap((a) => { const v = values(reps, a.metric); return v.length ? [{ a, value: middle(v), gap: ((a.is === 'atLeast' ? a.target - middle(v) : middle(v) - a.target)) / a.wide }] : []; }).sort((x, y) => y.gap - x.gap);
  const pick = found.find((f) => f.a.metric !== not && f.gap > 0) ?? found.find((f) => f.gap > 0) ?? found.find((f) => f.a.metric !== not) ?? found[0];
  if (!pick) return null;
  const { a, value, gap } = pick, skill = SKILLS[a.skill];
  return { metric: a.metric, name: metricName(a.metric, kind), unit: '°', value: Math.round(value), target: a.target, is: a.is, cue: cueText(skill.cues[0]), how: [...skill.how], met: gap <= 0 };
}

export class Loop {
  state: LoopState;
  private seen: Seen[] = [];

  constructor(exercise: LoopKind) {
    this.state = { exercise, round: 1, step: 'before', done: 0, of: FULL, thing: null, tries: [], before: null, after: null, won: null, nothing: null };
  }

  /** The game for this step, or null when the step is a card. */
  lesson(): Lesson | null {
    const { exercise, step, thing } = this.state;
    if (step === 'weakest' || step === 'result') return null;
    const drill = step === 'drill' && thing, title = drill ? thing.name : step === 'before' ? 'Two jumps, to see where you stand' : 'Two full jumps again';
    // Full jumps are only measured. There is nothing to learn yet, so nothing can go wrong.
    const rules: Rule[] = drill ? [{ metric: thing.metric, is: thing.is, value: thing.target, cue: thing.cue, points: 100 }]
      : [{ metric: far(exercise), is: 'atLeast', value: 1, cue: 'Jump', points: 50 }, { metric: 'flightMs', is: 'atLeast', value: 1, cue: 'Jump', points: 50 }];
    const how = drill ? thing.how : ['Stand still, side on to the camera.', exercise === 'broadjump' ? 'Jump as far as you can.' : 'Jump as high as you can.', 'Hold the landing.'];
    const spec: GameSpec = { title, goal: exercise === 'broadjump' ? 'Jump further' : 'Jump higher', exercise, sets: 1, repsPerSet: this.state.of, restSeconds: 0, rules, why: how[0] };
    return { id: `learn-${step}`, title, teaches: spec.goal, how, needs: 'camera', optional: false, xp: 0, spec };
  }

  /** A try that counted. In a drill the answer comes back at once. */
  add(rep: Rep, off: number | null): Try | null {
    const { state } = this, { thing, tries } = state;
    if (state.step === 'weakest' || state.step === 'result' || state.done >= state.of) return null;
    this.seen.push({ rep, off });
    const done = state.done + 1;
    if (state.step !== 'drill' || !thing) { this.state = { ...state, done }; return null; }
    const value = rep[thing.metric] ?? null, was = tries.length ? tries[tries.length - 1].value : thing.value, one = this.aim(thing.metric).off;
    const next: Try = { value, cm: rep[far(state.exercise)] ?? null, verdict: value === null || was === null ? null : compare(thing.is, was, value, tries.length ? one : one / Math.SQRT2, one) };
    this.state = { ...state, done, tries: [...tries, next] };
    return next;
  }

  /** All tries of this step are done: on to the next step. */
  finish(unseen: Unseen) {
    const { state, seen } = this, { exercise, thing } = state;
    this.seen = [];
    if (state.step === 'before') {
      this.first = seen;
      const found = weakest(exercise, seen);
      this.state = { ...state, step: 'weakest', thing: found, before: this.stand(seen, found), nothing: found ? null : unseen };
    } else if (state.step === 'drill') this.state = { ...state, step: 'after', done: 0, of: FULL };
    else if (state.step === 'after' && thing) {
      const before = this.stand(this.first, thing), after = this.stand(seen, thing), off = (reps: Seen[]) => this.aim(thing.metric).off / Math.sqrt(Math.max(1, values(reps, thing.metric).length));
      const won = {
        cm: before.cm === null || after.cm === null || before.cmOff === null || after.cmOff === null ? null : compare('atLeast', before.cm, after.cm, before.cmOff, after.cmOff),
        thing: before.value === null || after.value === null ? null : compare(thing.is, before.value, after.value, off(this.first), off(seen)),
      };
      this.last = seen;
      this.state = { ...state, step: 'result', before, after, won, nothing: after.cm === null && after.value === null ? unseen : null };
    }
  }
  private first: Seen[] = [];
  private last: Seen[] = [];

  /** The button on a card. From the result the last two jumps are the new start, so nobody has to do them twice. */
  go() {
    const { state } = this, { step, thing, exercise } = state;
    if (step === 'weakest') this.state = thing ? { ...state, step: 'drill', done: 0, of: DRILL, tries: [] } : { ...state, step: 'before', done: 0, of: FULL, nothing: null };
    else if (step === 'result') {
      const next = weakest(exercise, this.last, thing?.metric), again = { ...state, round: state.round + 1, done: 0, tries: [], after: null, won: null, nothing: null };
      if (next) this.first = this.last;
      this.state = next ? { ...again, step: 'weakest', of: 0, thing: next, before: this.stand(this.last, next) } : { ...again, step: 'before', of: FULL, thing: null, before: null };
    }
  }

  private aim(metric: Metric) { return AIMS[this.state.exercise].find((a) => a.metric === metric)!; }

  /** The best of the jumps, and the middle of the trained thing. */
  private stand(reps: Seen[], thing: Thing | null): Stand {
    const cm = far(this.state.exercise), best = reps.filter((r) => r.rep[cm] != null).sort((a, b) => b.rep[cm]! - a.rep[cm]!)[0], v = thing ? values(reps, thing.metric) : [];
    return { cm: best ? Math.round(best.rep[cm]!) : null, cmOff: best?.off ?? null, value: v.length ? Math.round(middle(v)) : null };
  }
}
