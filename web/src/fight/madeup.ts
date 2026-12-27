import type { AirSample } from '../head';
import { Hitter } from '../madeup-hits';
import type { Fight } from './rules';

/** A made-up player with one AirPod in the fist, for ?practice and for the tests. He has no more than a real one: one hand, punches at least 420 ms apart, and a sensor that is sure only later. */
export interface Skill {
  /** Time between two punches, in ms. */
  gap: [number, number];
  /** How hard, 0 to 1, as input.ts reads it from the real speed. */
  hard: [number, number];
  /** Chance that he sees an attack coming and covers up, and how long that takes him. */
  sees: number; answers: [number, number];
}
export const SKILLS = {
  beginner: { gap: [900, 1700], hard: [0.1, 0.55], sees: 0.25, answers: [400, 650] },
  regular: { gap: [650, 1150], hard: [0.25, 0.75], sees: 0.55, answers: [300, 520] },
  strong: { gap: [500, 880], hard: [0.4, 0.95], sees: 0.7, answers: [250, 450] },
} satisfies Record<string, Skill>;

export class MadeUpFighter {
  private wall = 0;
  private next = 400;
  private sureAt = Infinity;
  private hard = 0;
  private coverAt = Infinity;
  private openAt = Infinity;
  private seen = false;
  constructor(private readonly fight: Fight, private readonly skill: Skill, private readonly dice: () => number) {}
  private between([a, b]: readonly [number, number]) { return a + (b - a) * this.dice(); }

  /** Before fight.advance(ms). */
  step(ms: number) {
    const { fight, skill } = this;
    this.wall += ms;
    if (fight.phase !== 'fight') return;
    const { bot, you } = fight, shows = bot.act === 'windup';
    if (shows && !this.seen && this.dice() < skill.sees) { this.coverAt = this.wall + this.between(skill.answers); }
    this.seen = shows;
    if (this.wall >= this.coverAt) { fight.guard(true); this.openAt = this.wall + 500; this.coverAt = Infinity; this.next = Math.max(this.next, this.openAt + 60); }
    if (this.wall >= this.openAt) { fight.guard(false); this.openAt = Infinity; }
    if (this.wall >= this.sureAt) { fight.sure(this.hard); this.sureAt = Infinity; }
    if (this.wall < this.next) return;
    const away = Math.abs(bot.x - you.x);
    if (away > 1.5 || ['gone', 'back', 'fall'].includes(bot.act)) { this.next = this.wall + 120; return; }
    this.hard = this.between(skill.hard);
    fight.swing('right', this.dice() < 0.3 ? 'hook' : 'cross');
    this.sureAt = this.wall + 60 + 140 * this.dice();
    this.next = this.wall + Math.max(420, this.between(skill.gap));
  }
}

/** The made-up player of ?practice: a made-up AirPod in a made-up fist. Its readings go the same way as real ones. */
export class MadeUpFist {
  private readonly arm = new Hitter('punch');
  private at = -Infinity;
  private next = 0;
  private rest = -Infinity;
  private seen = false;
  constructor(private readonly fight: Fight, private readonly dice: () => number) {}
  /** 25 readings a second, as Apple sends them. */
  step(now: number, to: { airpod(s: AirSample): void }) {
    const { fight, dice, arm } = this;
    if (now - this.at < 40) return;
    this.at = now;
    const { bot, you } = fight, shows = bot.act === 'windup';
    // He sees two of three attacks and keeps his fist still. That is his guard.
    if (shows && !this.seen && dice() < 0.66) this.rest = now + 700;
    this.seen = shows;
    if (fight.phase === 'fight' && now > Math.max(this.next, this.rest) && Math.abs(bot.x - you.x) < 1.5 && !['gone', 'back', 'fall'].includes(bot.act)) {
      arm.hit(now, { speed: 480 + 560 * dice(), punch: 'cross', back: 240 });
      this.next = now + 620 + 700 * dice();
    }
    to.airpod({ t: now, up: 0, side: 0, total: 1, pitch: 0, roll: 0, turn: arm.air(now).speed, bud: null });
  }
}
