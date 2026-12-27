import type { Side } from '../types';
import { Bot, LEVELS, type Seen } from './bot';
import { type FightEvent, type FightState, type Fighter, GONE, type Hit, PLATFORM, type PunchKind, type Who } from './types';

/**
 * The fight itself: two fighters on a platform, three lives each. Damage makes a fighter fly further, and over the edge is one life.
 * No page and no clock of the computer in here: the same seed and the same calls give the same fight.
 */
export const LIVES = 3, FIGHT_S = 90, COUNT_MS = 3000;
/** One small step of the wall's clock. */
const STEP = 10;
const EDGE = PLATFORM / 2, REACH = 1.02, CLOSE = 0.72, NEAR = 0.9;
const G = 14, FRICTION = 9;
/** Faster than this the feet leave the floor. */
const LIFT = 5.2;
const LANDS = 90, YOURS = 300, HIS = 420;
/** How long an arm waits for the sensor to be sure. After that it was no punch. */
const UNSURE_MS = 260;
const COMBO_MS = 700;
/** Your guard that came up this short before the hit was timed well. An old one only softens, and his always does. */
const TIMED_MS = 750;
const DODGE_MS = 460, DODGE_REST = 350;
const AWAY_MS = 1000, DROP = 2.6, DROP_MS = 520, BACK_MS = 900, SAFE_MS = 1500;
/** From here on a hit is solid, and from here on big. */
export const SOLID = 0.4, BIG = 0.75;
export const sizeOf = (s: number): Hit['size'] => (s >= BIG ? 'big' : s >= SOLID ? 'solid' : 'weak');

/** Small, quick and always the same for one seed. */
export function dice(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}

interface Body extends Fighter {
  /** Speed of the feet, beside `push`, the speed a hit gave. */
  walk: number; push: number;
  /** The arm is out, but the sensor is not sure yet. `held` is how long it waits already. */
  unsure: boolean; held: number; hitDone: boolean;
  safeUntil: number; dodged: number;
  /** The run of hits this fighter lands, and when the last one was. */
  run: number; runAt: number;
  felt: number[]; guarding: boolean;
}

const fighter = (x: number, facing: 1 | -1): Body => ({
  x, y: 0, vx: 0, vy: 0, facing, percent: 0, lives: LIVES, bar: 0, act: 'stand', since: 0, length: Infinity, punch: 'jab', hand: 'left', big: false, strength: 0, lands: LANDS, lean: 0, safe: false,
  walk: 0, push: 0, unsure: false, held: 0, hitDone: true, safeUntil: 0, dodged: -Infinity, run: 0, runAt: -Infinity, felt: [], guarding: false,
});
const free = (b: Body) => b.act === 'stand' || b.act === 'walk' || b.act === 'guard';
const onFloor = (b: Body) => b.y <= 0 && Math.abs(b.x) <= EDGE;

export interface Tally { landed: number; blocked: number; longest: number; dodged: number; guarded: number; damage: number; knockouts: number }

export class Fight {
  readonly you = fighter(-1.2, 1);
  readonly bot = fighter(1.2, -1);
  readonly tally: Tally = { landed: 0, blocked: 0, longest: 0, dodged: 0, guarded: 0, damage: 0, knockouts: 0 };
  phase: FightState['phase'] = 'ready';
  winner: Who | null = null;
  t = 0;
  private phaseAt = 0;
  private rest = 0;
  private slow = 0;
  private pace = 1;
  private slowPace = 1;
  private ids = 0;
  private events: FightEvent[] = [];
  private hits: Hit[] = [];
  private past: (Seen & { t: number })[] = [];
  private readonly brain: Bot;
  /** Where you want to go: -1, 0, 1, or null for by itself towards the other. */
  private way: -1 | 0 | 1 | null = null;

  constructor(readonly level: number, seed: number) { this.brain = new Bot(LEVELS[level], dice(seed)); }

