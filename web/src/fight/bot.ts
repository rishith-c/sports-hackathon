import type { Fighter, PunchKind } from './types';

/** The five opponents. Times in ms, speeds in metres a second, chances from 0 to 1. Tuned with made-up fights, see tests/fight.test.ts. */
export interface Level {
  name: string;
  /** One line about him, for the choice of level. */
  about: string;
  /** How long every attack is shown before the fist leaves. */
  windup: number;
  /** Mean time between two attacks once he stands close. */
  every: number;
  /** Weakest and hardest punch, 0 to 1. */
  strength: [number, number];
  /** How much of his waiting he spends behind his guard, and the chance that he covers up after two hits in a row. */
  guard: number;
  /** He sees you this much later than it happens. */
  reaction: number;
  walk: number;
  /** Chance that another attack follows at once. */
  again: number;
  /** Chance of a mistake: he hits too early, or stands there and thinks. */
  slip: number;
  /** A hit below this strength does not stop an attack that he already began. */
  stands: number;
  /** The heavier, the less a hit throws him. */
  weight: number;
}

export const LEVELS: readonly Level[] = [
  { name: 'Rookie', about: 'Slow, and easy to read', windup: 700, every: 1900, strength: [0.15, 0.45], guard: 0.1, reaction: 550, walk: 0.9, again: 0, slip: 0.35, stands: 0.25, weight: 1 },
  { name: 'Regular', about: 'Hits back when you wait', windup: 600, every: 950, strength: [0.35, 0.7], guard: 0.3, reaction: 420, walk: 1.2, again: 0.2, slip: 0.18, stands: 0.5, weight: 1.15 },
  { name: 'Quick', about: 'Light punches, one after the other', windup: 500, every: 600, strength: [0.35, 0.65], guard: 0.42, reaction: 340, walk: 1.6, again: 0.5, slip: 0.12, stands: 0.65, weight: 1.2 },
  { name: 'Heavy', about: 'Few punches, and each one counts', windup: 620, every: 850, strength: [0.75, 1], guard: 0.5, reaction: 340, walk: 1.2, again: 0.2, slip: 0.08, stands: 0.9, weight: 1.6 },
  { name: 'Champion', about: 'Fast, hard, and rarely wrong', windup: 300, every: 620, strength: [0.75, 1], guard: 0.68, reaction: 240, walk: 1.7, again: 0.4, slip: 0.03, stands: 0.95, weight: 2.2 },
];

/** What he knows about you: where you stood and what you did a moment ago. Never what your sensors say. */
export interface Seen { x: number; y: number; act: Fighter['act']; safe: boolean }
export interface Intent { walk: number; guard: boolean; attack: { punch: PunchKind; strength: number; windup: number; big: boolean } | null }

const PUNCHES: PunchKind[] = ['jab', 'cross', 'hook'];

export class Bot {
  private wait: number;
  private coverUntil = -Infinity;
  private asked = -Infinity;
  private idleUntil = -Infinity;
  /** Behind his guard while he waits, until then he thinks again. */
  private waits = { up: false, until: -Infinity };
  constructor(readonly level: Level, private readonly dice: () => number) { this.wait = level.every * 0.8; }

  /** `felt` are the times at which he was hit. `ease` is 1, and less after you lost a life: then he waits longer and hits softer. */
  think(t: number, dt: number, me: Fighter, you: Seen, felt: number[], ease: number): Intent {
    const { level: l, dice } = this, out: Intent = { walk: 0, guard: false, attack: null };
    if (me.act !== 'stand' && me.act !== 'walk' && me.act !== 'guard') return out;
    // Two hits in a row: he covers up, or forgets to.
    const last = felt.at(-1) ?? -Infinity;
    if (last !== this.asked && felt.length > 1 && last - felt[felt.length - 2] < 1000) {
      this.asked = last;
      if (dice() < l.guard * ease) this.coverUntil = t + 450 + 450 * dice();
    }
    if (t < this.coverUntil) return { ...out, guard: true };
    if (t < this.idleUntil) return out;
    const away = Math.abs(you.x - me.x), to = Math.sign(you.x - me.x) || 1;
    if (you.safe || ['gone', 'fall', 'fly', 'back'].includes(you.act)) {
      // Nobody to hit. He goes back to his own side of the middle and does not wait at the edge.
      const home = me.x > 0 ? 0.8 : -0.8;
      return { ...out, walk: Math.abs(home - me.x) > 0.1 ? Math.sign(home - me.x) * l.walk * 0.7 : 0 };
    }
    if (away > 0.95) out.walk = to * l.walk;
    if (away > 1.5) return out;
    this.wait -= dt * ease;
    if (this.wait > 0) {
      if (t > this.waits.until) this.waits = { up: dice() < l.guard * ease, until: t + 400 + 500 * dice() };
      return { ...out, guard: this.waits.up };
    }
    const slips = dice() < l.slip;
    // Too early is a real mistake: the fist does not reach you. Now and then he only thinks.
    if (away > (slips ? 1.5 : 1)) return out;
    if (slips && dice() < 0.5) { this.idleUntil = t + 500 + 600 * dice(); this.wait = l.every * 0.4; return { ...out, walk: 0 }; }
    this.wait = dice() < l.again ? 60 : l.every * (0.6 + 0.8 * dice());
    const big = me.bar >= 1;
    out.walk = 0;
    out.attack = { punch: PUNCHES[Math.floor(dice() * 3)], strength: (l.strength[0] + (l.strength[1] - l.strength[0]) * dice()) * (0.6 + 0.4 * ease), windup: big ? Math.max(800, l.windup * 1.3) : l.windup, big };
    return out;
  }
}
