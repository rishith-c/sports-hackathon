import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/fight/bot';
import { MadeUpFighter, SKILLS } from '../src/fight/madeup';
import { finishFight } from '../src/fight/page-xp';
import { dice, Fight, LIVES } from '../src/fight/rules';
import { type FightEvent, PLATFORM } from '../src/fight/types';
import { newProgress, starsFor } from '../src/learn';

type Skill = keyof typeof SKILLS;
/** One whole fight, with the bot's attacks written down: how long each was shown before the fist came, in real time. */
function play(level: number, skill: Skill | null, seed: number, look?: (f: Fight, wall: number) => void) {
  const fight = new Fight(level, seed), player = skill ? new MadeUpFighter(fight, SKILLS[skill], dice(seed * 7 + 1)) : null, events: FightEvent[] = [];
  let wall = 0, shown = 0, least = Infinity;
  fight.count();
  while (fight.phase !== 'over' && wall < 200_000) {
    player?.step(20); fight.advance(20); wall += 20;
    look?.(fight, wall);
    for (const e of fight.picture().events) {
      events.push(e);
      if (e.k === 'windup') shown = wall;
      if ((e.k === 'hit' && e.hit.by === 'bot') || (e.k === 'miss' && e.who === 'bot') || (e.k === 'dodged' && e.who === 'you')) least = Math.min(least, wall - shown);
    }
  }
  return { fight, events, seconds: wall / 1000 - 3, least };
}

describe('200 made-up fights for each opponent and skill', () => {
  const N = 200, rows = (skill: Skill) => LEVELS.map((_, level) => {
    const all = Array.from({ length: N }, (_, i) => play(level, skill, i + 1));
    return { won: all.filter((f) => f.fight.winner === 'you').length / N, seconds: all.map((f) => f.seconds).sort((a, b) => a - b)[N / 2], least: Math.min(...all.map((f) => f.least)) };
  }), table = { beginner: rows('beginner'), regular: rows('regular'), strong: rows('strong') };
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
  it('shows every attack long enough before it lands: half a second, and 0.3 s for the last one', () => {
    for (const row of Object.values(table)) row.forEach((r, i) => expect(r.least).toBeGreaterThanOrEqual(i === 4 ? 300 : 500));
  });
  it('takes about 60 to 90 seconds where the two are a match', () => {
    for (const s of [table.beginner[0], table.regular[1], table.regular[2], table.strong[4]]) { expect(s.seconds).toBeGreaterThan(40); expect(s.seconds).toBeLessThanOrEqual(100); }
  });
});