  /** Three, two, one. */
  count() { if (this.phase === 'ready') this.enter('count'); }

  // What you do. Each of these answers in the next picture.

  /** Your arm goes out. With `strength` it is a sure punch. Without it, the sensor is still finding out, and sure() must follow. */
  swing(hand: Side, punch: PunchKind, strength: number | null = null): boolean {
    const b = this.you;
    if (this.phase !== 'fight' || !onFloor(b) || !(free(b) || b.act === 'dodge' || (b.act === 'hurt' && b.since > 120) || (b.act === 'punch' && (b.unsure || b.since >= b.lands)))) return false;
    this.throws(b, 'you', punch, hand, strength ?? 0);
    b.unsure = strength === null;
    if (strength !== null) this.decide(b);
    return true;
  }
  /** The sensor is sure now, and knows how hard. Gives false when no arm was waiting for it. */
  sure(strength: number, punch?: PunchKind): boolean {
    const b = this.you;
    if (b.act !== 'punch' || !b.unsure) return false;
    b.unsure = false; b.strength = strength; if (punch) b.punch = punch;
    this.decide(b);
    return true;
  }
  guard(on: boolean) { this.you.guarding = on; }
  walk(way: -1 | 0 | 1 | null) { this.way = way; }
  /** -1 leans to the left of the picture, 1 to the right, 0 back. */
  dodge(lean: number): boolean {
    const b = this.you;
    if (this.phase !== 'fight' || !onFloor(b) || !free(b) || this.t - b.dodged < DODGE_MS + DODGE_REST) return false;
    b.dodged = this.t; b.lean = lean;
    this.act(b, 'dodge', DODGE_MS);
    return true;
  }

  /** The wall's time goes on by this many ms. */
  advance(ms: number) {
    this.rest += Math.min(ms, 250);
    while (this.rest >= STEP) { this.rest -= STEP; this.step(); }
  }

  /** The picture of now, with what happened since the last one. */
  picture(): FightState {
    const events = this.events;
    this.events = [];
    const { t, phase, level, winner, pace } = this, phaseT = t - this.phaseAt;
    return {
      phase, t, phaseT, count: phase === 'count' ? Math.max(1, 3 - Math.floor(phaseT / 1000)) : 0, left: phase === 'fight' ? Math.max(0, FIGHT_S - phaseT / 1000) : phase === 'over' ? 0 : FIGHT_S,
      pace, you: this.you, bot: this.bot, level, events, hits: this.hits.filter((h) => t - h.t < 1500), combo: t - this.you.runAt < COMBO_MS ? this.you.run : 0, winner,
    };
  }

  private enter(p: FightState['phase']) { this.phase = p; this.phaseAt = this.t; }
  // A union loses its shape in Omit, so the event is put together here.
  private tell(e: { k: string; who?: Who; hit?: Hit }) { this.events.push({ id: ++this.ids, t: this.t, ...e } as FightEvent); }
  private act(b: Body, act: Fighter['act'], length = Infinity) { b.act = act; b.since = 0; b.length = length; }
  private throws(b: Body, who: Who, punch: PunchKind, hand: Side, strength: number) {
    this.act(b, 'punch', who === 'you' ? YOURS : HIS);
    b.punch = punch; b.hand = hand; b.strength = strength; b.lands = LANDS; b.big = who === 'bot' && b.big; b.unsure = false; b.held = 0; b.hitDone = false;
    this.tell({ k: 'swing', who });
  }
  /** The bar is full and this one is fast: the big punch, and time slows down. */
  private decide(b: Body) {
    if (b.bar < 1 || b.strength < SOLID) return;
    b.big = true;
    this.slowly(250, 0.3);
  }
  private slowly(ms: number, pace: number) { this.slow = Math.max(this.slow, ms); this.slowPace = pace; }

