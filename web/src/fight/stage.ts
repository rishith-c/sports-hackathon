import * as THREE from 'three';
import { readAvatar, type Avatar } from '../cloud/avatar';
import { Figure } from '../cloud/figure';
import { finish } from '../cloud/finish';
import { Ground } from '../cloud/ground';
import type { Cast, Shot, View } from '../cloud/scene';
import { COLD } from '../stage';
import { J, type PoseFrame } from '../types';
import { Band, Bits, BLUE, ORANGE, RED, SHARD, STREAK, RING, type Colours } from './effects';
import { backdrop, glove, HIGH, platform } from './platform';
import { build, chestOf, coil, DROP, DUCK, flying, GUARD, hurt, LANDED, lands, like, lost, mix, mirrored, ready, STANCE, SWAY, won, type Pose } from './poses';
import { PLATFORM, type Fighter, type FightEvent, type FightStage, type FightState, type Hit, type Who } from './types';

/** The fight as a picture. It draws what the state says and decides nothing. */

const FOV = 30, TAU = Math.PI * 2, HALF = PLATFORM / 2;
/** How much of the picture belongs to the words below and stays free above. */
const FREE = { below: 0.22, above: 0.07 };
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v)), soft = (u: number) => { const x = clamp(u); return x * x * (3 - 2 * x); }, out = (u: number) => 1 - (1 - clamp(u)) ** 3;
/** Real milliseconds both bodies stand still when a punch lands. */
const STOP = { weak: 0, solid: 45, big: 80, special: 120 };
const SIZE = { weak: 0.42, solid: 0.66, big: 0.9, special: 1.15 };

const person = (x: number, facing: 1 | -1): Fighter => ({ x, y: 0, vx: 0, vy: 0, facing, percent: 0, lives: 3, bar: 0, act: 'stand', since: 0, length: Infinity, punch: 'jab', hand: 'left', big: false, strength: 0, lands: 90, lean: 0, safe: false });
export const still = (): FightState => ({ phase: 'ready', t: 0, phaseT: 0, count: 0, left: 0, pace: 1, you: person(-1.2, 1), bot: person(1.2, -1), level: 1, events: [], hits: [], combo: 0, winner: null });

/** The bot's own colours on the same materials. The player's are shared by every body, so they must not be touched. */
interface Coat { shell: string; base: string; accent: string; light: string; edge: string; etch: string; feel: [number, number, number] }
const COATS: Record<'blue' | 'red', Coat> = {
  blue: { shell: '#1a48f2', base: '#23262d', accent: '#17b8ff', light: '#ffffff', edge: '#86b4ff', etch: '#ffffff', feel: [0.34, 0.55, 0.5] },
  red: { shell: '#e2182c', base: '#23262d', accent: '#ff8f1f', light: '#ffffff', edge: '#ff9b8a', etch: '#ffffff', feel: [0.34, 0.5, 0.5] },
};
class Coating {
  private own = { shell: new THREE.Color(), base: new THREE.Color(), accent: new THREE.Color(), light: new THREE.Color(), edge: new THREE.Color(), etch: new THREE.Color(), feel: new THREE.Vector3() };
  constructor(figure: Figure) {
    // Which shared value a material reads is found out by asking one of each.
    const reads = (part: 'shell' | 'black' | 'accent' | 'light') => { const m = finish(part), s = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: '' }; m.onBeforeCompile(s as never, null as never); m.dispose(); return s.uniforms.fColor; };
    const o = this.own, swap = new Map<unknown, THREE.IUniform>([[reads('shell'), { value: o.shell }], [reads('black'), { value: o.base }], [reads('accent'), { value: o.accent }], [reads('light'), { value: o.light }]]), rest = { fFeel: { value: o.feel }, fEdge: { value: o.edge }, fEtch: { value: o.etch }, fInlay: { value: o.shell }, fHas: { value: 0 } };
    for (const m of figure.group.children) {
      if (!(m instanceof THREE.SkinnedMesh)) continue;
      const mat = m.material as THREE.Material, first = mat.onBeforeCompile.bind(mat);
      mat.onBeforeCompile = (s, r) => { first(s, r); s.uniforms.fColor = swap.get(s.uniforms.fColor) ?? s.uniforms.fColor; for (const [k, v] of Object.entries(rest)) if (s.uniforms[k]) s.uniforms[k] = v; };
      const key = mat.customProgramCacheKey.bind(mat); mat.customProgramCacheKey = key;
      const only = m.userData.only as string | undefined; if (only) m.visible = only === 'full';
      if (m.name) m.visible = m.name === 'band' || m.name === 'high';
    }
  }
  wear(c: Coat) { const o = this.own; o.shell.set(c.shell); o.base.set(c.base); o.accent.set(c.accent); o.light.set(c.light); o.edge.set(c.edge); o.etch.set(c.etch); o.feel.set(...c.feel); }
}

