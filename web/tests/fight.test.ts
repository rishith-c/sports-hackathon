import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/fight/bot';
import { MadeUpFighter, SKILLS } from '../src/fight/madeup';
import { dice, Fight } from '../src/fight/rules';
import type { FightEvent } from '../src/fight/types';

/** One whole fight, with the bot's attacks written down: how long each was shown before the fist came, in real time. */
function play(level: number, skill: keyof typeof SKILLS | null, seed: number) {
  const fight = new Fight(level, seed), player = skill ? new MadeUpFighter(fight, SKILLS[skill], dice(seed * 7 + 1)) : null, events: FightEvent[] = [];
  let wall = 0, shown = 0, least = Infinity;
  fight.count();
  while (fight.phase !== 'over' && wall < 200_000) {
    player?.step(20); fight.advance(20); wall += 20;
    for (const e of fight.picture().events) {
      events.push(e);
      if (e.k === 'windup') shown = wall;
      if ((e.k === 'hit' && e.hit.by === 'bot') || (e.k === 'miss' && e.who === 'bot') || (e.k === 'dodged' && e.who === 'you')) least = Math.min(least, wall - shown);
    }
  }
  return { fight, events, seconds: wall / 1000 - 3, least };
}

describe('200 made-up fights for each opponent and skill', () => {
  const N = 200, table = Object.fromEntries((Object.keys(SKILLS) as (keyof typeof SKILLS)[]).map((skill) => [skill, LEVELS.map((_, level) => {
    const all = Array.from({ length: N }, (_, i) => play(level, skill, i + 1));
    return { won: all.filter((f) => f.fight.winner === 'you').length / N, seconds: all.map((f) => f.seconds).sort((a, b) => a - b)[N / 2], least: Math.min(...all.map((f) => f.least)), idle: 0 };
  })])) as Record<keyof typeof SKILLS, { won: number; seconds: number; least: number }[]>;
  for (const [skill, row] of Object.entries(table)) console.log(skill.padEnd(9), row.map((r, i) => `${LEVELS[i].name} ${Math.round(r.won * 100)} % ${Math.round(r.seconds)} s`).join('   '));

  it('a beginner mostly beats Rookie and loses to Champion', () => {
    expect(table.beginner[0].won).toBeGreaterThan(0.7);
    expect(table.beginner[4].won).toBeLessThan(0.1);
  });
  it('is winnable for a strong player, and never a sure thing at the top', () => {
    expect(table.strong[4].won).toBeGreaterThan(0.25);
    expect(table.strong[4].won).toBeLessThan(0.85);
  });
  it('every next opponent is harder', () => {
    for (const row of Object.values(table)) row.slice(1).forEach((r, i) => expect(r.won).toBeLessThanOrEqual(row[i].won + 0.05));
  });
  it('shows every attack long enough before it lands', () => {
    for (const row of Object.values(table)) row.forEach((r, i) => expect(r.least).toBeGreaterThanOrEqual(i === 4 ? 300 : 500));
  });
  it('takes about 60 to 90 seconds where the two are a match', () => {
    for (const s of [table.beginner[0], table.regular[1], table.regular[2], table.strong[4]]) { expect(s.seconds).toBeGreaterThan(40); expect(s.seconds).toBeLessThanOrEqual(100); }
  });
});