  private step() {
    this.pace = this.slow > 0 ? this.slowPace : 1;
    this.slow -= STEP;
    const dt = STEP * this.pace;
    this.t += dt;
    if (this.phase === 'ready') return;
    if (this.phase === 'count') { if (this.t - this.phaseAt >= COUNT_MS) { this.enter('fight'); this.tell({ k: 'go' }); } return; }
    const { you, bot } = this;
    this.past.push({ t: this.t, x: you.x, y: you.y, act: you.act, safe: you.safe });
    while (this.past.length > 1 && this.past[1].t <= this.t - LEVELS[this.level].reaction) this.past.shift();
    if (this.phase === 'fight') { this.yours(you); this.his(bot, dt); }
    for (const [b, who] of [[you, 'you'], [bot, 'bot']] as const) { this.arms(b, who, dt); this.moves(b, who, dt); }
    this.apart();
    if (this.phase === 'fight' && this.t - this.phaseAt >= FIGHT_S * 1000) this.end(you.lives !== bot.lives ? (you.lives > bot.lives ? 'you' : 'bot') : you.percent !== bot.percent ? (you.percent < bot.percent ? 'you' : 'bot') : null);
  }

  private yours(b: Body) {
    b.walk = 0;
    if (!onFloor(b)) return;
    const d = this.bot.x - b.x, there = !['gone', 'fall', 'back'].includes(this.bot.act);
    if (free(b)) {
      if (b.guarding && b.act !== 'guard') this.act(b, 'guard');
      else if (!b.guarding && b.act === 'guard') this.act(b, 'stand');
      const to = this.way ?? (there ? (Math.abs(d) > NEAR + 0.03 ? Math.sign(d) : 0) : Math.abs(b.x + 0.6 * b.facing) > 0.15 ? -Math.sign(b.x + 0.6 * b.facing) : 0);
      b.walk = to * (b.act === 'guard' ? 1.1 : 1.7);
    } else if (b.act === 'punch' && b.since < b.lands && Math.abs(d) > NEAR && Math.abs(d) < 1.8) b.walk = Math.sign(d) * 4; // A punch steps in.
  }

  private his(b: Body, dt: number) {
    b.walk = 0;
    if (!onFloor(b)) return;
    const ease = 1 - 0.2 * (LIVES - this.you.lives), will = this.brain.think(this.t, dt, b, this.past[0], b.felt, ease);
    if (will.attack && free(b)) {
      Object.assign(b, { punch: will.attack.punch, hand: will.attack.punch === 'cross' ? 'right' : 'left', strength: will.attack.strength, big: will.attack.big });
      this.act(b, 'windup', will.attack.windup);
      this.tell({ k: 'windup', who: 'bot' });
    } else if (free(b)) {
      if (will.guard && b.act !== 'guard') this.act(b, 'guard');
      else if (!will.guard && b.act === 'guard') this.act(b, 'stand');
      b.walk = will.walk;
    }
  }

  private arms(b: Body, who: Who, dt: number) {
    const before = b.since;
    if (b.act === 'punch' && b.unsure && b.since + dt >= b.lands * 0.85) {
      b.held += dt;
      if (b.held < UNSURE_MS) return;
      // It was no punch after all. The arm goes home and nothing is said about it.
      b.unsure = false; b.hitDone = true;
    }
    b.since += dt;
    if (b.act === 'punch' && !b.hitDone && before < b.lands && b.since >= b.lands) { b.hitDone = true; this.arrives(b, who); }
    if (b.since < b.length) return;
    if (b.act === 'windup') this.throws(b, who, b.punch, b.hand, b.strength);
    else if (b.act === 'gone') { if (this.phase === 'fight') this.returns(b, who); }
    else if (b.act !== 'fly' && b.act !== 'fall') this.act(b, 'stand');
  }

