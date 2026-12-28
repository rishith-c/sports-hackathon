import type { GameSpec, Rep, Rule } from '../contract';
import { faults } from '../learn/clear';
import type { FrontNumbers } from '../moves/front-pushup';
import type { Move } from '../moves/move';
import { isPushup } from '../moves/pushup';
import { assess, formatMetric, metricName } from '../screens/stats';

type Feedback = { cue: string; why: string; easier: string | null; clean: number; total: number; good: boolean | null };
const front = (r: Rep) => (r as Rep & { front?: FrontNumbers }).front;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const action = ({ metric, is, cue }: Rule) => {
  const less = is === 'atMost';
  switch (metric) {
    case 'lowAngle': return less ? 'Lower your chest a little more.' : 'Stop a little higher.';
    case 'lineOff': return 'Move your chest and hips together.';
    case 'downMs': return less ? 'Lower a little faster.' : 'Slow down on the way down.';
    case 'upMs': return less ? 'Press back up faster.' : 'Slow down as you press up.';
    case 'headTilt': return 'Keep your head in line with your back.';
    default: return cue;
  }
};
const observed = (r: Rep, rule: Rule) => `${metricName(rule.metric, 'pushup')} was ${formatMetric(rule.metric, r[rule.metric])}`;
const depth = (f?: FrontNumbers) => f?.depth != null && Number.isFinite(f.depth) ? `You reached ${pct(f.depth)} of the way to level upper arms.` : null;

function explain(r: Rep, rules: Rule[], previous?: Rep) {
  const miss = faults(rules, r)[0], f = front(r);
  if (miss) return {
    cue: action(miss),
    why: `${observed(r, miss)}. Aim for ${formatMetric(miss.metric, miss.value)} or ${miss.is === 'atMost' ? 'less' : 'more'}.`,
  };
  if (r.flaw) {
    if (r.flaw.includes('arm did')) return {
      cue: 'Press evenly through both hands.',
      why: f?.left != null && f.right != null ? `Arm depth was ${pct(f.left)} left and ${pct(f.right)} right.` : r.flaw,
    };
    if (r.flaw.startsWith('Arms')) return { cue: 'Finish with straight arms.', why: 'Your elbows stayed bent at the top.' };
    return { cue: 'Lower your chest a little more.', why: depth(f) ?? (r.lowAngle != null ? `Your elbows reached ${formatMetric('lowAngle', r.lowAngle)}.` : r.flaw) };
  }

  // Praise a change only if we can still see the part that needed work.
  const before = previous && faults(rules, previous)[0];
  if (before && Number.isFinite(r[before.metric])) return { cue: 'Better. Keep that change.', why: `${observed(previous!, before)} and is now ${formatMetric(before.metric, r[before.metric])}.` };
  if (previous?.flaw && r.flaw === null) {
    if (previous.flaw.includes('way down') && (depth(f) || r.lowAngle != null)) return { cue: 'Better depth. Do that again.', why: depth(f) ?? `Your elbows reached ${formatMetric('lowAngle', r.lowAngle)}.` };
    if (previous.flaw.startsWith('Arms')) return { cue: 'You finished the push.', why: 'Your arms straightened at the top.' };
    if (previous.flaw.includes('arm did') && f?.left != null && f.right != null) return { cue: 'More even this time.', why: `Arm depth was ${pct(f.left)} left and ${pct(f.right)} right.` };
  }
  const seen = rules.find(rule => Number.isFinite(r[rule.metric]));
  return { cue: 'Clean rep. Keep it up.', why: depth(f) ?? (seen ? `${observed(r, seen)}.` : 'The camera counted the full movement.') };
}

/** The session owns counting. This describes its most recent push-up without changing the score. */
export function repFeedback(spec: GameSpec, reps: readonly Rep[]): Feedback | null {
  const move = (spec as GameSpec & { move?: Move }).move, last = reps.at(-1);
  if (!last || spec.exercise !== 'pushup' || (move && !isPushup(move))) return null;
  const outcomes = reps.map(rep => assess(spec.rules, rep).outcome);
  const total = reps.length, clean = outcomes.filter(x => x === 'good').length;
  if (outcomes.at(-1) === 'unseen') return {
    cue: 'Keep your arms in view.', why: 'This rep counted. The camera couldn’t check your form.', easier: null, clean, total, good: null,
  };
  const good = outcomes.at(-1) === 'good';
  const easier = !good && outcomes.at(-2) === 'retry' ? 'Try a push-up from your knees.' : null;
  return { ...explain(last, spec.rules, reps.at(-2)), clean, total, good, easier };
}