describe('the rules', () => {
  it('the same seed and the same moves give the same fight, another seed another one', () => {
    const [a, b, c] = [11, 11, 12].map((seed) => play(2, 'regular', seed).events);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('nobody stands in the other, stands beside the platform, or gets a life back', () => {
    for (let level = 0; level < LEVELS.length; level++) for (let seed = 1; seed <= 20; seed++) {
      let lives = [LIVES, LIVES], percent = [0, 0];
      play(level, seed % 2 ? 'regular' : 'strong', seed, (f) => {
        const { you, bot } = f, both = [you, bot];
        for (const b of both) {
          if (![b.x, b.y, b.vx, b.vy, b.percent, b.bar, b.since].every(Number.isFinite)) throw new Error(`not a number: ${JSON.stringify(b)}`);
          if (Math.abs(b.x) > PLATFORM / 2 + 1e-6 && ['stand', 'walk', 'guard', 'windup', 'punch', 'dodge', 'hurt'].includes(b.act)) throw new Error(`${b.act} at ${b.x}`);
          if (b.bar < 0 || b.bar > 1) throw new Error(`bar ${b.bar}`);
        }
        const floor = both.every((b) => b.y >= 0 && b.y < 1.2 && !['gone', 'fall', 'fly', 'back'].includes(b.act));
        if (floor && Math.abs(you.x - bot.x) < 0.7) throw new Error(`${Math.abs(you.x - bot.x)} m apart: ${you.act} ${you.x}, ${bot.act} ${bot.x}`);
        both.forEach((b, i) => { if (b.lives > lives[i] || b.lives < lives[i] - 1) throw new Error('lives'); if (b.percent < percent[i] && b.act !== 'back') throw new Error('percent went down'); });
        lives = both.map((b) => b.lives); percent = both.map((b) => b.percent);
      });
    }
  });

  it('a harder hit does more, a higher percent throws further, and over the edge is one life', () => {
    const thrown = (strength: number, percent: number) => {
      const f = new Fight(0, 1); f.count(); f.advance(250); while (f.phase !== 'fight') f.advance(50);
      Object.assign(f.you, { x: -0.5 }); Object.assign(f.bot, { x: 0.35, percent });
      f.swing('right', 'cross', strength);
      let far = 0; for (let i = 0; i < 70; i++) { f.advance(20); far = Math.max(far, f.bot.x); if (f.bot.act === 'gone') break; }
      return { far: far - 0.35, percent: f.bot.percent - percent, lives: f.bot.lives };
    };
    const [weak, hard, hurt, out] = [thrown(0.2, 0), thrown(0.95, 0), thrown(0.95, 70), thrown(1, 260)];
    console.log(`thrown: weak ${weak.far.toFixed(2)} m, hard ${hard.far.toFixed(2)} m, hard at 70 % ${hurt.far.toFixed(2)} m, hard at 260 % ${out.far.toFixed(2)} m and ${out.lives} lives left`);
    expect(hard.percent).toBeGreaterThan(weak.percent);
    expect(hard.far).toBeGreaterThan(weak.far * 1.5);
    expect(hurt.far).toBeGreaterThan(hard.far * 1.5);
    expect(out.lives).toBe(LIVES - 1);
  });

  it('a well timed guard takes nothing and fills the bar, an old one only softens, and a dodge makes him miss', () => {
    const met = (ready: (f: Fight, shown: number) => void) => {
      const f = new Fight(3, 5); f.count();
      let shown = -1;
      for (let wall = 0; wall < 30_000; wall += 10) {
        f.advance(10);
        if (f.phase === 'fight' && f.bot.act === 'windup') { shown = shown < 0 ? 0 : shown + 10; }
        ready(f, shown);
        for (const e of f.picture().events) if ((e.k === 'hit' && e.hit.by === 'bot') || (e.k === 'dodged' && e.who === 'you')) return { e, bar: f.you.bar, percent: f.you.percent };
      }
      throw new Error('he never came');
    };
    const open = met(() => {}), old = met((f) => f.guard(true)), timed = met((f, s) => { if (s === 300) f.guard(true); }), away = met((f, s) => { if (s === 450) f.dodge(0); });
    expect(open.percent).toBeGreaterThan(6);
    expect(old.percent).toBeGreaterThan(0);
    expect(old.percent).toBeLessThan(open.percent * 0.6);
    expect(timed.percent).toBe(0);
    expect(timed.bar).toBeGreaterThan(old.bar);
    expect(away.e.k).toBe('dodged');
    expect(away.percent).toBe(0);
  });

  it('a full bar makes the next fast punch the big one, in slow motion, and a weak one keeps it for later', () => {
    const f = new Fight(0, 3); f.count(); while (f.phase !== 'fight') f.advance(50);
    Object.assign(f.you, { x: -0.5, bar: 1 }); Object.assign(f.bot, { x: 0.35 });
    const next = (strength: number) => { f.swing('right', 'cross', strength); let slow = 1; const hits: { special: boolean; damage: number }[] = []; for (let i = 0; i < 40; i++) { f.advance(10); const p = f.picture(); slow = Math.min(slow, p.pace); p.events.forEach((e) => { if (e.k === 'hit' && e.hit.by === 'you') hits.push(e.hit); }); } return { slow, hits }; };
    const weak = next(0.2);
    expect(weak.hits[0]?.special).toBe(false);
    expect([weak.slow, f.you.bar]).toEqual([1, 1]);
    Object.assign(f.bot, { x: f.you.x + 0.85, y: 0, push: 0, act: 'stand' });
    const fast = next(0.9);
    expect(fast.hits[0]?.special).toBe(true);
    expect(fast.hits[0].damage).toBeGreaterThan(15);
    expect(fast.slow).toBeLessThan(0.4);
    expect(f.you.bar).toBe(0);
  });

  it('an arm that the sensor takes back hits nobody', () => {
    const f = new Fight(0, 3); f.count(); while (f.phase !== 'fight') f.advance(50);
    Object.assign(f.you, { x: -0.5 }); Object.assign(f.bot, { x: 0.35 });
    expect(f.swing('right', 'cross')).toBe(true);
    const seen: string[] = []; for (let i = 0; i < 60; i++) { f.advance(10); f.picture().events.forEach((e) => { if (e.k === 'hit' && e.hit.by === 'you') seen.push('hit'); }); }
    expect(seen).toEqual([]);
    expect(f.sure(1)).toBe(false);
    expect(f.bot.percent).toBe(0);
  });

  it('a sure punch is on him within 120 ms of the first news of it', () => {
    for (const known of [null, 0, 60]) {
      const f = new Fight(0, 3); f.count(); while (f.phase !== 'fight') f.advance(50);
      Object.assign(f.you, { x: -0.5 }); Object.assign(f.bot, { x: 0.35 });
      f.swing('right', 'cross', known === null ? 0.6 : null);
      let ms = 0, moved = 0; while (ms < 400 && !f.picture().events.some((e) => e.k === 'hit')) { if (known !== null && ms === known) f.sure(0.6); f.advance(10); ms += 10; if (!moved && f.you.act === 'punch' && f.you.since > 0) moved = ms; }
      expect(moved).toBeLessThanOrEqual(10);
      expect(ms).toBeLessThanOrEqual(120);
    }
  });
});

describe('the bot', () => {
  it('does not know what your sensors say: he acts the same until he could have seen it', () => {
    for (let level = 0; level < LEVELS.length; level++) for (let seed = 1; seed <= 12; seed++) {
      // Two fights, the same up to one punch into the air, too far away to touch him.
      const run = (punch: boolean) => {
        const f = new Fight(level, seed), what: string[] = []; f.count(); while (f.phase !== 'fight') f.advance(50);
        f.walk(0); Object.assign(f.you, { x: -2.3 }); Object.assign(f.bot, { x: 2.2 });
        if (punch) f.swing('right', 'cross', 1);
        for (let ms = 0; ms < LEVELS[level].reaction - 20; ms += 10) { f.advance(10); what.push(`${f.bot.act} ${f.bot.x.toFixed(4)}`); }
        return what;
      };
      expect(run(true)).toEqual(run(false));
    }
  });
  it('goes easier on you after each life you lose', () => {
    // How much he would do to somebody who only stands there, in ten minutes.
    const harm = (lives: number) => {
      let sum = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const f = new Fight(2, seed); f.count(); while (f.phase !== 'fight') f.advance(50);
        for (let ms = 0; ms < 20_000; ms += 20) {
          Object.assign(f.you, { lives, percent: 0, x: 0, y: 0, push: 0 });
          if (f.you.act !== 'stand' && f.you.act !== 'walk') Object.assign(f.you, { act: 'stand', since: 0, length: Infinity, vy: 0 });
          f.advance(20);
          for (const e of f.picture().events) if (e.k === 'hit' && e.hit.by === 'bot') sum += e.hit.damage;
        }
      }
      return sum;
    };
    const [three, two, one] = [harm(3), harm(2), harm(1)];
    console.log(`damage in 10 minutes: ${three} with three lives, ${two} with two, ${one} with one`);
    expect(two).toBeLessThan(three * 0.95);
    expect(one).toBeLessThan(two * 0.95);
  });
  it('beats somebody who does nothing at all', () => {
    for (let level = 0; level < LEVELS.length; level++) for (let seed = 1; seed <= 10; seed++) expect(play(level, null, seed).fight.winner).toBe('bot');
  });
  it('is not beaten by a guard alone', () => {
    for (let level = 1; level < LEVELS.length; level++) for (let seed = 1; seed <= 10; seed++) expect(play(level, null, seed, (f) => f.guard(true)).fight.winner).toBe('bot');
  });
});

describe('XP goes through the progress of the app', () => {
  const day = new Date(2026, 11, 27, 15);
  it('a win earns the most, a lost fight a part, and the same fight again on the same day nothing', () => {
    const won = finishFight(newProgress(), 0, true, 3, 40, day), lost = finishFight(newProgress(), 0, false, 1, 40, day);
    expect(won.earned).toMatchObject({ xp: 20, stars: 3, streak: 1 });
    expect(lost.earned.xp).toBeGreaterThan(0);
    expect(lost.earned.xp).toBeLessThan(won.earned.xp);
    expect(starsFor(lost.progress, 'fight-1')).toBeLessThan(3);
    expect(finishFight(won.progress, 0, true, 3, 40, day).earned.xp).toBe(0);
    // Winning after a lost fight still pays for the rest.
    expect(finishFight(lost.progress, 0, true, 3, 40, day).earned.xp).toBe(20 - lost.earned.xp);
  });
  it('the keys alone measure nothing, so they earn nothing', () => {
    const p = newProgress(), r = finishFight(p, 4, true, 3, 0, day);
    expect(r.progress).toEqual(p);
    expect(r.earned.xp).toBe(0);
  });
});
