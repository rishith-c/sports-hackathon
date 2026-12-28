import type { Side } from '../types';
import type { Moves } from './input';
import { Bot, LEVELS, type Seen } from './bot';
import { type FightEvent, type FightState, type Fighter, GONE, type Hit, PLATFORM, type PunchKind, type Who } from './types';

/**
 * The fight itself: two fighters on a platform, three lives each. Damage makes a fighter fly further, and over the edge is one life.
 * No page and no clock of the computer in here: the same seed and the same calls give the same fight.
 */
export const LIVES = 3, FIGHT_S = 90, COUNT_MS = 3000;
/** One small step of the wall's clock. */
const STEP = 10;
const EDGE = PLATFORM / 2, REACH = 1.12, CLOSE = 0.96, NEAR = 0.96;
const G = 14, FRICTION = 9;
/** Faster than this the feet leave the floor. */
const LIFT = 5.2;
const LANDS = 90, YOURS = 300, HIS = 420;
/** How long an arm waits for the sensor to be sure. After that it was no punch. */
const UNSURE_MS = 260;
const COMBO_MS = 700;
/** Your guard that came up this short before the hit was timed well. A held guard and every AI guard only soften the hit. */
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
  /** null follows the other player automatically, 0 holds position. */
  way: -1 | 0 | 1 | null;
  /** The arm is out, but the sensor is not sure yet. `held` is how long it waits already. */
  unsure: boolean; held: number; hitDone: boolean;
  safeUntil: number; dodged: number;
  /** The run of hits this fighter lands, and when the last one was. */
  run: number; runAt: number;
  felt: number[]; guarding: boolean;
}

const fighter = (x: number, facing: 1 | -1): Body => ({
  x, y: 0, vx: 0, vy: 0, facing, percent: 0, lives: LIVES, bar: 0, act: 'stand', since: 0, length: Infinity, punch: 'jab', hand: 'left', big: false, strength: 0, lands: LANDS, lean: 0, safe: false,
  way: null, walk: 0, push: 0, unsure: false, held: 0, hitDone: true, safeUntil: 0, dodged: -Infinity, run: 0, runAt: -Infinity, felt: [], guarding: false,
});
const free = (b: Body) => b.act === 'stand' || b.act === 'walk' || b.act === 'guard';
const onFloor = (b: Body) => b.y <= 0 && Math.abs(b.x) <= EDGE;

export interface Tally { landed: number; blocked: number; longest: number; dodged: number; guarded: number; damage: number; knockouts: number }

const newTally = (): Tally => ({ landed: 0, blocked: 0, longest: 0, dodged: 0, guarded: 0, damage: 0, knockouts: 0 });

export class Fight implements Moves {
  readonly you = fighter(-1.2, 1);
  readonly bot = fighter(1.2, -1);
  readonly tally = newTally();
  readonly secondTally = newTally();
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
  private readonly brain: Bot | null;

  constructor(readonly level: number, seed: number, readonly versus = false) {
    this.brain = versus ? null : new Bot(LEVELS[level], dice(seed));
  }

  /** Feed another FightInput here in a local match. The stage still knows the right seat as "bot". */
  readonly second: Moves = {
    swing: (hand, punch, strength = null) => this.versus && this.strike('bot', hand, punch, strength),
    sure: (strength, punch) => this.versus && this.confirm(this.bot, strength, punch),
    guard: on => { if (this.versus) this.bot.guarding = on; },
    walk: way => { if (this.versus) this.bot.way = way; },
    dodge: lean => this.versus && this.evade(this.bot, lean),
  };

  /** Three, two, one. */
  count() { if (this.phase === 'ready') this.enter('count'); }

  // What you do. Each of these answers in the next picture.

