import { playerOf, playersFor } from '../form/players';
import { demoValues } from '../arena/tracks';
import { measured, target } from './formStats';
import type { Beside, FormState, Graded, Stat } from '../form/types';

type Result = Extract<FormState, { phase: 'result' }>;

export interface Comparison {
  key: string;
  label: string;
  beside: Beside;
  column?: string;
  basis?: string;
  demoSkill?: string;
}

/** The dropdown keeps stable keys even when switching the replayed attempt. */
export function comparisonOptions(s: Result, index: number): Comparison[] {
  const { skill, attempts, best } = s;
  const movement = attempts[index]?.attempt.skill ?? skill.id;
  const options: Comparison[] = [
    { key: '', label: 'Just me', beside: null },
    { key: 'demo', label: '3D coach', beside: 'demo', demoSkill: movement, column: 'Coach', basis: 'Coach numbers come from the 3D demonstration. Your grade uses the lesson targets.' },
  ];
  if (best && best.attempt.skill === skill.id && best.attempt.frames.length) {
    options.push({
      key: 'best', label: 'My previous best · ' + best.score + '/100',
      column: 'Best', basis: 'Your best attempt before this set.', beside: best.attempt,
    });
  }
  for (const player of playersFor(movement)) {
    options.push({
      key: player.id, label: player.name, column: player.short,
      basis: player.name + ' · ' + player.basis, beside: player.id,
    });
  }
  const noun = skill.noun[0];
  attempts.forEach(({ attempt, score }, i) => {
    if (i === index || !attempt.frames.length) return;
    const column = noun[0].toUpperCase() + noun.slice(1) + ' ' + (i + 1);
    options.push({
      key: 'attempt-' + i, label: column + (score === null ? '' : ' · ' + score + '/100'),
      column, beside: attempt,
    });
  });
  return options;
}

/** Never substitute an unmeasured number or a different player. */
export function referenceValue(stat: Stat, { beside, demoSkill }: Comparison): number | null {
  if (beside === null || stat.from === 'airpods') return null;
  if (beside === 'demo') {
    const n = demoSkill ? demoValues(demoSkill)?.[stat.id] : null;
    return n != null && Number.isFinite(n) ? n : null;
  }
  const value = typeof beside === 'string' ? stat.pros?.[beside] : beside.values[stat.id];
  return value != null && Number.isFinite(value) ? value : null;
}

/** The lesson teacher wins. A copied player must actually teach this skill. */
export function teacherKey(choices: Comparison[], pro?: string | null, copied?: string | null) {
  const available = choices.filter(c => typeof c.beside === 'string' && c.beside !== 'demo');
  return available.find(c => c.key === pro)?.key ?? available.find(c => c.key === copied)?.key
    ?? available[0]?.key ?? 'demo';
}

/** Explain the selected rep only. A teacher is an example, never the grading threshold. */
export function coaching(g: Graded, choice: Comparison, correction?: string | null) {
  const checks = g.checks.filter(c => c.stat.points > 0 && c.ok !== null && c.value != null && Number.isFinite(c.value));
  const right = checks.find(c => c.ok && referenceValue(c.stat, choice) !== null) ?? checks.find(c => c.ok);
  const missed = checks.filter(c => !c.ok);
  const tip = (c: Graded['checks'][number]) => c.value! < c.stat.good[0] ? c.stat.low : c.stat.high;
  const fix = missed.find(c => tip(c)?.cue === (correction ?? g.cue)) ?? missed[0];
  const player = typeof choice.beside === 'string' ? playerOf(choice.beside) : null;
  const name = choice.column ?? 'Target';
  function pair(c: Graded['checks'][number]) {
    const ref = referenceValue(c.stat, choice);
    return c.stat.label + ' · You ' + measured(c.value, c.stat) +
      (ref === null ? ' · Target ' + target(c.stat) : ' · ' + name + ' ' + measured(ref, c.stat));
  }
  const cue = correction ?? g.cue ?? (fix && tip(fix)?.cue);
  const show = fix && (!cue || tip(fix)?.cue === cue) ? fix : undefined;
  const id = show?.stat.id ?? right?.stat.id;
  const marks = g.attempt.moments;
  const mark = marks.find(m => m.label.toLowerCase() === id?.toLowerCase()) ??
    marks.find(m => /^(lowest|release|top|dip|bottom|bounce)$/i.test(m.label));
  const front = g.attempt.frontDepth != null && Number.isFinite(g.attempt.frontDepth);
  return {
    right: right ? pair(right) : front && !cue && !g.attempt.flaw ? 'You reached the target depth.' : null,
    cue, difference: show ? pair(show) : null,
    how: show && tip(show)?.how[0] || (player?.skills[0] === g.attempt.skill ? player.learn[0] : null),
    mark,
  };
}
