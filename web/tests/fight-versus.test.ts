import { describe, expect, it } from 'vitest';
import { FightInput } from '../src/fight/input';
import { COUNT_MS, FIGHT_S, Fight } from '../src/fight/rules';

function advance(f: Fight, ms: number) {
  for (let t = 0; t < ms; t += 100) f.advance(Math.min(ms - t, 100));
}

function start() {
  const f = new Fight(4, 127, true);
  f.count();
  advance(f, COUNT_MS + 600);
  return f;
}

describe('two local fighters', () => {
  it('takes independent key streams and keeps both seats free of bot attacks', () => {
    const f = start();
    const a = new FightInput(), b = new FightInput();
    a.begin(f); b.begin(f.second);
    a.counts = b.counts = true;
    const x = f.you.x, y = f.bot.x;
    a.key('ArrowLeft', true, 1); b.key('ArrowRight', true, 1);
    advance(f, 100);
    expect(f.you.x).toBeLessThan(x);
    expect(f.bot.x).toBeGreaterThan(y);
    a.key('ArrowLeft', false, 110); b.key('ArrowRight', false, 110);
    a.tick(1200); b.tick(1200);
    advance(f, 5000);
    expect(f.picture().events.filter(e => e.k === 'windup' || e.k === 'swing')).toHaveLength(0);
    b.key('KeyK', true, 6400);
    advance(f, 100);
    expect(f.you.percent).toBeGreaterThan(0);
    expect(f.secondTally.landed).toBe(1);
    expect(f.tally.landed).toBe(0);
    expect(f.bot.hand).toBe('right');
  });

  it('keeps delayed confirmations scoped to the player whose arm moved', () => {
    const f = start();
    expect(f.second.swing('left', 'jab')).toBe(true);
    advance(f, 120);
    expect(f.sure(1)).toBe(false);
    expect(f.you.percent).toBe(0);
    expect(f.second.sure(0.8, 'hook')).toBe(true);
    advance(f, 50);
    expect(f.picture().hits).toMatchObject([{ by: 'bot', hand: 'left', punch: 'hook' }]);
  });

  it.each(['you', 'bot'] as const)('allows %s to time a guard, dodge and counter', who => {
    const f = start();
    const [attacker, defender, tally] = who === 'you' ? [f.second, f, f.tally] : [f, f.second, f.secondTally];
    defender.guard(true);
    attacker.swing('right', 'cross', 0.92);
    advance(f, 100);
    expect(f[who].percent).toBe(0);
    expect(tally.guarded).toBe(1);
    expect(f[who].bar).toBeCloseTo(0.3);
    defender.guard(false);
    advance(f, 600);
    expect(defender.dodge(1)).toBe(true);
    attacker.swing('left', 'jab', 0.5);
    advance(f, 100);
    expect(tally.dodged).toBe(1);
    expect(defender.swing('left', 'hook', 0.9)).toBe(true);
    advance(f, 100);
    expect(tally.landed).toBe(1);
  });

  it('trades simultaneous charged punches equally even on the heaviest level', () => {
    const f = start();
    f.you.bar = f.bot.bar = 1;
    f.you.percent = f.bot.percent = 50;
    f.second.swing('right', 'cross', 1);
    f.swing('right', 'cross', 1);
    advance(f, 350);
    const hits = f.picture().hits;
    expect(hits).toHaveLength(2);
    expect(hits[0].t).toBe(hits[1].t);
    expect(hits.every(h => h.special)).toBe(true);
    expect(f.you.percent).toBe(f.bot.percent);
    expect(f.you.x).toBeCloseTo(-f.bot.x);
    expect(f.you.y).toBeCloseTo(f.bot.y);
    expect(f.tally).toEqual(f.secondTally);
  });

  it.each(['you', 'bot'] as const)('brings %s back on the mat, clear of the opponent and protected', who => {
    const f = start(), victim = f[who], rival = who === 'you' ? f.bot : f.you;
    const attacker = who === 'you' ? f.second : f;
    victim.percent = 300;
    const lives = victim.lives;
    attacker.swing('left', 'hook', 1);
    let frames = 0;
    for (let i = 0; i < 350; i++) {
      f.advance(16);
      if (victim.act !== 'back') continue;
      frames++;
      expect(victim.y).toBe(0);
      expect(victim.vy).toBe(0);
      expect(victim.safe).toBe(true);
      expect(Math.abs(victim.x - rival.x)).toBeGreaterThan(0.5);
    }
    expect(frames).toBeGreaterThan(10);
    expect(victim.lives).toBe(lives - 1);
    expect(victim.safe).toBe(false);
  });

  it.each(['you', 'bot'] as const)('awards a final knockout to %s', who => {
    const f = start();
    const [victim, attacker, tally] = who === 'you' ? [f.bot, f, f.tally] : [f.you, f.second, f.secondTally];
    victim.lives = 1;
    victim.percent = 300;
    attacker.swing('left', 'hook', 1);
    advance(f, 4000);
    expect(f.phase).toBe('over');
    expect(f.winner).toBe(who);
    expect(tally.knockouts).toBe(1);
    expect(f.second.swing('left', 'jab', 1)).toBe(false);
  });

  it('ends an idle local round in a draw, with no AI interruptions', () => {
    const f = start();
    advance(f, FIGHT_S * 1000);
    expect(f.phase).toBe('over');
    expect(f.winner).toBeNull();
    expect(f.picture().events.map(e => e.k)).toEqual(['go', 'end']);
  });

  it('resolves a double knockout once and holds the result', () => {
    const f = start();
    f.you.lives = f.bot.lives = 1;
    f.you.percent = f.bot.percent = 300;
    f.second.swing('right', 'cross', 1);
    f.swing('left', 'jab', 1);
    advance(f, 5000);
    expect(f.winner).toBeNull();
    expect(f.phase).toBe('over');
    expect(f.you.lives).toBe(0);
    expect(f.bot.lives).toBe(0);
    expect(f.picture().events.filter(e => e.k === 'end')).toHaveLength(1);
  });

  it('ignores second-seat input during normal AI matches', () => {
    const f = new Fight(0, 123);
    f.count();
    advance(f, COUNT_MS);
    expect(f.second.swing('left', 'jab', 1)).toBe(false);
    expect(f.second.dodge(0)).toBe(false);
    f.second.guard(true);
    f.second.walk(1);
    advance(f, 100);
    expect(f.bot.x).toBeLessThan(1.2);
    expect(f.bot.act).not.toBe('guard');
  });
});

