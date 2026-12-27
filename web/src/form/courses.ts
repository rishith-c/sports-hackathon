import { mastery } from './mastery';
import type { Exercise } from '../contract';
import { DRILLS } from './build/drills';
import { SKILLS } from './skills';
import type { FormLesson, Skill, Stat } from './types';

/** The path of every skill: one thing at a time, then all of it. Limits start wide and get tighter. */
const ATTEMPTS: Record<Skill['group'], number> = { Shooting: 5, Handles: 3, Throwing: 5, Jumps: 3, Strength: 5 };

/** Moves the limits of a stat by a share of the good range. Wider is easier. An end that is open stays open. */
export function ease(s: Stat, by: number): Stat {
  const [a, b] = s.good, open = (s.low ? 0 : 1) + (s.high ? 0 : 1);
  const size = open ? Math.max(4, Math.abs((s.low ? a : b)) * 0.08) : (b - a) * 0.15;
  const round = (v: number) => (s.unit === 's' || s.unit === '×' ? Math.round(v * 20) / 20 : Math.round(v));
  const step = s.unit === 's' || s.unit === '×' ? Math.abs(s.low ? a : b) * 0.2 : size;
  return { ...s, good: [s.low ? round(a - step * by) : a, s.high ? round(b + step * by) : b] };
}

export function make(skill: Skill, n: number, title: string, teaches: string, how: string[], stats: Stat[], o: { pro?: string; xp?: number } = {}): FormLesson {
  const sum = stats.reduce((a, s) => a + s.points, 0) || 1, attempts = skill.stats.length && skill.noun[0] === 'hold' ? 1 : ATTEMPTS[skill.group];
  let left = 100;
  const shared = stats.map((s, i) => { const points = i === stats.length - 1 ? left : Math.round((s.points / sum) * 100); left -= points; return { ...s, points }; });
  return {
    id: `${skill.id}-${n}`, skill: skill.id, title, teaches, how: how.slice(0, 3), needs: 'camera', optional: false, xp: o.xp ?? 20,
    attempts, stats: shared, pro: o.pro ?? (skill.id === 'shot' ? 'klay' : null),
    // Only what the XP and star rules need. Everything else about a form lesson is in stats and attempts.
    spec: { title, goal: teaches, exercise: 'squat' satisfies Exercise, sets: 1, repsPerSet: attempts, restSeconds: 0, rules: [], why: '' },
  };
}

function course(skill: Skill): FormLesson[] {
  const graded = skill.stats.filter((s) => s.points > 0), out: FormLesson[] = [];
  const tipOf = (s: Stat) => s.low && s.high ? (s.id === 'kneeBend' || s.id === 'setElbow' || s.id === 'dip' || s.id === 'cockElbow' ? s.high : s.low) : (s.low ?? s.high)!;
  for (const s of graded) { const t = tipOf(s); out.push(make(skill, out.length + 1, t.title, t.cue, t.how, [ease(s, 1)])); }
  if (graded.length > 1) out.push(make(skill, out.length + 1, 'All together', `Everything about your ${skill.name.toLowerCase()} at once`, ['Same movement every time.', 'Good form first, power later.'], graded.map((s) => ease(s, 0.5)), { xp: 40 }));
  if (skill.id === 'shot') {
    const pick = (...ids: string[]) => skill.stats.filter((s) => ids.includes(s.id)).map((s) => ({ ...s, points: s.points || 25 }));
    out.push(make(skill, out.length + 1, 'Quick like Klay', 'Dip and shoot in one smooth move', ['Start with the ball at your waist.', 'Up and gone, no stop on the way.'], pick('release', 'releaseElbow').map((s) => (s.id === 'release' ? { ...s, good: [0.2, 0.75] } : s)), { pro: 'klay', xp: 40 }));
    out.push(make(skill, out.length + 1, 'High like Ray', 'Let go high, with a long finish', ['Bring the ball up above your head.', 'Reach for the sky and hold it.'], pick('armUp', 'follow', 'releaseElbow').map((s) => (s.id === 'armUp' ? { ...s, good: [54, 82] } : s)), { pro: 'ray', xp: 40 }));
  } else if (graded.length === 1) out.push(make(skill, out.length + 1, 'Again, a bit better', graded[0].low?.cue ?? graded[0].high!.cue, tipOf(graded[0]).how, graded), make(skill, out.length + 2, 'Your best set', 'The tightest limits on this path', ['Same movement every time.', 'Good form first.'], graded.map((s) => ease(s, -0.5)), { xp: 40 }));
  return [...out, ...mastery(skill, out)];
}

export const COURSES: Record<string, FormLesson[]> = Object.fromEntries([...SKILLS, ...DRILLS].map((s) => [s.id, course(s)]));
/** The full grade, outside the path. */
export const fullCheck = (skill: Skill): FormLesson => ({ ...make(skill, 0, `Grade my ${skill.name.toLowerCase()}`, 'Your form, all of it', [skill.setup], skill.stats.filter((s) => s.points > 0)), id: `${skill.id}-check` });