  /** The fist is where it wanted to be. Is somebody there? */
  private arrives(b: Body, who: Who) {
    const [o, whom] = who === 'you' ? [this.bot, 'bot' as const] : [this.you, 'you' as const], d = (o.x - b.x) * b.facing, special = b.big && b.bar >= 1;
    if (special) b.bar = 0;
    if (this.phase !== 'fight' || d < 0 || d > REACH || o.y > 0.9 || o.y < -0.2 || o.safe || ['gone', 'fall', 'back'].includes(o.act)) return this.tell({ k: 'miss', who });
    if (o.act === 'dodge') {
      this.fills(o, whom, 0.2);
      b.length += 350;
      if (whom === 'you') this.tally.dodged++;
      return this.tell({ k: 'dodged', who: whom });
    }
    const blocked = o.act === 'guard', timed = blocked && whom === 'you' && o.since <= TIMED_MS && !special, s = b.strength;
    // A blocked hit neither adds to the run nor ends it.
    if (this.t - b.runAt >= COMBO_MS) b.run = 0;
    if (!blocked) { b.run++; b.runAt = this.t; }
    const damage = Math.round((special ? 20 : 3 + 5.5 * s) * Math.min(1.6, 1 + 0.12 * Math.max(0, b.run - 1)) * (timed ? 0 : blocked ? 0.4 : 1));
    o.percent = Math.min(999, o.percent + damage);
    const v = (special ? 4.4 : 0.8 + 1.8 * s) * (1 + o.percent / 60) * (timed ? 0.25 : blocked ? 0.45 : 1) / (whom === 'bot' ? LEVELS[this.level].weight : 1);
    const hit: Hit = { id: ++this.ids, t: this.t, by: who, punch: b.punch, hand: b.hand, size: special ? 'big' : sizeOf(s), strength: s, blocked, special, damage, combo: b.run, x: o.x - b.facing * 0.16, y: o.y + (b.punch === 'jab' || special ? 1.5 : b.punch === 'hook' ? 1.46 : 1.2) };
    this.hits = [...this.hits.slice(-11), hit];
    this.tell({ k: 'hit', hit });
    if (who === 'you') { this.tally[blocked ? 'blocked' : 'landed']++; this.tally.damage += damage; this.tally.longest = Math.max(this.tally.longest, b.run); }
    else if (timed) this.tally.guarded++;
    if (blocked) { this.fills(o, whom, timed ? 0.3 : 0.08); if (timed) b.length += 300; } else this.fills(b, who, special ? 0 : 0.06 + 0.07 * s);
    if (special) this.slowly(650, 0.25);
    o.push = b.facing * v;
    if (!blocked) o.felt = [...o.felt.slice(-3), this.t];
    if (v >= LIFT) { o.vy = Math.min(6.5, v * 0.5); o.y = Math.max(o.y, 0.01); o.big = false; this.act(o, 'fly'); return; }
    // An attack that he already began goes on through a weak hit, so that hitting fast is not all it takes.
    const holds = whom === 'bot' && o.act === 'windup' && s < LEVELS[this.level].stands;
    if (!blocked && !holds && o.act !== 'fly') { if (whom === 'you' && o.act === 'punch' && !o.hitDone) return; o.big = false; this.act(o, 'hurt', (200 + 200 * s) / (1 + 0.35 * Math.max(0, b.run - 1))); }
  }

  private fills(b: Body, who: Who, part: number) {
    const was = b.bar;
    b.bar = Math.min(1, b.bar + part * (who === 'bot' ? 0.6 : 1));
    if (was < 1 && b.bar >= 1) this.tell({ k: 'full', who });
  }

