import type { GameSpec, GameState, Rep } from '../contract';
import { faults, kept } from '../learn/clear';

export interface GameEngine {
  readonly state: GameState;
  onRep(rep: Rep): GameState;
  tick(now: number): GameState;
}

/** One-based sets. All sensor and tick times are milliseconds on the same clock. */
export class Game implements GameEngine {
  state: GameState = { phase: 'ready', set: 1, rep: 0, score: 0, streak: 0, form: 1, cue: null, last: null };
  private restUntil = 0;

  constructor(private readonly spec: GameSpec) {}

  onRep(rep: Rep): GameState {
    const s = this.state;
    if (s.phase === 'rest' || s.phase === 'done') return s;
    let seen = 0, met = 0, score = s.score, cue: string | null = null;
    for (const rule of this.spec.rules) {
      const v = rep[rule.metric];
      if (v == null || !Number.isFinite(v)) continue;
      seen++;
      const passed = rep.flaw !== undefined ? kept(rule, v) : rule.is === 'atLeast' ? v >= rule.value : v <= rule.value;
      if (passed) {
        score += rule.points;
        met++;
      } else cue ??= rule.cue;
    }
    // Use the same tolerance and one correction as the push-up coach. Speed
    // can cost points in a mixed drill without spoiling an otherwise clean rep.
    if (rep.flaw !== undefined) {
      cue = faults(this.spec.rules, rep)[0]?.cue ?? rep.flaw;
      if (cue !== null) score = s.score;
      // The front counter judges the motion itself when it cannot see angles.
      else if (!seen) score += this.spec.rules.reduce((sum, rule) => sum + rule.points, 0);
      seen++;
      if (rep.flaw === null) met++;
    }
    const count = s.rep + 1;
    const phase = count < this.spec.repsPerSet ? 'playing' : s.set < this.spec.sets ? 'rest' : 'done';
    if (phase === 'rest') this.restUntil = rep.end + 1000 * this.spec.restSeconds;
    this.state = {
      phase, set: s.set, rep: count, score, last: rep,
      streak: seen === 0 ? s.streak : cue === null ? s.streak + 1 : 0,
      form: seen === 0 ? s.form : met / seen,
      cue: seen === 0 ? 'Form not seen.' : cue,
    };
    return this.state;
  }

  tick(now: number): GameState {
    const s = this.state;
    if (s.phase === 'ready') this.state = { ...s, phase: 'playing' };
    if (s.phase === 'rest' && now >= this.restUntil) {
      this.state = { ...s, phase: 'playing', set: s.set + 1, rep: 0, cue: null, last: null };
    }
    return this.state;
  }
}
