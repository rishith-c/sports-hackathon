import { playerOf, playersFor } from '../form/players';
import { demoValues } from '../arena/tracks';
import { filmOf } from '../arena/demos';
import { hasShot, shotOf } from '../arena/shooters';
import { findShots } from '../form/find';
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
      basis: 'From the 3D demo · ' + player.basis, beside: player.id, demoSkill: movement,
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

// Measure the supplied 3D shot once for comparisons. These values describe
// the animation, never an unrecorded measurement of the real athlete.
const shots = new Map<string, Record<string, number | null>>();
function shotValues(id: string) {
  if (!hasShot(id)) return;
  if (!shots.has(id)) {
    const shot = shotOf(id);
    const film = filmOf({ long: shot.to - shot.from, pose: t => shot.at(t + shot.from).pose }, 1, true, 30);
    shots.set(id, findShots(film)[0]?.values ?? {});
  }
  return shots.get(id);
}

/** Never substitute an unmeasured number or a different player. */
export function referenceValue(stat: Stat, { beside, demoSkill }: Comparison): number | null {
  if (beside === null || stat.from === 'airpods') return null;
  if (beside === 'demo') {
    const n = demoSkill ? demoValues(demoSkill)?.[stat.id] : null;
    return n != null && Number.isFinite(n) ? n : null;
  }
  const value = typeof beside === 'string'
    ? stat.pros?.[beside] ?? (demoSkill === 'shot' ? shotValues(beside) : demoValues(beside + ':' + demoSkill))?.[stat.id]
    : beside.values[stat.id];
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
  const focus = show ?? (!cue ? right : undefined);
  const ref = focus ? referenceValue(focus.stat, choice) : null;
  const pairCard = focus && ref !== null && choice.column ? {
    label: focus.stat.label, you: measured(focus.value, focus.stat),
    teacher: choice.column, example: measured(ref, focus.stat),
  } : null;
  const id = show?.stat.id ?? right?.stat.id;
  const marks = g.attempt.moments;
  const phase: Record<string,string> = {
    setElbow: 'Set', releaseElbow: 'Release', armUp: 'Release', release: 'Release', follow: 'Release',
    kneeBend: g.attempt.skill === 'shot' ? 'Dip' : 'Push', lean: g.attempt.skill === 'shot' ? 'Release' : 'Push',
    cockElbow: 'Arm back', elbowHigh: 'Arm back', stride: 'Step', reach: 'Release',
    handTop: 'Top', rhythm: 'Push', variation: 'Push', faceDown: 'Push',
    legs: 'Take-off', arms: 'Dip', height: 'Top', distance: 'Landing', landing: 'Landing',
  };
  const wanted = id && phase[id];
  const mark = wanted ? marks.find(m => m.label === wanted)
    : marks.find(m => m.label.toLowerCase() === id?.toLowerCase()) ??
      marks.find(m => /^(lowest|release|top|dip|bottom|bounce)$/i.test(m.label));
  const front = g.attempt.frontDepth != null && Number.isFinite(g.attempt.frontDepth);
  return {
    right: right ? pair(right) : front && !cue && !g.attempt.flaw ? 'You reached the target depth.' : null,
    cue, pairCard, difference: show ? pair(show) : null,
    how: show && tip(show)?.how[0] || (player?.skills[0] === g.attempt.skill ? player.learn[0] : null),
    mark,
  };
}
