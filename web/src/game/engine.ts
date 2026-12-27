import type { GameSpec, GameState, Rep, Rule } from '../contract';

/** How one rule went over the whole game. `unseen` counts reps where its sensor saw nothing. */
export interface RuleTally { rule: Rule; met: number; broken: number; unseen: number }

/** Whether a rep met a rule, or null when its sensor did not see it. */
export function check(rule: Rule, r: Rep): boolean | null {
  const v = r[rule.metric];
  if (v === null || !Number.isFinite(v)) return null;
  return rule.is === 'atMost' ? v <= rule.value : v >= rule.value;
}

/** Runs one game. Feed it finished reps and the page clock, in milliseconds, and draw the state it returns. */
export class Game {
  state: GameState = { phase: 'ready', set: 1, rep: 0, score: 0, streak: 0, form: 1, cue: null, last: null };
  /** Every rep that counted, for the result screen. */
  readonly reps: Rep[] = [];
  readonly tally: RuleTally[];
  bestStreak = 0;
  private restUntil = 0;

  constructor(readonly spec: GameSpec) {
    this.tally = spec.rules.map((rule) => ({ rule, met: 0, broken: 0, unseen: 0 }));
  }

  /** The most points the whole game can give. */
  get maxScore(): number {
    return this.spec.rules.reduce((a, r) => a + r.points, 0) * this.spec.sets * this.spec.repsPerSet;
  }

  /** Whole seconds of rest left, 0 outside a rest. */
  restLeft(now: number): number {
    return this.state.phase === 'rest' ? Math.max(0, Math.ceil((this.restUntil - now) / 1000)) : 0;
  }

  onRep(r: Rep): GameState {
    this.tick(r.end);
    const s = this.state;
    if (s.phase === 'rest' || s.phase === 'done') return s;

    let score = 0, seen = 0, seenPoints = 0;
    let worst: Rule | null = null;
    for (const t of this.tally) {
      const ok = check(t.rule, r);
      if (ok === null) { t.unseen++; continue; }
      seen++; seenPoints += t.rule.points;
      if (ok) { t.met++; score += t.rule.points; continue; }
      t.broken++;
      if (!worst || t.rule.points > worst.points) worst = t.rule;
    }
    // A rule nobody measured cannot break the streak, and it cannot grow it either.
    const streak = worst ? 0 : s.streak + (seen === this.tally.length ? 1 : 0);
    this.bestStreak = Math.max(this.bestStreak, streak);
    this.reps.push(r);

    const rep = s.rep + 1;
    const setOver = rep >= this.spec.repsPerSet, over = setOver && s.set >= this.spec.sets;
    if (setOver && !over) this.restUntil = r.end + this.spec.restSeconds * 1000;
    return (this.state = {
      phase: over ? 'done' : setOver ? 'rest' : 'playing',
      set: s.set, rep, streak, last: r,
      score: s.score + score,
      form: seenPoints > 0 ? score / seenPoints : s.form,
      cue: worst?.cue ?? null,
    });
  }

  tick(now: number): GameState {
    if (this.state.phase === 'rest' && now >= this.restUntil) {
      this.state = { ...this.state, phase: 'playing', set: this.state.set + 1, rep: 0, cue: null };
    }
    return this.state;
  }
}