/** One fighter's body: which pose, how it gets there, and where its feet stand. */
class Body {
  group!: THREE.Group; readonly gloves: THREE.Mesh[]; readonly bands: Band[]; readonly trail: Band;
  /** Middle of the body and the two fists, in the world. */
  readonly middle = new THREE.Vector3(); readonly fists = [new THREE.Vector3(), new THREE.Vector3()];
  readonly spot = new THREE.Vector2();
  /** Heels, toes, hips and gloves over the platform, for the soft dark under them. */
  readonly dark: [THREE.Vector3, number][] = [];
  private from: Pose = STANCE; private now: Pose = STANCE; private act = ''; private since = 0; private y = 0; private fell = 0; private crouch = 9; private deep = 0;
  private side = 0; private angle = 0; private blow: Hit | null = null; private jolt = 0; private foot = [{ at: 0, from: 0, u: -1 }, { at: 0, from: 0, u: -1 }]; private fresh = true; private lines = 0;
  private off = new THREE.Vector2(); private m = new THREE.Matrix4(); private grow = [1, 1];

  constructor(readonly who: Who, public colours: Colours, other: Colours, leather: THREE.Material) {
    const g = glove(colours.leather); this.gloves = [0, 1].map(() => { const m = new THREE.Mesh(g, leather); m.matrixAutoUpdate = false; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; return m; });
    this.bands = [0, 1].map(() => new Band([colours.second, colours.main], 0.17, 0.11, 14)); this.trail = new Band([other.main, other.second, other.third], 0.62, 0.42);
  }
  objects() { return [...this.gloves, ...this.bands.map((b) => b.mesh), this.trail.mesh]; }
  reset(facing: number) { this.fresh = true; this.act = ''; this.angle = 0; this.side = facing < 0 ? 1 : 0; this.crouch = 9; this.off.set(0, 0); this.blow = null; this.from = this.now = STANCE; for (const b of this.bands) b.clear(); this.trail.clear(); }

  hit(h: Hit) { this.blow = h; if (h.blocked) this.jolt = 1; }
  /** After the short stop the picture has to catch up with the fight. */
  catchUp(f: Fighter) { this.off.set(this.spot.x - f.x, this.spot.y - f.y); }

