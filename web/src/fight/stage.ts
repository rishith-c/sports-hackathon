import * as THREE from 'three';
import { readAvatar, type Avatar } from '../cloud/avatar';
import { Figure } from '../cloud/figure';
import { Ground } from '../cloud/ground';
import type { Cast, Shot, View } from '../cloud/scene';
import { COLD } from '../stage';
import type { PoseFrame } from '../types';
import { Arms, Body, clamp, soft } from './body';
import { Coating, coatFor } from './coats';
import { Bits, flat, ORANGE, RING, STREAK } from './effects';
import { HIGH } from './platform';
import { ring } from './ring';
import type { Fighter, FightEvent, FightStage, FightState, Hit, Who } from './types';

/** The fight as a picture. It draws what the state says and decides nothing. */

/** How much of the picture belongs to the words below, and stays free above. The choice and the result have more words. */
const BELOW = { ready: 0.36, count: 0.225, fight: 0.225, over: 0.24 }, ABOVE = 0.055;
/** Real milliseconds both bodies stand still when a punch lands, and how large its burst is. */
const STOP = { weak: 0, solid: 30, big: 52, special: 76 }, SIZE = { weak: 0.45, solid: 0.72, big: 0.98, special: 1.25 };
const DUST = flat('#c4c8d0');

const person = (x: number, facing: 1 | -1): Fighter => ({ x, y: 0, vx: 0, vy: 0, facing, percent: 0, lives: 3, bar: 0, act: 'stand', since: 0, length: Infinity, punch: 'jab', hand: 'left', big: false, strength: 0, lands: 90, lean: 0, safe: false });
export const still = (): FightState => ({ phase: 'ready', t: 0, phaseT: 0, count: 0, left: 0, pace: 1, you: person(-1.2, 1), bot: person(1.2, -1), level: 1, events: [], hits: [], combo: 0, winner: null });

export class FightView implements View, FightStage {
  readonly mood = 'bare' as const;
  private calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private root = new THREE.Group(); private bits = new Bits(); private shade; private you: Body; private bot: Body; private arms = new Arms(); private otherArms = new Arms(); private rival: PoseFrame | null = null; private coat: Coating; private feet: Ground;
  private s: FightState = still(); private live: PoseFrame | null = null; private queue: FightEvent[] = []; private seen = -1; private last = -1; private hold = 0; private first = 0; private look1 = ''; private avatar = readAvatar({});
  private shot: Shot = { at: new THREE.Vector3(), yaw: 0, rise: 0, tall: 3, wide: 0.1 }; private eye = { x: 0, y: HIGH + 1, yaw: 0, rise: 0.1, tall: 3.4, below: 0.22 }; private cut = true;
  private trauma = 0; private clock = 0; private restore: (() => void)[] = []; private aspect = 1.6; private party = 0;

