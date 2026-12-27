import type { Exercise, GameSpec, GameState, Rep, RepMetrics, Rule } from '../contract';
import { isHit, isJump } from '../contract';

import { faults } from '../learn/clear';

type Metric = keyof RepMetrics;

/** Missing rules neither award points nor count as misses. `cue` is for a clear fault, `next` for what could be better still. */
export function assess(rules: Rule[], rep: Rep) {
  const wrong = faults(rules, rep);
  let points = 0, seen = 0, passed = 0;
  let next: string | null = null;
  for (const rule of rules) {
    const value = rep[rule.metric];
    if (value == null || !Number.isFinite(value)) continue;
    seen++;
    if (rule.is === 'atMost' ? value <= rule.value : value >= rule.value) {
      points += rule.points;
      passed++;
    } else {
      next ??= rule.cue;
    }
  }
  // Push-ups say themselves what was wrong with them, also when no rule could be measured. `cue` is always the cue of a rule.
  const outcome = rep.flaw || wrong.length ? 'retry' : seen === 0 && rep.flaw === undefined ? 'unseen' : 'good';
  return { outcome, points, cue: wrong[0]?.cue ?? null, next, flaw: rep.flaw ?? null, seen, passed } as const;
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
    handSpeed: 'Hand speed',
    speedOff: 'Off your usual speed',
    gapMs: 'Time between hits',
    beatOff: 'Off your beat',
    elbowAngle: 'Arm at full reach',
    guardMs: 'Back to guard',
    callMs: 'Call to punch',
    rightPunch: 'The punch that was called',
  };
  return names[key];
}

export function formatMetric(key: Metric, value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return 'Not seen';
  if (key === 'downMs' || key === 'upMs' || key === 'flightMs' || key === 'gapMs' || key === 'guardMs' || key === 'callMs') return `${+(value / 1000).toFixed(2)} s`;
  if (key === 'heightCm' || key === 'distanceCm') return `${Math.round(value)} cm`;
  if (key === 'shake' || key === 'impact') return `${+value.toFixed(3)} g`;
  if (key === 'handSpeed') return `${Math.round(value)}°/s`;
  if (key === 'speedOff' || key === 'beatOff' || key === 'rightPunch') return `${Math.round(value)}%`;
  return `${+value.toFixed(1)}°`;
}

/** Show the game's targets once per metric, even when no sensor saw them. */
export function measurements(spec: GameSpec, reps: Rep[]) {
  const metrics = new Set(spec.rules.map(rule => rule.metric));
  if (spec.exercise === 'squat') metrics.delete('lineOff');
  return Array.from(metrics, metric => {
    const values = reps.map(r => r[metric]).filter((v): v is number => v != null && Number.isFinite(v));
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
  const praise = isJump(spec.exercise) ? 'Nice jump!' : isHit(spec.exercise) ? 'Nice hit!' : 'Nice rep!';
  return { tone: outcome, text: state.cue || cue || (outcome === 'good' ? praise : 'Try again'), detail: '' };
}

/** A new rep can arrive in the same mutable state object as the previous one. */
export function repKey(state: GameState): string | null {
  if (state.phase !== 'playing' || state.rep === 0 || !state.last) return null;
  return `${state.set}-${state.rep}-${state.last.end}`;
}

export function movement(exercise: Exercise) {
  const names: Record<string, string> = {
    pushup: 'Push-ups', squat: 'Squats', broadjump: 'Broad jumps', highjump: 'High jumps', dink: 'Soft hits', punch: 'Punches',
  };
  return names[exercise] ?? 'Reps';
}

/** Broad jumps use horizontal distance. Height is never a substitute for a missed landing. */
export function jumpCm(exercise: Exercise, rep: Rep | null) {
  const value = exercise === 'broadjump' ? rep?.distanceCm : exercise === 'highjump' ? rep?.heightCm : null;
  return value != null && Number.isFinite(value) ? value : null;
}

export function bestJump(exercise: Exercise, reps: Rep[]) {
  const seen = reps.map(rep => jumpCm(exercise, rep)).filter(value => value !== null);
  return seen.length ? Math.max(...seen) : null;
}

export function lastJump(exercise: Exercise, state: GameState) {
  return state.rep > 0 ? jumpCm(exercise, state.last) : null;
}

export function detailMetrics(spec: GameSpec, reps: Rep[]) {
  const keys = isJump(spec.exercise)
    ? ['heightCm', 'distanceCm', 'flightMs', 'lowAngle', 'extendAngle', 'armSwing', 'takeoffAngle', 'landAngle', 'impact'] as const
    : isHit(spec.exercise) ? ['handSpeed'] as const : ['lowAngle', 'lineOff', 'downMs', 'upMs', 'shake', 'headTilt'] as const;
  const available = keys.filter(key => {
    if (key === 'lineOff') return spec.exercise === 'pushup';
    if (key === 'distanceCm' || key === 'takeoffAngle') return spec.exercise === 'broadjump';
    return !isJump(spec.exercise) || key === 'heightCm' || reps.some(r => r[key] != null);
  });
  return Array.from(new Set<Metric>([...available, ...spec.rules.map(r => r.metric)]));
}
