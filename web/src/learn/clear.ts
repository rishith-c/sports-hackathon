import type { RepMetrics, Rule } from '../contract';

/** How far one camera can be off, in degrees. Five centimetres of loose trousers at the hip already read as 9 degrees out of line. */
export const OFF: Partial<Record<keyof RepMetrics, number>> = { lowAngle: 12, lineOff: 12 };

/** Kept, or so near it that the camera cannot tell. */
export function kept({ metric, is, value }: Rule, v: number): boolean {
  const off = OFF[metric] ?? 0;
  return is === 'atMost' ? v <= value + off : v >= value - off;
}

/** What was clearly wrong with a repetition. Speed is no fault, unless the lesson is about nothing else. */
export const faults = (rules: Rule[], rep: RepMetrics): Rule[] => rules.filter((r) => {
  const v = rep[r.metric];
  return v != null && Number.isFinite(v) && !kept(r, v) && (r.metric !== 'downMs' || rules.length === 1);
});