  /** Loads the opponent's body. Call it early. */
  static async load() { return new FightView(await Figure.load(0)); }
  private constructor(private figure: Figure) {
    this.coat = new Coating(figure); const { group, shade } = ring(); this.shade = shade;
    const leather = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.45, clearcoat: 0.45, clearcoatRoughness: 0.35, envMapIntensity: 0.55 });
    this.you = new Body('you', leather); this.bot = new Body('bot', leather); this.you.foe = this.bot; this.bot.foe = this.you; this.bot.group = figure.group;
    this.dress(); this.feet = new Ground(figure);
    this.root.add(group, figure.group, this.bits.mesh, ...this.you.objects(), ...this.bot.objects());
  }

  /** The player's athlete as it is worn. It only decides that the opponent never looks the same. */
  wear(a: Avatar) { this.avatar = a; this.look1 = ''; this.dress(); }
  private dress() {
    // The second player's height and reach cannot depend on the previous AI level.
    const c = coatFor(this.bot.human ? 1 : this.s.level, this.avatar), key = `${this.s.level} ${c.shell}`; if (key === this.look1) return;
    this.look1 = key; this.coat.wear(c); this.you.dress(ORANGE, c.colours); this.bot.dress(c.colours, ORANGE, c.size);
  }

  /** Undefined selects the AI, null selects a second player on keys or without a visible pose. */
  take(s: FightState, live: PoseFrame | null, rival?: PoseFrame | null) {
    // Another fight counts its events from the start again.
    if (s.you !== this.s.you) { this.seen = -1; this.queue = []; this.last = -1; this.hold = 0; this.you.reset(s.you.facing); this.bot.reset(s.bot.facing); this.party = 0; }
    const versus = rival !== undefined;
    if (this.bot.human !== versus || s.you !== this.s.you) {
      this.arms = new Arms(); this.otherArms = new Arms();
      this.bot.human = versus; this.look1 = '';
    }
    this.s = s; this.rival = rival ?? null; this.live = live; this.dress(); for (const e of s.events) if (e.id > this.seen) { this.seen = e.id; this.queue.push(e); }
  }

  enter(c: Cast) {
    c.scene.add(this.root); this.you.group = c.hero.group; this.first = 0; this.cut = true; this.last = -1; this.hold = this.trauma = 0; this.queue = [];
    this.bits.clear(); this.you.reset(this.s.you.facing); this.bot.reset(this.s.bot.facing);
    const undo = this.restore = [] as (() => void)[];
    for (const o of c.scene.children) {
      // The daylight hall is a single group with a back-facing sky dome. Its
      // angled gate would cross the stands, and its cloud layers are expensive.
      if (o instanceof THREE.Group && o.children.some(child => child instanceof THREE.Mesh &&
          child.geometry instanceof THREE.SphereGeometry && child.material instanceof THREE.ShaderMaterial &&
          child.material.side === THREE.BackSide && !child.material.depthWrite)) {
        const visible = o.visible; o.visible = false; undo.push(() => { o.visible = visible; });
      }
      // The floor of the studio is far below. Its mirror would draw everything twice for nothing.
      if ((o as { isReflector?: boolean }).isReflector) { const m = o.layers.mask; o.layers.set(5); undo.push(() => { o.layers.mask = m; }); }
      if (o instanceof THREE.DirectionalLight && o.castShadow) { const k = o.shadow.camera, was = [k.left, k.right, k.top, k.bottom, k.far]; Object.assign(k, { left: -5, right: 5, top: 5.2, bottom: -3.4, far: 18 }); k.updateProjectionMatrix(); undo.push(() => { [k.left, k.right, k.top, k.bottom, k.far] = was; k.updateProjectionMatrix(); }); }
    }
  }
  leave(c: Cast) { c.scene.remove(this.root); for (const u of this.restore) u(); this.restore = []; const g = c.hero.group; g.position.set(0, 0, 0); g.quaternion.identity(); g.scale.setScalar(1); g.visible = true; }

  frame(dt: number, c: Cast): Shot {
    this.clock += dt; const s = this.s, t = s.t / 1000, step = this.last < 0 ? 0 : clamp((s.t - this.last) / 1000, 0, 0.1); this.last = s.t;
    if (this.hold > 0 && (this.hold -= dt * 1000) <= 0) { this.you.catchUp(s.you); this.bot.catchUp(s.bot); }
    // A new swing or guard must be visible immediately, even during the impact pause.
    if (this.hold > 0 && (s.you.act === 'guard' || s.bot.act === 'guard' || this.queue.some(e => e.k === 'swing'))) {
      this.hold = 0; this.you.catchUp(s.you); this.bot.catchUp(s.bot);
    }
    let hit = false;
    for (const e of this.queue) if (e.k === 'hit') {
      hit = true;
      (e.hit.by === 'you' ? this.bot : this.you).hit(e.hit);
    }
    this.arms.see(this.live, dt, s.you.act === 'stand' || s.you.act === 'walk');
    if (this.bot.human) this.otherArms.see(this.rival, dt, s.bot.act === 'stand' || s.bot.act === 'walk');
    if (this.hold <= 0 || hit) for (const [b, f, o] of [[this.you, s.you, s.bot], [this.bot, s.bot, s.you]] as const) {
      const hero = b === this.you, p = b.update(f, o, t, step, dt, hero ? this.arms : this.bot.human ? this.otherArms : null);
      b.place(p, f, (frame, free) => { if (hero) { if (free) c.hero.pose(frame, COLD); else c.pose(frame); } else if (free) this.figure.pose(frame, COLD); else this.feet.pose(frame, COLD); });
      b.follow(f, step, dt, this.bits, c.camera);
      if (b.thud) { this.bits.dust(new THREE.Vector3(b.spot.x, HIGH, 0.15), 0.9 + b.thud, DUST); this.trauma = Math.max(this.trauma, 0.45 * b.thud); }
    }
    this.shade.clear(); for (const [b, f] of [[this.you, s.you], [this.bot, s.bot]] as const) if (f.act !== 'gone' && f.y > -0.1) for (const [v, r] of b.dark) this.shade.add(v.x, v.y - HIGH, v.z, r);
    for (const e of this.queue) this.happen(e, s); this.queue = [];
    // Who wins gets streamers three times.
    if (this.party > 0 && s.phase === 'over' && s.winner && (this.party -= dt) < 2.4 - (this.volley + 1) * 0.8) { this.volley++; this.bits.streamers(this.body(s.winner).middle.x, HIGH, 110, s.winner === 'you' ? undefined : [this.bot.colours.main, this.bot.colours.second]); }
    this.bits.tick(dt * Math.max(0.45, s.pace));
    // Everything is drawn once at the start, so that nothing has to be built in the middle of a fight.
    if (this.first++ === 0 && dt === 0) { this.bits.mesh.visible = true; for (const b of [this.you, this.bot]) for (const o of b.objects()) o.visible = true; }
    return this.look(dt, s, c);
  }
  private volley = 0;
  private body(w: Who) { return w === 'you' ? this.you : this.bot; }

  private happen(e: FightEvent, s: FightState) {
    const bits = this.bits, add = (v: number) => { this.trauma = Math.min(1, this.trauma + v); };
    if (e.k === 'hit') this.lands(e.hit, add);
    else if (e.k === 'edge') {
      const b = this.body(e.who), at = b.middle.clone().setZ(0.3);
      bits.add({ shape: RING, at, color: b.foe.colours.third, life: 0.5, w: 2.6, h: 2.6, grow: 1 });
      bits.add({ shape: RING, at, color: b.foe.colours.main, life: 0.6, w: 3.8, h: 3.8, grow: 1, wait: 0.06 });
      add(0.3);
      // Only trigger the finish when the engine confirms the last ring-out.
      // The streaks break away from the lip of the mat, aligned to the fall.
      if (s[e.who].lives <= 1 && !this.calm) {
        const sign = Math.sign(at.x) || 1, lip = new THREE.Vector3(sign * 2.45, HIGH, 0.35);
        for (let i = 0; i < 21; i++) {
          const a = (i - 10) * 0.115, v = 4.5 + (i % 4) * 1.15;
          bits.add({ shape: STREAK, at: lip, color: i % 3 ? b.foe.colours.main : b.foe.colours.second,
            life: 0.63, w: 0.05, h: 0.7, v: [sign * Math.cos(a) * v, Math.sin(a) * v + 1, 0],
            drag: 3, fall: 8, along: true, wait: (i % 3) * 0.024 });
        }
        add(0.6);
      }
    }
    else if (e.k === 'gone') { const b = this.body(e.who), v = this.eye, high = (v.tall / 2) * 0.86, wide = (v.tall / 2) * 0.88 * this.aspect; bits.over(new THREE.Vector3(clamp(b.middle.x, v.x - wide, v.x + wide), clamp(b.middle.y, v.y - high * 0.5, v.y + high), 0.4), b.foe.colours); add(1); }
    else if (e.k === 'back') { const f = e.who === 'you' ? s.you : s.bot; bits.add({ shape: RING, at: new THREE.Vector3(f.x, HIGH + f.y + 0.9, 0.2), color: this.body(e.who).colours.main, life: 0.45, w: 2.2, h: 2.2, grow: 1 }); }
    else if (e.k === 'end' && s.winner) { this.party = this.calm ? 0 : 2.4; this.volley = 0; bits.streamers(this.body(s.winner).middle.x, HIGH, this.calm ? 24 : 190, s.winner === 'you' ? undefined : [this.bot.colours.main, this.bot.colours.second]); }
  }
  private lands(h: Hit, add: (v: number) => void) {
    const by = this.body(h.by), to = by.foe, size = h.special ? 'special' : h.size, k = SIZE[size], fist = by.fists[by.fist(h.by === 'you' ? this.s.you : this.s.bot)], way = Math.sign(to.middle.x - by.middle.x) || 1, at = new THREE.Vector3(fist.x + way * 0.08, fist.y, Math.max(0.3, fist.z + 0.16));
    if (h.blocked) this.bits.block(at, to.colours, k); else { this.bits.burst(at, by.colours, k, way); this.hold = Math.max(this.hold, STOP[size]); }
    add(h.blocked ? 0.2 : { weak: 0.2, solid: 0.45, big: 0.8, special: 1 }[size]);
  }

  /** Both fighters large, closer when they are close, further when one flies. */
  private look(dt: number, s: FightState, c: Cast): Shot {
    this.aspect = c.host.clientWidth / Math.max(1, c.host.clientHeight);
    const e = this.eye, on = [s.you, s.bot].filter((f) => f.act !== 'gone'), xs = on.length ? on.map((f) => clamp(f.x + f.vx * 0.12, -5.6, 5.6)) : [0], ys = on.map((f) => clamp(f.y, -1.6, 2.6)), away = on.find((f) => f.act === 'fly' || f.act === 'fall'), slow = s.pace < 0.9;
    // In slow motion over the edge only the one who falls counts.
    if (slow && away?.act === 'fall') xs.splice(0, 9, clamp(away.x, -5.6, 5.6), Math.sign(away.x) * 1.6);
    const left = Math.min(...xs) - 0.85, right = Math.max(...xs) + 0.85, low = Math.min(-0.12, ...ys), top = 1.95 + Math.max(0, ...ys), below = BELOW[s.phase];
    let tall = clamp(Math.max((top - low) / (1 - below - ABOVE), (right - left) / this.aspect / 0.96), 2.75, 7), x = (left + right) / 2, yaw = clamp(-x * 0.06, -0.12, 0.12), rise = 0.117;
    if (!this.calm && slow && away?.act === 'fly') tall *= 0.86;
    if (s.phase === 'ready') { yaw = 0.14 + (this.calm ? 0 : 0.08 * Math.sin(this.clock * 0.35)); rise = 0.152; } else if (s.phase === 'count') { const u = 1 - soft(s.phaseT / 2700); yaw = 0.24 * u; rise += 0.055 * u; tall += 0.55 * u; }
    const winner = s.phase === 'over' && s.winner ? (s.winner === 'you' ? s.you : s.bot) : null; if (winner) { const u = clamp((s.phaseT - 1300) / 500); x = winner.x; tall = 2.95 + 0.7 * u; yaw = this.calm ? 0 : 0.17 * Math.sin(this.clock * 0.5); rise = 0.05; }
    const share = winner ? 0.24 + 0.16 * clamp((s.phaseT - 1300) / 500) : below, y = HIGH + (winner ? -0.1 : low) + (0.5 - share) * tall;
    const k = this.cut ? 1 : 1 - Math.exp(-dt * (away ? 9 : tall > e.tall ? 6 : 3.2)), z = (a: number, b: number) => a + (b - a) * k;
    Object.assign(e, { x: z(e.x, x), y: z(e.y, y), tall: z(e.tall, tall), yaw: z(e.yaw, yaw), rise: z(e.rise, rise) });
    this.trauma = Math.max(0, this.trauma - dt * 2.6); const q = this.calm ? 0 : this.trauma ** 2 * 0.052, w = this.clock, now = { x: e.x + q * Math.sin(w * 151), y: e.y + q * Math.sin(w * 173 + 1) };
    // The stage eases every shot by itself. That is taken out beforehand, so that a shake arrives as a shake.
    const m = this.cut ? 1 : 1 - Math.exp(-dt * 7), g = this.shot; if (m < 1e-3) return { ...g, at: g.at.clone() };
    const ask = (was: number, to: number) => was + (to - was) / m, r: Shot = { at: new THREE.Vector3(ask(g.at.x, now.x), ask(g.at.y, now.y), 0), yaw: ask(g.yaw, e.yaw), rise: ask(g.rise, e.rise), tall: ask(g.tall, e.tall), wide: 0.1 };
    g.at.set(now.x, now.y, 0); g.yaw = e.yaw; g.rise = e.rise; g.tall = e.tall; this.cut = false; return r;
  }
}