  private aim(f: Fighter, gap: number, t: number): [Pose, number] {
    const lead = (f.hand === 'left') === (f.facing > 0), idle = ready(t + (this.who === 'bot' ? 0.37 : 0));
    const blow = () => lands({ kind: f.punch, lead, big: f.big, gap: gap - 0.12, strength: f.strength });
    switch (f.act) {
      case 'windup': { const p = coil({ kind: f.punch, lead, big: f.big }), u = clamp(f.since / Math.max(1, f.length)), shiver = Math.sin(t * 95) * 0.006 * u * (f.big ? 2 : 1), h = lead ? 'lead' : 'rear', a = p[h]; return [{ ...p, hip: [p.hip[0] - 0.05 * u, p.hip[1] - 0.03 * u, p.hip[2]], [h]: [a[0] - 0.05 * u + shiver, a[1] + shiver, a[2], a[3], a[4], a[5]] }, Math.min(200, f.length * 0.5)]; }
      case 'punch': {
        const p = blow(), back = soft((f.since - f.lands - 45) / Math.max(80, f.length - f.lands - 45)), u = clamp(f.since / Math.max(1, f.lands)), h = lead ? 'lead' : 'rear';
        const a = p[h], round = f.punch === 'hook' ? Math.sin(Math.PI * u) * 0.24 * (lead ? -1 : 1) : 0;
        return [mix({ ...p, [h]: [a[0], a[1], a[2] + round, a[3], a[4], a[5]] }, idle, back), Math.max(1, f.lands)];
      }
      case 'guard': return [like({ hip: [GUARD.hip[0] - 0.09 * this.jolt, GUARD.hip[1] - 0.03 * this.jolt + 0.006 * Math.sin(t * 6), GUARD.hip[2]], lean: GUARD.lean - 0.12 * this.jolt }, GUARD), 80];
      case 'dodge': return [mix(f.lean * f.facing > 0 ? DUCK : SWAY, idle, soft((f.since - f.length + 170) / 170)), 85];
      case 'hurt': {
        const h = this.blow, k = h ? { weak: 0.45, solid: 0.85, big: 1.2 }[h.size] : 0.5, turn = !h || h.punch === 'jab' ? 0 : (h.hand === 'right') === (h.by === 'you') ? 1 : -1;
        return [mix(hurt(k, h?.punch === 'hook' ? turn : turn * 0.45, !!h && h.y < 1.25), idle, soft((f.since - 90) / Math.max(120, f.length - 90))), 45];
      }
      case 'fly': return [flying(t, false), 70];
      case 'fall': case 'gone': return [flying(t, true), 120];
      case 'back': return [f.y > 0.02 ? DROP : idle, 120];
      case 'won': return [won(f.since / 1000), 260];
      case 'lost': return [lost(t), 420];
      case 'walk': return [{ ...idle, lean: idle.lean + 0.07 * Math.sign(f.vx * f.facing), hip: [idle.hip[0], idle.hip[1] - 0.015, idle.hip[2]] }, 150];
      default: return [idle, 170];
    }
  }

  /** dt is on the fight's clock, wall on the real one, both in seconds. */
  update(f: Fighter, other: Fighter, t: number, dt: number, wall: number, live: Arms | null): Pose {
    if (f.act !== this.act || f.since < this.since - 1) { this.from = this.now; this.act = f.act; if (f.act === 'back') { this.angle = 0; this.fresh = true; } }
    this.since = f.since; this.jolt *= Math.exp(-wall * 9); this.off.multiplyScalar(Math.exp(-wall * 22));
    const air = f.act === 'fly' || f.act === 'fall' || f.act === 'gone', [to, ms] = this.aim(f, Math.abs(other.x - f.x), t), punch = f.act === 'punch';
    let p = mix(this.from, to, punch ? out(f.since / ms) : f.act === 'hurt' || f.act === 'fly' ? out((f.since + 16) / ms) : soft((f.since + 16) / ms));
    // Down from the air: deep into the knees, then up again.
    if (f.y > 0.12) this.fell = Math.min(this.fell, f.vy); else if (this.y > 0.02 && f.y <= 0.02) { this.crouch = 0; this.deep = clamp(-this.fell / 5, 0.35, 1); this.fell = 0; }
    this.y = f.y; this.crouch += dt;
    const low = this.crouch < 0.46 && !air ? soft((this.crouch + 0.016) / 0.07) * (1 - soft((this.crouch - 0.16) / 0.3)) * this.deep : 0; if (low > 0) p = mix(p, LANDED, low);
    if (live && (f.act === 'stand' || f.act === 'walk' || f.act === 'guard')) p = live.on(p, f.facing < 0);
    this.now = p;

    const x = f.x + this.off.x, y = f.y + this.off.y, grounded = y < 0.02 && !air; this.spot.set(x, y);
    p = this.stand(p, x, f, grounded, dt, punch || f.act === 'windup' ? 0.09 : 0.14);

    // Turned over in the air, and upright again in time for the platform.
    const way = Math.sign(f.vx || -f.facing), flat1 = Math.round(this.angle / TAU) * TAU, over = Math.abs(f.x) < HALF + 0.05;
    if (air) { const speed = Math.hypot(f.vx, f.vy), rate = clamp(speed * 0.75, 2, 8) + (f.act === 'fly' ? 13 * Math.exp(-f.since / 85) : 0); if (f.act === 'fly' && over && f.vy < -0.5 && f.y < -f.vy * 0.3) this.angle += (flat1 - this.angle) * (1 - Math.exp(-dt * 13)); else this.angle -= way * rate * dt; }
    else { this.angle += (flat1 - this.angle) * (1 - Math.exp(-dt * 20)); if (Math.abs(this.angle - flat1) < 0.02) this.angle = 0; }
    this.side += clamp((f.facing < 0 ? 1 : 0) - this.side, -wall / 0.17, wall / 0.17);
    return p;
  }

