import type { GameSpec, Rule } from './contract';
import { formatMetric, metricName } from './screens/stats';

/** One step up or down. */
const STEP = 0.05;
/** Past these a target asks for something a body cannot do, or the camera cannot tell. Rules outside them stay as they are. */
const LIMITS: Partial<Record<Rule['metric'], [least: number, most: number]>> = {
  distanceCm: [40, 300], heightCm: [8, 75], flightMs: [150, 750], lowAngle: [70, 150], extendAngle: [130, 172], armSwing: [15, 75],
  landAngle: [70, 140], lineOff: [8, 30], downMs: [500, 3000],
};

/** The same game, a little harder or easier: more or fewer repetitions and every target about 5 percent further. `goal` says what changed. */
export function step(spec: GameSpec, harder: boolean): GameSpec {
  const said: string[] = [], reps = Math.min(12, Math.max(1, spec.repsPerSet + (harder ? 1 : -1)));
  if (reps !== spec.repsPerSet) said.push(`${reps} a set instead of ${spec.repsPerSet}`);
  const rules = spec.rules.map((r) => {
    const limit = LIMITS[r.metric];
    if (!limit || r.value < limit[0] || r.value > limit[1]) return r;
    const up = harder === (r.is === 'atLeast'), value = Math.min(limit[1], Math.max(limit[0], Math.round(r.value * (up ? 1 + STEP : 1 - STEP))));
    if (value === r.value) return r;
    said.push(`${metricName(r.metric, spec.exercise).toLowerCase()} ${r.is === 'atLeast' ? 'at least' : 'at most'} ${formatMetric(r.metric, value)} instead of ${formatMetric(r.metric, r.value)}`);
    return { ...r, value };
  });
  const words = said.length ? `${said.join(', ')}.` : 'nothing left to change.';
  return { ...spec, repsPerSet: reps, rules, goal: `${harder ? 'Harder' : 'Easier'}: ${words}` };
}