  private moves(b: Body, who: Who, dt: number) {
    if (b.act === 'gone') return;
    const s = dt / 1000, other = who === 'you' ? this.bot : this.you;
    b.safe = b.act === 'back' || this.t < b.safeUntil;
    if (b.act === 'back') { b.y = DROP * Math.max(0, 1 - (b.since / DROP_MS) ** 2); return; }
    if (onFloor(b) && b.vy <= 0) {
      b.y = 0; b.vy = 0;
      b.push = Math.sign(b.push) * Math.max(0, Math.abs(b.push) - FRICTION * s);
      // Nobody walks off by himself. Only a hit takes a fighter over the edge.
      if (b.walk > 0 && b.x > EDGE - 0.12) b.walk = 0; else if (b.walk < 0 && b.x < 0.12 - EDGE) b.walk = 0;
      b.vx = b.push + b.walk;
      b.x += b.vx * s;
      if (b.act === 'stand' && b.walk) this.act(b, 'walk'); else if (b.act === 'walk' && !b.walk) this.act(b, 'stand');
      if (free(b) && other.act !== 'gone' && other.act !== 'fall') b.facing = other.x >= b.x ? 1 : -1;
      if (Math.abs(b.x) > EDGE) { this.act(b, 'fall'); this.tell({ k: 'edge', who }); this.lastOne(b); }
      return;
    }
    b.vx = b.push;
    b.x += b.vx * s;
    b.vy -= G * s;
    b.y += b.vy * s;
    if (b.act !== 'fall' && Math.abs(b.x) <= EDGE && b.y <= 0) { b.y = 0; b.vy = 0; b.push *= 0.55; this.act(b, 'hurt', 480); return; }
    if (b.act !== 'fall' && Math.abs(b.x) > EDGE && b.y < 0.05) { this.act(b, 'fall'); this.tell({ k: 'edge', who }); this.lastOne(b); }
    if (Math.abs(b.x) > GONE.side || b.y < GONE.down) this.loses(b, who);
  }
  /** The last life goes slowly. */
  private lastOne(b: Body) { if (b.lives === 1) this.slowly(900, 0.35); }

  private loses(b: Body, who: Who) {
    b.lives--;
    this.act(b, 'gone', AWAY_MS);
    b.push = b.walk = b.vx = b.vy = 0;
    this.tell({ k: 'gone', who });
    if (who === 'bot') this.tally.knockouts++;
    if (b.lives <= 0) this.end(who === 'you' ? 'bot' : 'you');
  }

  private returns(b: Body, who: Who) {
    const o = who === 'you' ? this.bot : this.you;
    Object.assign(b, { percent: 0, x: o.x > 0 ? -0.9 : 0.9, y: DROP, facing: o.x > 0 ? 1 : -1, unsure: false, big: false, felt: [], run: 0, safeUntil: this.t + BACK_MS + SAFE_MS, safe: true });
    this.act(b, 'back', BACK_MS);
    this.tell({ k: 'back', who });
  }

  /** Two bodies never stand in each other. */
  private apart() {
    const { you: a, bot: b } = this, d = b.x - a.x, over = CLOSE - Math.abs(d);
    if (over <= 0 || a.y > 1.2 || b.y > 1.2 || a.y < -0.2 || b.y < -0.2 || a.act === 'gone' || b.act === 'gone') return;
    const way = Math.sign(d) || 1, lim = EDGE - 0.05, keep = (x: number) => Math.max(-lim, Math.min(lim, x));
    if (a.act !== 'fall' && a.act !== 'fly') a.x = keep(a.x - (way * over) / 2);
    if (b.act !== 'fall' && b.act !== 'fly') b.x = keep(a.x + way * CLOSE);
    if (Math.abs(b.x - a.x) < CLOSE && a.act !== 'fall' && a.act !== 'fly') a.x = b.x - way * CLOSE;
  }

  private end(winner: Who | null) {
    this.winner = winner;
    this.enter('over');
    for (const [b, who] of [[this.you, 'you'], [this.bot, 'bot']] as const) if (b.act !== 'gone' && b.act !== 'fall' && b.act !== 'fly') this.act(b, winner === who ? 'won' : winner ? 'lost' : 'stand');
    this.you.guarding = false;
    this.tell({ k: 'end' });
  }
}