  /** Your arm goes out. With `strength` it is a sure punch. Without it, the sensor is still finding out, and sure() must follow. */
  swing(hand: Side, punch: PunchKind, strength: number | null = null): boolean {
    return this.strike('you', hand, punch, strength);
  }
  private strike(who: Who, hand: Side, punch: PunchKind, strength: number | null) {
    const b = this[who];
    if (this.phase !== 'fight' || !onFloor(b) || !(free(b) || b.act === 'dodge' || (b.act === 'hurt' && b.since > 120) || (b.act === 'punch' && (b.unsure || b.since >= b.lands)))) return false;
    this.throws(b, who, punch, hand, strength ?? 0);
    b.unsure = strength === null;
    if (strength !== null) this.decide(b);
    return true;
  }
  /** The sensor is sure now, and knows how hard. Gives false when no arm was waiting for it. */
  sure(strength: number, punch?: PunchKind): boolean {
    return this.confirm(this.you, strength, punch);
  }
  private confirm(b: Body, strength: number, punch?: PunchKind) {
    if (b.act !== 'punch' || !b.unsure) return false;
    b.unsure = false; b.strength = strength; if (punch) b.punch = punch;
    this.decide(b);
    return true;
  }
  guard(on: boolean) { this.you.guarding = on; }
  walk(way: -1 | 0 | 1 | null) { this.you.way = way; }
  /** -1 leans to the left of the picture, 1 to the right, 0 back. */
  dodge(lean: number): boolean {
    return this.evade(this.you, lean);
  }
  private evade(b: Body, lean: number) {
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
    this.act(b, 'punch', who === 'you' || this.versus ? YOURS : HIS);
    b.punch = punch; b.hand = hand; b.strength = strength; b.lands = LANDS; b.big = !this.versus && who === 'bot' && b.big; b.unsure = false; b.held = 0; b.hitDone = false;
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
    if (this.versus && this.phase === 'over') {
      // A held arrow cannot walk the winner off the edge during the result animation.
      this.you.since += dt; this.bot.since += dt;
      return;
    }
    if (this.phase === 'count') { if (this.t - this.phaseAt >= COUNT_MS) { this.enter('fight'); this.tell({ k: 'go' }); } return; }
    const { you, bot } = this;
    const ax = you.x, bx = bot.x;
    if (this.brain) {
      this.past.push({ t: this.t, x: you.x, y: you.y, act: you.act, safe: you.safe });
      while (this.past.length > 1 && this.past[1].t <= this.t - LEVELS[this.level].reaction) this.past.shift();
      if (this.phase === 'fight') { this.human(you, bot); this.his(bot, dt, this.brain); }
      for (const [b, who] of [[you, 'you'], [bot, 'bot']] as const) { this.arms(b, who, dt); this.moves(b, who, dt); }
    } else {
      if (this.phase === 'fight') { this.human(you, bot); this.human(bot, you); }
      // Commit both contacts before either fighter is moved or knocked out of a punch.
      const first = this.arms(you, 'you', dt), second = this.arms(bot, 'bot', dt);
      const secondSpecial = bot.big && bot.bar >= 1;
      if (first) this.arrives(you, 'you');
      if (second) this.arrives(bot, 'bot', secondSpecial);
      this.moves(you, 'you', dt);
      this.moves(bot, 'bot', dt);
      if (this.phase === 'fight' && (!you.lives || !bot.lives)) this.end(you.lives === bot.lives ? null : you.lives ? 'you' : 'bot');
    }
    this.apart(ax, bx);
    if (this.phase === 'fight' && this.t - this.phaseAt >= FIGHT_S * 1000) this.end(you.lives !== bot.lives ? (you.lives > bot.lives ? 'you' : 'bot') : you.percent !== bot.percent ? (you.percent < bot.percent ? 'you' : 'bot') : null);
  }

  private human(b: Body, other: Body) {
    b.walk = 0;
    if (!onFloor(b)) return;
    const d = other.x - b.x, there = !['gone', 'fall', 'back'].includes(other.act);
    if (free(b)) {
      if (b.guarding && b.act !== 'guard') this.act(b, 'guard');
      else if (!b.guarding && b.act === 'guard') this.act(b, 'stand');
      const to = b.way ?? (there ? (Math.abs(d) > NEAR + 0.03 ? Math.sign(d) : 0) : Math.abs(b.x + 0.6 * b.facing) > 0.15 ? -Math.sign(b.x + 0.6 * b.facing) : 0);
      b.walk = to * (b.act === 'guard' ? 1.1 : 1.7);
    } else if (b.act === 'punch' && b.since < b.lands && Math.abs(d) > NEAR && Math.abs(d) < 1.8) b.walk = Math.sign(d) * 4; // A punch steps in.
  }