  /** Feet stay where they stand until the body has gone on too far, then one after the other steps after it. */
  private stand(p: Pose, x: number, f: Fighter, on: boolean, dt: number, quick: number): Pose {
    const D = [p.front, p.back], F = f.facing;
    const feet = D.map((d, i) => {
      const s = this.foot[i], want = x + F * d[0];
      if (!on || this.fresh) { s.at = want; s.u = -1; return d; }
      const far = Math.abs(want - s.at), free = this.foot[1 - i].u < 0 || this.foot[1 - i].u > 0.6;
      if (s.u < 0 && ((far > 0.07 && free) || far > 0.3)) { s.u = 0; s.from = s.at; }
      let up = 0; if (s.u >= 0) { s.u = Math.min(1, s.u + dt / quick); s.at = s.from + (want + f.vx * 0.03 - s.from) * soft(s.u); up = 0.055 * Math.sin(Math.PI * s.u); if (s.u >= 1) s.u = -1; }
      return [(s.at - x) * F, d[1], d[2], d[3] + up, d[4] + up * 4] as typeof d;
    });
    this.fresh = false;
    return { ...p, front: feet[0], back: feet[1] };
  }

  /** Puts the body, the gloves and the bands into the picture. */
  place(p: Pose, f: Fighter, set: (frame: PoseFrame, free: boolean) => void, shake: number) {
    const s = soft(this.side), a = s < 1 ? build(p) : null, b = s > 0 ? (a ? mirrored(a) : build(p, true)) : null, joints = a && b ? a.map((v, i) => v + (b[i] - v) * s) : (a ?? b)!;
    const g = this.group, on = f.act !== 'gone'; g.visible = on; for (const m of this.gloves) m.visible = on;
    set({ t: 0, joints, footHeight: 0 }, Math.abs(this.angle) > 0.05 || this.spot.y > 0.25 || this.spot.y < -0.02);
    const hip = new THREE.Vector3(0, (joints[J.leftHip * 3 + 1] + joints[J.rightHip * 3 + 1]) / 2, 0), turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI * s);
    g.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.angle).multiply(turn);
    g.position.copy(hip).applyQuaternion(g.quaternion).negate().add(hip).add(new THREE.Vector3(this.spot.x + shake, this.spot.y + HIGH, 0));
    const at = (i: number, v = new THREE.Vector3()) => v.set(joints[i * 3], joints[i * 3 + 1], joints[i * 3 + 2]).applyQuaternion(g.quaternion).add(g.position);
    // Nothing of a turning body goes through the platform.
    if (this.angle && Math.abs(this.spot.x) < HALF + 0.1 && this.spot.y > -0.05) { let low = 0; for (const i of [0, 7, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 29, 30, 31, 32]) low = Math.min(low, at(i).y - HIGH - (i < 29 ? 0.1 : 0.02)); g.position.y -= low; }
    g.updateMatrixWorld(true);
    this.middle.copy(at(J.leftHip)).lerp(at(J.rightHip), 0.5).lerp(at(J.leftShoulder).lerp(at(J.rightShoulder), 0.5), 0.45);
    this.dark.length = 0; for (const [a, b] of [[J.leftHeel, J.leftFoot], [J.rightHeel, J.rightFoot]]) { const h = at(a), e = at(b); this.dark.push([h.clone().lerp(e, 0.15), 0.06], [h.lerp(e, 0.8), 0.065]); } this.dark.push([hip.copy(at(J.leftHip)).lerp(at(J.rightHip), 0.5).clone(), 0.16]);
    const big = f.act === 'windup' || f.act === 'punch', full = f.bar >= 1 ? 0.1 : 0;
    ([[J.leftWrist, J.leftIndex, 17, 'left'], [J.rightWrist, J.rightIndex, 18, 'right']] as const).forEach(([w, i, k, hand], n) => {
      const W = at(w), I = at(i), K = at(k), y = I.clone().add(K).multiplyScalar(0.5).sub(W).normalize(), x = I.sub(K); x.addScaledVector(y, -x.dot(y)).normalize();
      const size = 1 + full + (big && f.hand === hand ? (f.big ? 0.42 : f.act === 'windup' ? 0.2 : 0.12) : 0); this.grow[n] += (size - this.grow[n]) * 0.35;
      this.m.makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)).scale(new THREE.Vector3().setScalar(this.grow[n])).setPosition(W);
      this.gloves[n].matrix.copy(this.m); this.gloves[n].matrixWorldNeedsUpdate = true; this.fists[n].copy(W).addScaledVector(y, 0.12 * this.grow[n]);
    });
    return { joints, at };
  }

  /** What follows a moving body: bands behind fists and behind one that flies, and lines beside it. */
  follow(f: Fighter, dt: number, bits: Bits) {
    this.bands.forEach((b, i) => b.tick(dt, f.act === 'punch' && (f.hand === 'left' ? 0 : 1) === i && f.since < f.lands + 60, this.fists[i].x, this.fists[i].y, this.fists[i].z, this.grow[i] * (f.big ? 1.5 : 1)));
    const speed = Math.hypot(f.vx, f.vy), fast = (f.act === 'fly' || f.act === 'fall') && speed > 1.5;
    this.trail.tick(dt, fast, this.middle.x, this.middle.y, -0.12, clamp(speed / 9, 0.35, 1.15));
    if (!fast || dt <= 0) return;
    for (this.lines += dt * speed * 3.2; this.lines > 1; this.lines--) { const ux = f.vx / speed, uy = f.vy / speed, s = (Math.random() - 0.5) * 1.7, back = Math.random() * 0.8; bits.add({ shape: STREAK, at: new THREE.Vector3(this.middle.x - uy * s - ux * back, this.middle.y + ux * s - uy * back, s > 0 ? -0.35 : 0.35), color: Math.random() < 0.6 ? this.other.main : this.other.second, life: 0.2, w: 0.035, h: 0.5 + speed * 0.05, v: [f.vx * 0.25, f.vy * 0.25, 0], along: true }); }
  }
  get other() { return this.who === 'you' ? this.foe : ORANGE; }
  foe: Colours = BLUE;
}

