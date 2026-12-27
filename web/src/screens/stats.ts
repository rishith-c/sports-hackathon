import type { Exercise, GameSpec, GameState, Rep, RepMetrics, Rule } from '../contract';

type Metric = keyof RepMetrics;

/** Missing rules neither award points nor count as misses. */
export function assess(rules: Rule[], rep: Rep) {
  let points = 0, seen = 0, passed = 0;
  let cue: string | null = null;
  for (const rule of rules) {
    const value = rep[rule.metric];
    if (value == null) continue;
    seen++;
    if (rule.is === 'atMost' ? value <= rule.value : value >= rule.value) {
      points += rule.points;
      passed++;
    } else {
      cue ??= rule.cue;
    }
  }
  const outcome = seen === 0 ? 'unseen' : passed === seen ? 'good' : 'retry';
  return { outcome, points, cue, seen, passed } as const;
}

export function bestStreak(spec: GameSpec, reps: Rep[]) {
  let best = 0, streak = 0;
  for (const rep of reps) {
    const { outcome } = assess(spec.rules, rep);
    if (outcome === 'retry') streak = 0;
    if (outcome === 'good') best = Math.max(best, ++streak);
  }
  return best;
}

/** The bar spans the whole game. The large counter is for this set only. */
export function progress(spec: GameSpec, state: Pick<GameState, 'phase' | 'set' | 'rep'>) {
  const total = spec.sets * spec.repsPerSet;
  const set = Math.max(1, Math.min(state.set, spec.sets));
  const rep = Math.max(0, Math.min(state.rep, spec.repsPerSet));
  const completed = state.phase === 'done' ? total : (set - 1) * spec.repsPerSet + rep;
  return { set, rep, total, completed, fraction: total > 0 ? completed / total : 0 };
}

export function metricName(key: Metric, exercise: Exercise) {
  const names: Record<Metric, string> = {
    lowAngle: exercise === 'pushup' ? 'Elbow angle' : 'Knee angle',
    lineOff: 'Hips out of line',
    downMs: 'Time down',
    upMs: 'Time up',
    shake: 'Sideways shake',
    headTilt: 'Head tilt',
    heightCm: 'Jump height',
    distanceCm: 'Distance',
    flightMs: 'Time in the air',
    extendAngle: 'Legs at take-off',
    armSwing: 'Arm swing',
    takeoffAngle: 'Take-off angle',
    landAngle: 'Knees on landing',
    impact: 'Landing hit',
  };
  return names[key];
}

export function formatMetric(key: Metric, value: number | null | undefined) {
  if (value == null) return 'Not seen';
  if (key === 'downMs' || key === 'upMs' || key === 'flightMs') return `${+(value / 1000).toFixed(2)} s`;
  if (key === 'heightCm' || key === 'distanceCm') return `${Math.round(value)} cm`;
  if (key === 'shake' || key === 'impact') return `${+value.toFixed(3)} g`;
  return `${+value.toFixed(1)}°`;
}

/** Show the game's targets once per metric, even when no sensor saw them. */
export function measurements(spec: GameSpec, reps: Rep[]) {
  const metrics = new Set(spec.rules.map(rule => rule.metric));
  if (spec.exercise === 'squat') metrics.delete('lineOff');
  return Array.from(metrics, metric => {
    const values = reps.map(r => r[metric]).filter(v => v != null);
    const mean = values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
    const target = spec.rules.filter(r => r.metric === metric).map(rule =>
      `${formatMetric(metric, rule.value)} or ${rule.is === 'atMost' ? 'less' : 'more'}`
    ).join(' · ');
    return {
      metric, name: metricName(metric, spec.exercise), target,
      average: formatMetric(metric, mean), missed: reps.length - values.length,
    };
  });
}

type Feedback = {
  tone: 'good' | 'retry' | 'unseen' | 'ready' | 'rest';
  text: string;
  detail: string;
};

export function feedback(spec: GameSpec, state: GameState): Feedback {
  switch (state.phase) {
    case 'ready': return { tone: 'ready', text: 'Get ready', detail: spec.why };
    case 'rest': return {
      tone: 'rest', text: 'Take a breather',
      detail: `${spec.restSeconds} seconds of rest between sets`,
    };
    case 'done': return { tone: 'good', text: 'Game complete!', detail: '' };
  }
  if (!state.last || state.rep === 0) return { tone: 'ready', text: state.cue || 'Let’s go!', detail: '' };
  const { outcome, cue } = assess(spec.rules, state.last);
  if (outcome === 'unseen') return { tone: outcome, text: 'Form not seen', detail: '' };
  return { tone: outcome, text: state.cue || cue || (outcome === 'good' ? 'Nice rep!' : 'Try again'), detail: '' };
}