  private his(b: Body, dt: number, brain: Bot) {
    b.walk = 0;
    if (!onFloor(b)) return;
    const ease = 1 - 0.2 * (LIVES - this.you.lives), will = brain.think(this.t, dt, b, this.past[0], b.felt, ease);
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
    if (b.act === 'punch' && !b.hitDone && before < b.lands && b.since >= b.lands) {
      b.hitDone = true;
      if (this.versus) return true;
      this.arrives(b, who);
    }
    if (b.since < b.length) return;
    if (b.act === 'windup') this.throws(b, who, b.punch, b.hand, b.strength);
    else if (b.act === 'gone') { if (this.phase === 'fight') this.returns(b, who); }
    else if (b.act !== 'fly' && b.act !== 'fall') this.act(b, 'stand');
  }

  /** The fist is where it wanted to be. Is somebody there? */
  private arrives(b: Body, who: Who, special = b.big && b.bar >= 1) {
    const [o, whom] = who === 'you' ? [this.bot, 'bot' as const] : [this.you, 'you' as const], d = (o.x - b.x) * b.facing;
    const attacker = who === 'you' ? this.tally : this.secondTally;
    const defender = whom === 'you' ? this.tally : this.secondTally;
    if (special) b.bar = 0;
    if (this.phase !== 'fight' || d < 0 || d > REACH || o.y > 0.9 || o.y < -0.2 || o.safe || ['gone', 'fall', 'back'].includes(o.act)) return this.tell({ k: 'miss', who });
    if (o.act === 'dodge') {
      this.fills(o, whom, 0.2);
      b.length += 350;
      defender.dodged++;
      return this.tell({ k: 'dodged', who: whom });
    }
    const blocked = o.act === 'guard', timed = blocked && (this.versus || whom === 'you') && o.since <= TIMED_MS && !special, s = b.strength;
    // A blocked hit neither adds to the run nor ends it.
    if (this.t - b.runAt >= COMBO_MS) b.run = 0;
    if (!blocked) { b.run++; b.runAt = this.t; }
    const damage = Math.round((special ? 20 : 3 + 5.5 * s) * Math.min(1.6, 1 + 0.12 * Math.max(0, b.run - 1)) * (timed ? 0 : blocked ? 0.4 : 1));
    // A hard, charged hit on a vulnerable opponent launches them. A guard,
    // a dodge or a lighter punch never gets this extra impulse.
    const finish = special && !blocked && s >= BIG && o.percent >= 50 && o.lives === 1;
    o.percent = Math.min(999, o.percent + damage);
    const push = (special ? 4.4 : 0.8 + 1.8 * s) * (1 + o.percent / 60) * (timed ? 0.25 : blocked ? 0.45 : 1) / (!this.versus && whom === 'bot' ? LEVELS[this.level].weight : 1);
    const v = finish ? Math.min(12, Math.max(push, 7.8 + 6 * (s - BIG))) : push;
    const hit: Hit = { id: ++this.ids, t: this.t, by: who, punch: b.punch, hand: b.hand, size: special ? 'big' : sizeOf(s), strength: s, blocked, special, finish, damage, combo: b.run, x: o.x - b.facing * 0.16, y: o.y + (b.punch === 'jab' || special ? 1.5 : b.punch === 'hook' ? 1.46 : 1.2) };
    this.hits = [...this.hits.slice(-11), hit];
    this.tell({ k: 'hit', hit });
    attacker[blocked ? 'blocked' : 'landed']++;
    attacker.damage += damage;
    attacker.longest = Math.max(attacker.longest, b.run);
    if (timed) defender.guarded++;
    if (blocked) { this.fills(o, whom, timed ? 0.3 : 0.08); if (timed) b.length += 300; } else this.fills(b, who, special ? 0 : 0.06 + 0.07 * s);
    if (finish) this.slowly(850, 0.2);
    else if (special) this.slowly(650, 0.25);
    o.push = b.facing * v;
    if (!blocked) o.felt = [...o.felt.slice(-3), this.t];
    if (v >= LIFT) { o.vy = Math.min(6.5, v * (finish ? 0.63 : 0.5)); o.y = Math.max(o.y, 0.01); o.big = false; this.act(o, 'fly'); return; }
    // An attack that he already began goes on through a weak hit, so that hitting fast is not all it takes.
    const holds = whom === 'bot' && o.act === 'windup' && s < LEVELS[this.level].stands;
    if (!blocked && !holds && o.act !== 'fly') { if ((this.versus || whom === 'you') && o.act === 'punch' && !o.hitDone) return; o.big = false; this.act(o, 'hurt', (200 + 200 * s) / (1 + 0.35 * Math.max(0, b.run - 1))); }
  }

