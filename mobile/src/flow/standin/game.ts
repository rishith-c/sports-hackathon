import type { GameSpec, GameState, Rep, Rule } from '../../../../web/src/contract';

/**
 * A stand-in for Mario's web/src/game/engine.ts, with the same signatures as in AGENTS.md. Swap it when his lands.
 * A rule whose value was not measured is skipped: it earns no points and does not break the streak.
 */
export class Game {
  state: GameState = { phase: 'ready', set: 1, rep: 0, score: 0, streak: 0, form: 1, cue: null, last: null };
  private restUntil = Infinity;

  constructor(readonly spec: GameSpec) {}

  onRep(r: Rep): GameState {
    if (this.state.phase === 'rest' || this.state.phase === 'done') return this.state;
    const { won, seen, broken } = score(this.spec, r), s = this.state, rep = s.rep + 1, setDone = rep >= this.spec.repsPerSet;
    const last = setDone && s.set >= this.spec.sets;
    if (setDone && !last) this.restUntil = r.end + this.spec.restSeconds * 1000;
    this.state = {
      phase: last ? 'done' : setDone ? 'rest' : 'playing', set: s.set, rep, score: s.score + won,
      streak: broken.length ? 0 : seen ? s.streak + 1 : s.streak, form: seen ? won / seen : s.form,
      cue: broken[0]?.cue ?? null, last: r,
    };
    return this.state;
  }

  /** Starts the game, and ends a rest once its time is over. */
  tick(now: number): GameState {
    if (this.state.phase === 'ready') this.state = { ...this.state, phase: 'playing' };
    else if (this.state.phase === 'rest' && now >= this.restUntil) this.state = { ...this.state, phase: 'playing', set: this.state.set + 1, rep: 0, cue: null };
    return this.state;
  }
}

export const meets = (rule: Rule, value: number) => (rule.is === 'atMost' ? value <= rule.value : value >= rule.value);

/** Points won, points that could be measured, and the broken rules with the most important one first. */
export function score(spec: GameSpec, r: Rep): { won: number; seen: number; broken: Rule[] } {
  let won = 0, seen = 0;
  const broken: Rule[] = [];
  for (const rule of spec.rules) {
    const v = r[rule.metric];
    if (v == null || !Number.isFinite(v)) continue;
    seen += rule.points;
    if (meets(rule, v)) won += rule.points; else broken.push(rule);
  }
  return { won, seen, broken: broken.sort((a, b) => b.points - a.points) };
}
