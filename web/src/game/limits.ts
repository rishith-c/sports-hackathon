import { GameSpec, type Exercise, type Rule } from '../contract';

/** The most the AI may ask of a player, whatever goal they typed. */
export const LIMITS = { sets: [1, 4], repsPerSet: [3, 12], restSeconds: [15, 90], rules: 4, cueWords: 8 } as const;

type Range = readonly [number, number];
/** Targets a person can reach and our sensors can tell apart. A direction that is missing makes no sense for that number. */
const TARGETS: Record<Rule['metric'], Partial<Record<Rule['is'], Range>>> = {
  lowAngle: { atMost: [75, 130] },
  lineOff: { atMost: [8, 30] },
  downMs: { atLeast: [500, 4000] },
  upMs: { atLeast: [400, 3000], atMost: [600, 2000] },
  shake: { atMost: [0.03, 0.3] },
  headTilt: { atMost: [5, 40] },
};

const clamp = (v: number, [lo, hi]: Range) => Math.min(hi, Math.max(lo, v));
const words = (s: string, n: number) => s.trim().split(/\s+/).slice(0, n).join(' ');

function safeRule(rule: Rule, exercise: Exercise): Rule | null {
  const range = TARGETS[rule.metric][rule.is];
  if (!range || !(rule.points > 0) || (rule.metric === 'lineOff' && exercise !== 'pushup')) return null;
  const cue = words(rule.cue, LIMITS.cueWords);
  return cue ? { ...rule, cue, value: clamp(rule.value, range) } : null;
}

/**
 * Turns any answer into a game that is safe to play and can be measured, or null when nothing in it can.
 * A perfect rep is always worth 100 points, so scores from different games compare.
 */
export function makePlayable(answer: unknown): GameSpec | null {
  const parsed = GameSpec.safeParse(answer);
  if (!parsed.success) return null;
  const g = parsed.data, seen = new Set<string>();
  const rules = g.rules.flatMap((r) => {
    const safe = safeRule(r, g.exercise);
    if (!safe || seen.has(safe.metric)) return [];
    seen.add(safe.metric);
    return [safe];
  }).slice(0, LIMITS.rules);
  if (!rules.length || !g.title.trim()) return null;

  const total = rules.reduce((a, r) => a + r.points, 0);
  let left = 100;
  const shared = rules.map((r, i) => {
    const points = i === rules.length - 1 ? left : Math.max(1, Math.round((r.points / total) * 100));
    left -= points;
    return { ...r, points };
  });
  if (shared.some((r) => r.points < 1)) return null;
  return {
    ...g,
    title: words(g.title, 5), rules: shared,
    sets: Math.round(clamp(g.sets, LIMITS.sets)),
    repsPerSet: Math.round(clamp(g.repsPerSet, LIMITS.repsPerSet)),
    restSeconds: Math.round(clamp(g.restSeconds, LIMITS.restSeconds)),
  };
}