  private fills(b: Body, who: Who, part: number) {
    const was = b.bar;
    b.bar = Math.min(1, b.bar + part * (!this.versus && who === 'bot' ? 0.6 : 1));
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
    (who === 'bot' ? this.tally : this.secondTally).knockouts++;
    if (!this.versus && b.lives <= 0) this.end(who === 'you' ? 'bot' : 'you');
  }

  private returns(b: Body, who: Who) {
    const o = who === 'you' ? this.bot : this.you;
    Object.assign(b, { percent: 0, x: o.x > 0 ? -0.9 : 0.9, y: DROP, facing: o.x > 0 ? 1 : -1, unsure: false, big: false, felt: [], run: 0, safeUntil: this.t + BACK_MS + SAFE_MS, safe: true });
    this.act(b, 'back', BACK_MS);
    this.tell({ k: 'back', who });
  }

  /** Resolve contact along the line between the fighters before this step.
   * Humans keep their footing against a walking rival. The bot presses into contact.
   * A fighter dropping back in takes a fresh side of the platform. */
  private apart(ax: number, bx: number) {
    const a = this.you, b = this.bot;
    if (a.y > 1.2 || b.y > 1.2 || a.y < -0.2 || b.y < -0.2 || a.act === 'gone' || b.act === 'gone') return;
    const returning = a.act === 'back' || b.act === 'back';
    const sign = Math.sign(returning ? b.x - a.x : bx - ax) || a.facing;
    const left = sign > 0 ? a : b, right = sign > 0 ? b : a;
    const overlap = CLOSE - (right.x - left.x);
    if (overlap <= 0) return;
    const leftAir = left.act === 'fly' || left.act === 'fall';
    const rightAir = right.act === 'fly' || right.act === 'fall';
    if (leftAir && rightAir) return;
    const into = Math.max(0, left.x - Math.min(ax, bx));
    const back = Math.max(0, Math.max(ax, bx) - right.x);
    const share = this.versus && into + back > 0 ? into / (into + back) : 0.5;
    if (leftAir) right.x = Math.min(EDGE, left.x + CLOSE);
    else if (rightAir) left.x = Math.max(-EDGE, right.x - CLOSE);
    else {
      left.x = Math.max(-EDGE, Math.min(EDGE - CLOSE, left.x - overlap * share));
      right.x = left.x + CLOSE;
    }
    // A pinned fighter's feet stop cycling instead of walking in place.
    for (const fighter of [left, right]) {
      const moved = fighter.x - (fighter === a ? ax : bx);
      if (fighter.act === 'walk' && Math.abs(moved) < 1e-7) { fighter.vx = 0; this.act(fighter, 'stand'); }
    }
  }

  private end(winner: Who | null) {
    this.winner = winner;
    this.enter('over');
    for (const [b, who] of [[this.you, 'you'], [this.bot, 'bot']] as const) if (b.act !== 'gone' && b.act !== 'fall' && b.act !== 'fly') this.act(b, winner === who ? 'won' : winner ? 'lost' : 'stand');
    this.you.guarding = this.bot.guarding = false;
    this.tell({ k: 'end' });
  }
}
