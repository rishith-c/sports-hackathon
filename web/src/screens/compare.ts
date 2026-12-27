import { playersFor } from '../form/players';
import type { Beside, FormState, Stat } from '../form/types';

type Result = Extract<FormState, { phase: 'result' }>;

export interface Comparison {
  key: string;
  label: string;
  beside: Beside;
  column?: string;
  basis?: string;
}

/** The dropdown keeps stable keys even when switching the replayed attempt. */
export function comparisonOptions(s: Result, index: number): Comparison[] {
  const { skill, attempts, best } = s;
  const options: Comparison[] = [
    { key: '', label: 'Just me', beside: null },
    { key: 'demo', label: '3D demo', beside: 'demo' },
  ];
  if (best && best.attempt.skill === skill.id && best.attempt.frames.length) {
    options.push({
      key: 'best', label: 'My previous best · ' + best.score + '/100',
      column: 'Best', basis: 'Your best attempt before this set.', beside: best.attempt,
    });
  }
  for (const player of playersFor(skill.id)) {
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

/** Demo tracks have no numeric reference. Never substitute another player's numbers. */
export function referenceValue(stat: Stat, { beside }: Comparison): number | null {
  if (beside === null || beside === 'demo') return null;
  const value = typeof beside === 'string' ? stat.pros?.[beside] : beside.values[stat.id];
  return value != null && Number.isFinite(value) ? value : null;
}
