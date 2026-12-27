import type { Rep } from '../contract';
import type { PoseFrame } from '../types';
import { MoveCounter } from './counter';
import { type MoveId, MOVES } from './library';
import { type Look, lookOf } from './looks';
import type { Move } from './move';

/**
 * Tells one movement from another by the whole body. MoveCounter follows one joint, so to it a squat with the arms in front,
 * a side raise and a jumping jack are all "the arms went up". Here every movement says what else has to happen, and what must not.
 * Tried on films of real people (jumping jacks, push-ups, pull-ups, burpees) and on 28 recorded motions, see docs/results.md.
 */

type Limits = Partial<Record<keyof Look, readonly [number, number]>>;
const from = (low: number) => [low, Infinity] as const, to = (high: number) => [-Infinity, high] as const;
/** Arms or legs do the work while the rest of the body stands still. */
const STILL: Limits = { knee: to(40), hip: to(40), tip: to(22), spread: to(0.45), lying: from(0.75) };

/** Left out: a push-up and a plank, where the position on the floor already says enough. */
const LOOKS: Partial<Record<MoveId, Limits>> = {
  jumpingjack: { spread: from(0.55), armLess: from(55), armTopLess: from(90), knee: to(75), hip: to(50), tip: to(30) },
  lateralraise: { ...STILL, armLess: from(35), armTop: to(130), elbow: to(55), handsUp: to(0.5) },
  shoulderpress: { ...STILL, elbowLess: from(35), armLess: from(20), armTopLess: from(115), handsUp: from(0.35) },
  bicepscurl: { ...STILL, elbow: from(50), arm: to(50), armTop: to(85), handsUp: to(0.3) },
  shot: { elbow: from(35), armTop: from(95), handsUp: from(0.35), tip: to(40), lying: from(0.6), armLess: from(15) },
  throw: { arm: from(45), armTop: from(80), upright: from(0.6) },
  squat: { kneeLess: from(35), hipLess: from(30), uneven: to(50), spread: to(0.6), lying: from(0.1), upright: from(0.6), handsUp: to(0.6) },
  lunge: { handsUp: to(0.6), knee: from(40), uneven: from(20), stride: from(0.8), lying: from(0.45) },
  hinge: { hipLess: from(35), knee: to(65), tip: from(28), uneven: to(50), upright: from(0.6) },
  running: { hip: from(45), knee: from(50), uneven: from(35), tip: to(35), lying: from(0.6) },
  climber: { hip: from(30), uneven: from(25), upright: to(0.75) },
  pullup: { handsUp: from(0.8), elbowLess: from(30), armTopLess: from(120), tip: to(35) },
  hangingraise: { handsUp: from(0.8), hip: from(30), armTopLess: from(120), elbow: to(50) },
  dip: { elbowLess: from(25), armTop: to(95), handsUp: to(0.3), spread: to(0.6), hip: to(60) },
  situp: { hip: from(35), tip: from(25), lying: to(0.5) },
  curlup: { hip: from(8), lying: to(0.5), upright: to(0.85) },
  legraise: { hip: from(35), tip: to(35), upright: to(0.6) },
  glutebridge: { hip: from(18), upright: to(0.6), armTop: to(110) },
};
/** How far outside a limit weighs 1. */
const SOFT: Record<keyof Look, number> = {
  knee: 25, kneeLess: 25, hip: 25, hipLess: 25, elbow: 25, elbowLess: 25, arm: 25, armLess: 25, armTop: 25, armTopLess: 25,
  tip: 20, upright: 0.2, lying: 0.2, spread: 0.2, stride: 0.3, handsUp: 0.25, uneven: 20,
};

/** How badly a look fits a movement: 0 fits, above 1 does not look like it. Null when nothing is known about the movement. */
export function misfit(look: Look, id: MoveId): number | null {
  const limits = LOOKS[id];
  if (!limits) return null;
  let sum = 0;
  for (const [key, [low, high]] of Object.entries(limits) as [keyof Look, readonly [number, number]][]) {
    const v = look[key];
    sum += Math.max(0, low - v, v - high) / SOFT[key];
  }
  return sum;
}

/** What may be named when the player does something else. Movements that are easily taken for each other are not in here. */
const NAMED = ['jumpingjack', 'squat', 'lateralraise', 'bicepscurl', 'hinge', 'running', 'pullup', 'hangingraise', 'situp', 'legraise'] as const satisfies readonly MoveId[];
/** These share so much that one camera should not argue about it. */
const ALIKE: readonly (readonly MoveId[])[] = [['squat', 'lunge'], ['situp', 'curlup'], ['shoulderpress', 'shot', 'throw', 'pullup'], ['bicepscurl', 'dip', 'shot'], ['legraise', 'hangingraise', 'glutebridge']];
const alike = (a: MoveId, b: MoveId) => ALIKE.some((g) => g.includes(a) && g.includes(b));

