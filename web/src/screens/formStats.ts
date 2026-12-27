import { findMove } from '../moves';
import { say, sayRange } from '../form/grade';
import type { Graded, SkillInfo, Stat } from '../form/types';

export function matchingSkills(skills: SkillInfo[], query: string): SkillInfo[] {
  const clean = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
  const term = clean(query);
  if (!term) return skills;
  // A hand drill can also contain the words “basketball” or “shot”.
  // Match a specific drill before the generic movement library.
  const drills = skills.filter(k => k.group === 'Handles');
  const drill = drills.find(k => term.includes(clean(k.name)) || term.includes(clean(k.id)));
  if (drill) return [drill];
  if (drills.length && /dribbl|ballhandling|handles/.test(term)) return drills;
  const direct = skills.filter(skill => [skill.name, skill.id, skill.group].some(name => clean(name).includes(term)));
  if (direct.length) return direct;
  const found = findMove(query);
  const id = found?.as === 'move' ? found.id : found?.as === 'jump' ? found.exercise : null;
  return skills.filter(skill => skill.id === id);
}

export function quantity(n: number, skill: Pick<SkillInfo,'noun'>): string {
  return n + ' ' + skill.noun[n === 1 ? 0 : 1];
}

export function timeLabel(seconds: number): string {
  const whole = Math.max(0,Math.floor(seconds));
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2,'0');
}

export function bestAttempt(attempts: Pick<Graded,'score'>[]): number {
  return attempts.reduce((best, item, i) =>
    best < 0 || (item.score ?? -1) > (attempts[best].score ?? -1) ? i : best, -1);
}

export function measured(value: number | undefined | null, stat: Stat): string {
  return value != null && Number.isFinite(value) ? say(value,stat.unit) : 'Not seen';
}

export function target(stat: Stat): string {
  return stat.low || stat.high ? sayRange(stat) : '—';
}