describe('contact and the last life', () => {
  it.each([-1, 1] as const)('keeps a planted player in place when crowded at edge %d', sign => {
    const f = start();
    const [corner, pressure] = sign === 1 ? [f.bot, f] : [f.you, f.second];
    f.you.x = sign === 1 ? 1.4 : -2.45;
    f.bot.x = sign === 1 ? 2.45 : -1.4;
    f.walk(0); f.second.walk(0);
    pressure.walk(sign);
    for (let i = 0; i < 100; i++) {
      f.advance(10);
      expect(f.bot.x - f.you.x).toBeGreaterThanOrEqual(0.95999);
      expect(corner.x).toBeCloseTo(sign * 2.45);
    }
  });

  it('keeps two lunges apart from the opening step through impact', () => {
    const f = start();
    f.you.x = -0.7; f.bot.x = 0.7;
    f.swing('left', 'jab', 0.55);
    f.second.swing('right', 'cross', 0.55);
    for (let i = 0; i < 40; i++) {
      f.advance(10);
      expect(f.bot.x - f.you.x).toBeGreaterThanOrEqual(0.95999);
    }
    expect(f.picture().hits).toHaveLength(2);
  });

  it('launches on a charged hard punch against a vulnerable last life only', () => {
    const test = (strength: number, damage = 50, lives = 1, guard = false, bar = 1) => {
      const f = start();
      f.you.bar = bar;
      f.bot.percent = damage;
      f.bot.lives = lives;
      f.second.guard(guard);
      f.swing('left', 'hook', strength);
      advance(f, 300);
      return { f, hit: f.picture().hits[0] };
    };
    const { f, hit } = test(0.85);
    expect(hit.finish).toBe(true);
    expect(f.bot.act).toBe('fly');
    expect(f.bot.vy).toBeGreaterThan(4);
    expect(f.bot.vx).toBeGreaterThan(8);
    advance(f, 2600);
    expect(f.winner).toBe('you');
    expect(test(0.74).hit.finish).toBe(false);
    expect(test(1, 49).hit.finish).toBe(false);
    expect(test(1, 50, 2).hit.finish).toBe(false);
    expect(test(1, 50, 1, true).hit.finish).toBe(false);
    expect(test(1, 50, 1, false, 0.98).hit.finish).toBe(false);
  });
});