/** Said when a repetition had the right joint but not the rest of the movement. */
const ASK: Partial<Record<MoveId, string>> = {
  jumpingjack: 'Jump your feet apart too', lateralraise: 'Lift both arms out to the side', shoulderpress: 'Push both hands up overhead', bicepscurl: 'Stand still and only bend your elbows',
  shot: 'Shoot up, then hold your follow-through', throw: 'Bring your arm up and over', squat: 'Bend both knees and sit down', lunge: 'Take one long step', hinge: 'Push your hips back and lean forward',
  running: 'Lift one knee, then the other', climber: 'Drive your knees to your chest', pullup: 'Hang from the bar and pull up', hangingraise: 'Hang from the bar and lift your legs', dip: 'Bend your elbows to lower yourself',
  situp: 'Sit all the way up', curlup: 'Curl your shoulders up', legraise: 'Lift your straight legs', glutebridge: 'Lift your hips',
};

const idOf = (move: Move) => (Object.keys(MOVES) as MoveId[]).find((id) => MOVES[id] === move || MOVES[id].name === move.name) ?? null;
const article = (name: string) => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name.toLowerCase()}`;
const named = (id: MoveId) => (id === 'running' ? 'running' : article(MOVES[id].name));

/** `say` names the movement that was seen, when it is sure. `cue` is what the lesson's own movement still needs. */
export type Verdict = { same: true } | { same: false; seen: MoveId | null; say: string; cue: string };

/** Watches a lesson: was this repetition really the movement of the lesson, and if the player does another one, which? */
export class Recogniser {
  private frames: PoseFrame[] = [];
  private readonly id: MoveId | null;
  private readonly others: { id: MoveId; counter: MoveCounter }[] = [];
  /** Repetitions of other movements that were just seen, by their own counters and by the whole body. */
  private strange: { id: MoveId; t: number; off: number }[] = [];
  private lastGood = -Infinity;

  constructor(move: Move) {
    this.id = idOf(move);
    // On the floor the position tells movements apart, and MoveCounter already checks that.
    if (this.id && LOOKS[this.id] && move.kind !== 'hold') this.others = NAMED.filter((id) => id !== this.id && !alike(id, this.id!)).map((id) => ({ id, counter: new MoveCounter(MOVES[id]) }));
  }

  private look(rep: Rep) { return lookOf(this.frames.filter((f) => f.t >= rep.start && f.t <= rep.end)); }

  private wrong(seen: MoveId | null): Verdict {
    const cue = ASK[this.id!]!;
    return { same: false, seen, cue, say: seen ? `That looks like ${named(seen)}` : cue };
  }

  /** Every frame, with the repetition that the lesson's own counter just found. Null when there is nothing to say. */
  push(frame: PoseFrame, rep: Rep | null): Verdict | null {
    this.frames.push(frame);
    while (this.frames[0].t < frame.t - 9000) this.frames.shift();
    if (!this.id || !this.others.length) return rep ? { same: true } : null;
    for (const { id, counter } of this.others) {
      const r = counter.push(frame), look = r && this.look(r), off = look ? misfit(look, id)! : 9;
      if (look && off <= 0.5 && misfit(look, this.id)! > 1) this.strange.push({ id, t: frame.t, off });
    }
    this.strange = this.strange.filter((s) => s.t > frame.t - 6000);
    if (rep) {
      const look = this.look(rep), mine = look && misfit(look, this.id);
      // Nothing else throws both arms up while the feet jump apart, so a looser movement does not get to claim it.
      const jack = !!look && this.id !== 'jumpingjack' && misfit(look, 'jumpingjack') === 0;
      // Without a clear view of the whole body there is no reason to doubt the count.
      if (!look || mine === null || (mine <= 1.5 && !jack)) { this.lastGood = frame.t; this.strange = []; return { same: true }; }
      const near = this.strange.filter((s) => s.t > rep.start).sort((a, b) => a.off - b.off)[0];
      return this.wrong(jack ? 'jumpingjack' : near?.id ?? null);
    }
    // One strange repetition can be somebody getting ready. Two of the same are a different movement.
    const last = this.strange.at(-1);
    if (!last || last.t !== frame.t || this.lastGood > frame.t - 4000 || this.strange.filter((s) => s.id === last.id).length < 2) return null;
    return this.wrong(last.id);
  }
}

/** Which movement somebody is doing, with nothing known before. Null when none fits. For a page or a test that starts from the film. */
export function recognise(frames: PoseFrame[]): { id: MoveId; reps: number } | null {
  const found = (Object.keys(LOOKS) as MoveId[]).map((id) => {
    const counter = new MoveCounter(MOVES[id]);
    let reps = 0, off = 0;
    for (const f of frames) {
      const rep = counter.push(f), look = rep && lookOf(frames.filter((x) => x.t >= rep.start && x.t <= rep.end));
      if (!look) continue;
      const m = misfit(look, id)!;
      if (m <= 0.5) { reps++; off += m; }
    }
    return { id, reps, off: reps ? off / reps : 9, asks: Object.keys(LOOKS[id]!).length };
  }).filter((f) => f.reps > 0);
  // A loose movement such as a throw also fits a jumping jack, so among those seen about as often the one that asks for the most wins.
  const most = Math.max(...found.map((f) => f.reps));
  found.sort((a, b) => Number(b.reps >= most / 2) - Number(a.reps >= most / 2) || b.asks - a.asks || a.off - b.off);
  return found[0] ? { id: found[0].id, reps: found[0].reps } : null;
}