/** The player's real arms, seen by the camera, on the boxer. */
class Arms { on(p: Pose, _flip: boolean): Pose { return p; } }

export class FightView implements View, FightStage {
  readonly mood = 'home' as const;
  private root = new THREE.Group(); private bits = new Bits(); private shade; private back = backdrop();
  private you: Body; private bot: Body; private s: FightState = still(); private queue: FightEvent[] = []; private seen = -1; private last = -1; private hold = 0; private first = 0;
  private shot: Shot = { at: new THREE.Vector3(), yaw: 0, rise: 0, tall: 3, wide: 0.1 }; private eye: Shot = { at: new THREE.Vector3(0, HIGH + 1, 0), yaw: 0, rise: 0.1, tall: 3.4, wide: 0.1 }; private cut = true;
  private trauma = 0; private clock = 0; private restore: (() => void)[] = [];

  static async load() { return new FightView(await Figure.load(0)); }
  private coat: Coating; private feet: Ground;
  private constructor(private figure: Figure) {
    this.coat = new Coating(figure); this.coat.wear(COATS.blue); this.feet = new Ground(figure);
    const { group, shade } = platform(); this.shade = shade;
    const leather = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.45, clearcoat: 0.45, clearcoatRoughness: 0.35, envMapIntensity: 0.55 });
    this.you = new Body('you', ORANGE, BLUE, leather); this.bot = new Body('bot', BLUE, ORANGE, leather); this.bot.group = figure.group;
    this.root.add(group, this.back, figure.group, this.bits.mesh, ...this.you.objects(), ...this.bot.objects());
  }

  /** The bot is blue, or red when the player already is blue. */
  wear(a: Avatar) {
    const red = a.body === 'machine' && a.shell === 'cobalt', c = red ? RED : BLUE; if (c === this.bot.colours) return;
    this.coat.wear(red ? COATS.red : COATS.blue); const old = this.bot, leather = old.gloves[0].material as THREE.Material, you = this.you;
    this.root.remove(...old.objects(), ...you.objects()); for (const o of [...old.objects(), ...you.objects()]) (o as THREE.Mesh).geometry.dispose();
    this.bot = new Body('bot', c, ORANGE, leather); this.bot.group = old.group; this.you = new Body('you', ORANGE, c, leather); if (you.group) this.you.group = you.group; this.you.foe = c;
    this.root.add(...this.bot.objects(), ...this.you.objects());
  }

  take(s: FightState, _live: PoseFrame | null) { this.s = s; for (const e of s.events) if (e.id > this.seen) { this.seen = e.id; this.queue.push(e); } }

  enter(c: Cast) {
    c.scene.add(this.root); this.you.group = c.hero.group; this.first = 0; this.cut = true; this.last = -1; this.hold = 0; this.trauma = 0; this.queue = []; this.seen = -1;
    this.bits.clear(); this.you.reset(this.s.you.facing); this.bot.reset(this.s.bot.facing);
    const undo = this.restore = [] as (() => void)[];
    for (const o of c.scene.children) {
      // The floor is far below. Its mirror would draw everything twice for nothing.
      if ((o as { isReflector?: boolean }).isReflector) { const m = o.layers.mask; o.layers.set(5); undo.push(() => { o.layers.mask = m; }); }
      if (o instanceof THREE.DirectionalLight && o.castShadow) { const k = o.shadow.camera, was = [k.left, k.right, k.top, k.bottom, k.far]; Object.assign(k, { left: -5, right: 5, top: 5.2, bottom: -3.4, far: 13 }); k.updateProjectionMatrix(); undo.push(() => { [k.left, k.right, k.top, k.bottom, k.far] = was; k.updateProjectionMatrix(); }); }
    }
  }
  leave(c: Cast) { c.scene.remove(this.root); for (const u of this.restore) u(); this.restore = []; c.hero.group.position.set(0, 0, 0); c.hero.group.quaternion.identity(); c.hero.group.visible = true; }

  frame(dt: number, c: Cast): Shot {
    this.clock += dt; const s = this.s, t = s.t / 1000;
    let step = this.last < 0 ? 0 : clamp((s.t - this.last) / 1000, 0, 0.1); this.last = s.t;
    const held = this.hold > 0; this.hold -= dt * 1000;
    if (held && this.hold <= 0) { this.you.catchUp(s.you); this.bot.catchUp(s.bot); }
    const both = [[this.you, s.you, s.bot], [this.bot, s.bot, s.you]] as const, hits = this.queue.filter((e) => e.k === 'hit').map((e) => (e as { hit: Hit }).hit);
    for (const h of hits) (h.by === 'you' ? this.bot : this.you).hit(h);
    if (this.hold <= 0 || hits.length) for (const [b, f, o] of both) {
      const p = b.update(f, o, t, step, dt, null), hero = b === this.you;
      b.place(p, f, (frame, free) => { if (hero) { if (free) c.hero.pose(frame, COLD); else c.pose(frame); } else if (free) this.figure.pose(frame, COLD); else this.feet.pose(frame, COLD); }, 0);
      b.follow(f, step, this.bits);
    }
    this.shadeAll(s);
    for (const e of this.queue) this.happen(e, s); this.queue = [];
    this.bits.tick(dt * Math.max(0.4, s.pace)); if (this.first++ < 3) { this.bits.mesh.visible = true; for (const b of [this.you, this.bot]) for (const o of b.objects()) o.visible = true; }
    for (const o of this.back.children) { const { x, y, n } = o.userData as { x: number; y: number; n: number }; o.position.set(x + Math.sin(this.clock * 0.21 + n) * 0.12, y + Math.sin(this.clock * 0.29 + n * 2) * 0.09, o.position.z); }
    return this.look(dt, s, c);
  }

  private shadeAll(s: FightState) {
    this.shade.clear();
    for (const [b, f] of [[this.you, s.you], [this.bot, s.bot]] as const) {
      if (f.act === 'gone' || f.y < -0.1) continue;
      for (const [v, r] of b.dark) this.shade.add(v.x, v.y - HIGH, v.z, r);
    }
  }

  private happen(e: FightEvent, s: FightState) {
    const body = (w: Who) => (w === 'you' ? this.you : this.bot), bits = this.bits;
    if (e.k === 'hit') {
      const h = e.hit, by = body(h.by), size = h.special ? 'special' : h.size, k = SIZE[size], fist = by.fists[h.hand === 'left' ? 0 : 1], way = Math.sign(body(h.by === 'you' ? 'bot' : 'you').middle.x - by.middle.x) || 1;
      const at = new THREE.Vector3(fist.x + way * 0.05, fist.y, Math.max(0.3, fist.z + 0.16));
      if (h.blocked) bits.block(at, body(h.by === 'you' ? 'bot' : 'you').colours, k); else bits.burst(at, by.colours, k, way);
      this.trauma = Math.min(1, this.trauma + (h.blocked ? 0.18 : { weak: 0.16, solid: 0.4, big: 0.75, special: 1 }[size]));
      if (!h.blocked) this.hold = Math.max(this.hold, STOP[size]);
    } else if (e.k === 'edge') {
      const b = body(e.who), at = b.middle.clone().setZ(0.3); bits.add({ shape: RING, at, color: b.other.third, life: 0.5, w: 2.6, h: 2.6, grow: 1 }); bits.add({ shape: RING, at, color: b.other.main, life: 0.6, w: 3.8, h: 3.8, grow: 1, wait: 0.06 }); this.trauma = Math.min(1, this.trauma + 0.3);
    } else if (e.k === 'gone') {
      const b = body(e.who), v = this.eye, half = (v.tall / 2) * 0.86, wide = (v.tall / 2) * 0.9 * this.aspect; bits.over(new THREE.Vector3(clamp(b.middle.x, v.at.x - wide, v.at.x + wide), clamp(b.middle.y, v.at.y - half * 0.5, v.at.y + half), 0.4), b.other); this.trauma = 1;
    } else if (e.k === 'back') { const f = e.who === 'you' ? s.you : s.bot; bits.add({ shape: RING, at: new THREE.Vector3(f.x, HIGH + f.y + 0.9, 0.2), color: body(e.who).colours.main, life: 0.45, w: 2.2, h: 2.2, grow: 1 }); }
    else if (e.k === 'end' && s.winner) { bits.streamers(body(s.winner).middle.x, HIGH); }
    void SHARD;
  }
  private aspect = 1.6;

  /** Both fighters large, closer when they are close, further when one flies. */
  private look(dt: number, s: FightState, c: Cast): Shot {
    this.aspect = c.host.clientWidth / Math.max(1, c.host.clientHeight);
    const e = this.eye, on = [s.you, s.bot].filter((f) => f.act !== 'gone'), xs = on.length ? on.map((f) => clamp(f.x + f.vx * 0.12, -5.6, 5.6)) : [0], ys = on.map((f) => clamp(f.y, -1.6, 2.6)), fast = on.some((f) => f.act === 'fly' || f.act === 'fall');
    // In slow motion only the one who goes over the edge counts.
    const lone = s.pace < 0.9 ? on.find((f) => f.act === 'fall') : undefined; if (lone) xs.splice(0, 9, clamp(lone.x, -5.6, 5.6), Math.sign(lone.x) * 1.6);
    const left = Math.min(...xs) - 0.85, right = Math.max(...xs) + 0.85, low = Math.min(-0.12, ...ys), top = 1.95 + Math.max(0, ...ys), use = 1 - FREE.below - FREE.above;
    const tall = clamp(Math.max((top - low) / use, (right - left) / this.aspect / 0.96), 2.75, 7), winner = s.phase === 'over' && s.winner ? (s.winner === 'you' ? s.you : s.bot) : null;
    const want = { x: (left + right) / 2, y: HIGH + low + (0.5 - FREE.below) * tall, tall, yaw: clamp(-(left + right) * 0.03, -0.12, 0.12), rise: 0.085 };
    if (winner) { want.x = winner.x; want.tall = 2.9; want.y = HIGH + (0.5 - FREE.below) * 2.9 - 0.1; want.yaw = 0.16; want.rise = 0.05; }
    const k = this.cut ? 1 : 1 - Math.exp(-dt * (fast ? 9 : tall > e.tall ? 6 : 3)), z = (a: number, b: number) => a + (b - a) * k;
    e.at.set(z(e.at.x, want.x), z(e.at.y, want.y), 0); e.tall = z(e.tall, want.tall); e.yaw = z(e.yaw, want.yaw); e.rise = z(e.rise, want.rise);
    this.trauma = Math.max(0, this.trauma - dt * 2.6); const q = this.trauma ** 2 * 0.1, w = this.clock;
    const now = { x: e.at.x + q * Math.sin(w * 151), y: e.at.y + q * Math.sin(w * 173 + 1), z: 0, yaw: e.yaw, rise: e.rise, tall: e.tall };
    // The stage eases every shot by itself. That is taken out beforehand, so that a shake arrives as a shake.
    const m = this.cut ? 1 : 1 - Math.exp(-dt * 7), g = this.shot; if (m < 1e-3) return { ...g, at: g.at.clone() };
    const ask = (was: number, to: number) => was + (to - was) / m, r: Shot = { at: new THREE.Vector3(ask(g.at.x, now.x), ask(g.at.y, now.y), 0), yaw: ask(g.yaw, now.yaw), rise: ask(g.rise, now.rise), tall: ask(g.tall, now.tall), wide: 0.1 };
    g.at.set(now.x, now.y, 0); g.yaw = now.yaw; g.rise = now.rise; g.tall = now.tall; this.cut = false; return r;
  }
}
void readAvatar; void chestOf; void FOV;
