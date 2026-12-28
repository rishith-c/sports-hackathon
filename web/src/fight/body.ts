import * as THREE from 'three';
import { J, type PoseFrame } from '../types';
import { Band, type Bits, STREAK, type Colours } from './effects';
import { glove, HIGH } from './platform';
import { ARM, build, chestOf, coil, DUCK, flying, GUARD, hurt, LANDED, lands, like, lost, mix, mirrored, ready, STANCE, SWAY, won, type Pose, type V } from './poses';
import { PLATFORM, type Fighter, type Hit, type Who } from './types';

const TAU = Math.PI * 2, HALF = PLATFORM / 2;
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const soft = (u: number) => { const x = clamp(u); return x * x * (3 - 2 * x); };
const out = (u: number) => 1 - (1 - clamp(u)) ** 3;

const SEEN = [J.nose, J.leftEar, J.rightEar, J.leftShoulder, J.rightShoulder, J.leftElbow, J.rightElbow, J.leftWrist, J.rightWrist];
/** The player's real arms, seen by the camera, on the boxer: shoulder to fist, as far ahead, up and to the side as they really are. */
export class Arms {
  private hands: { hand: V; pole: V }[] | null = null; private ahead: [number, number] = [0, 1]; private weight = 0;
  see(f: PoseFrame | null, dt: number, on: boolean) {
    // Only what the camera really sees. A guessed wrist, or a broken picture, moves nothing.
    const real = !!f && SEEN.every((i) => (f.picture?.[i * 3 + 2] ?? 1) >= 0.5 && Number.isFinite(f.joints[i * 3] + f.joints[i * 3 + 1] + f.joints[i * 3 + 2]));
    this.weight = clamp(this.weight + (real && on ? dt / 0.18 : -dt / 0.12)); if (!f || !real) return;
    const p = (i: number): V => [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]], k = 1 - Math.exp(-dt * 40);
    // Ahead is where the face looks, slowly, so that a turn of the shoulders in a punch does not turn the punch.
    const nose = p(J.nose), l = p(J.leftEar), r = p(J.rightEar), fx = nose[0] - (l[0] + r[0]) / 2, fz = nose[2] - (l[2] + r[2]) / 2, n = Math.hypot(fx, fz);
    if (n > 0.02) { const s = 1 - Math.exp(-dt * 1.5); this.ahead = [this.ahead[0] + (fx / n - this.ahead[0]) * s, this.ahead[1] + (fz / n - this.ahead[1]) * s]; }
    const m = Math.hypot(...this.ahead) || 1, ax = this.ahead[0] / m, az = this.ahead[1] / m;
    const now = ([[J.leftShoulder, J.leftElbow, J.leftWrist], [J.rightShoulder, J.rightElbow, J.rightWrist]] as const).map(([s, e, w]) => {
      const S = p(s), E = p(e), W = p(w), long = Math.hypot(E[0] - S[0], E[1] - S[1], E[2] - S[2]) + Math.hypot(W[0] - E[0], W[1] - E[1], W[2] - E[2]), size = long > 0.2 ? ARM / long : 1;
      // His right is to the right of where he looks: up times ahead.
      const own = (x: number, y: number, z: number): V => [x * ax + z * az, y, -x * az + z * ax];
      return { hand: own((W[0] - S[0]) * size, (W[1] - S[1]) * size, (W[2] - S[2]) * size), pole: own(E[0] - (S[0] + W[0]) / 2, E[1] - (S[1] + W[1]) / 2 - 0.03, E[2] - (S[2] + W[2]) / 2) };
    });
    this.hands = this.hands ? this.hands.map((h, i) => ({ hand: h.hand.map((v, q) => v + (now[i].hand[q] - v) * k) as V, pole: h.pole.map((v, q) => v + (now[i].pole[q] - v) * k) as V })) : now;
  }
  /** `flip` for the one who looks to the left: there the right hand leads, and the side is counted the other way. */
  on(p: Pose, flip: boolean): Pose {
    if (!this.hands || this.weight <= 0) return p;
    const s = flip ? -1 : 1, [lead, rear] = flip ? [this.hands[1], this.hands[0]] : this.hands, sin = Math.sin(p.chest) * 0.17, cos = Math.cos(p.chest) * 0.17;
    const set = (h: { hand: V; pole: V }, x: number, z: number): Pose['lead'] => [Math.max(0.1, x + h.hand[0]), clamp(h.hand[1], -0.6, 0.6), z + h.hand[2] * s, h.pole[0], h.pole[1], h.pole[2] * s];
    return mix(p, { ...p, lead: set(lead, sin, -cos), rear: set(rear, -sin, cos) }, soft(this.weight));
  }
}

const gloves = new Map<string, THREE.BufferGeometry>();
const gloveIn = (color: string) => { if (!gloves.has(color)) gloves.set(color, glove(color)); return gloves.get(color)!; };

/** One fighter's body: which pose, how it gets there, where its feet stand, and what follows it. */
export class Body {
  /** The athlete itself. */
  group!: THREE.Group; foe!: Body;
  readonly gloves: THREE.Mesh[]; readonly bands: Band[]; readonly trail = new Band(3, 0.62, 0.42);
  /** Closes round the glove while the bot winds up: when it is shut, the punch comes. */
  readonly warning: THREE.Mesh;
  /** Lies round the feet as long as nothing can hit him. */
  readonly safe: THREE.Mesh;
  /** Middle of the body and the two fists, in the world. */
  readonly middle = new THREE.Vector3(); readonly fists = [new THREE.Vector3(), new THREE.Vector3()];
  /** Where he is drawn: x, and the height of his feet over the platform. */
  readonly spot = new THREE.Vector2();
  /** Feet and hips over the platform, for the soft dark under them. */
  readonly dark: [THREE.Vector3, number][] = [];
  /** 1 is as tall as the player. */
  size = 1;
  /** A live second player can lead with either hand as well. */
  human: boolean;
  /** Came down this moment, and how hard, 0 to 1. The stage makes the dust. */
  thud = 0;
  private from: Pose = STANCE; private now: Pose = STANCE; private act = ''; private since = 0; private y = 0; private fell = 0; private crouch = 9; private deep = 0; private landing = false;
  private contact = Infinity; private gloveEase = 0.35; private side = 0; private angle = 0; private blow: Hit | null = null; private jolt = 0; private foot = [{ at: 0, from: 0, u: -1 }, { at: 0, from: 0, u: -1 }]; private fresh = true; private lines = 0; private sparks = 0;
  private off = new THREE.Vector2(); private m = new THREE.Matrix4(); private grow = [1, 1]; private aside = 0; colours!: Colours;

  constructor(readonly who: Who, leather: THREE.Material) {
    this.human = who === 'you';
    this.gloves = [0, 1].map(() => { const m = new THREE.Mesh(undefined, leather); m.matrixAutoUpdate = false; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; return m; });
    this.bands = [0, 1].map(() => new Band(2, 0.17, 0.11, 14));
    this.warning = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 56), new THREE.MeshBasicMaterial({ transparent: true })); this.warning.renderOrder = 5; this.warning.visible = false;
    this.safe = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.47, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); this.safe.visible = false;
  }
  objects(): THREE.Mesh[] { return [...this.gloves, ...this.bands.map((b) => b.mesh), this.trail.mesh, this.warning, this.safe]; }
  /** His own colours, for gloves and blows. What flies behind him has the colours of the one who hit him. */
  dress(c: Colours, foe: Colours, size = 1) {
    this.colours = c; this.size = size; for (const g of this.gloves) g.geometry = gloveIn(c.leather);
    for (const b of this.bands) b.tint([c.second, c.main]); this.trail.tint([foe.main, foe.second, foe.third]);
    (this.warning.material as THREE.MeshBasicMaterial).color.copy(c.main); (this.safe.material as THREE.MeshBasicMaterial).color.copy(c.main);
  }
  reset(facing: number) {
    this.fresh = true; this.grow = [1, 1]; this.contact = Infinity; this.act = ''; this.angle = this.y = this.fell = this.aside = this.jolt = 0; this.side = facing < 0 ? 1 : 0; this.crouch = 9; this.landing = false; this.off.set(0, 0); this.blow = null; this.from = this.now = STANCE;
    for (const b of this.bands) b.clear(); this.trail.clear();
  }

  hit(h: Hit) { this.blow = h; if (h.blocked) this.jolt = 1; }
  /** After the short stop the picture has to catch up with the fight. */
  catchUp(f: Fighter) { this.off.set(this.spot.x - f.x, this.spot.y - f.y); }
  /** Which fist it is, 0 left and 1 right. The player's is the real one. The bot jabs with the hand that is in front. */
  fist(f: Fighter): 0 | 1 { return this.leads(f) === f.facing > 0 ? 0 : 1; }
  private leads(f: Fighter) { return !this.human ? f.punch !== 'cross' : (f.hand === 'left') === f.facing > 0; }

  /** The pose the state asks for, and how many ms it takes to get there. */
  private aim(f: Fighter, other: Fighter, t: number): [Pose, number] {
    const lead = this.leads(f), h = lead ? 'lead' : 'rear', idle = ready(t + (this.who === 'bot' ? 0.37 : 0));
    switch (f.act) {
      case 'windup': {
        // Load the rear leg first. The shoulder turns just before the glove leaves.
        const p = coil({ kind: f.punch, lead, big: f.big }), u = clamp(f.since / Math.max(1, f.length));
        const load = soft(u / 0.74), drive = soft((u - 0.74) / 0.26), a = p[h], sign = lead ? 1 : -1;
        return [{ ...p, hip: [p.hip[0] - 0.04 * load + 0.07 * drive, p.hip[1] - 0.035 * load, p.hip[2]],
          turn: p.turn + sign * 0.22 * drive, chest: p.chest + sign * 0.11 * drive,
          [h]: [a[0] - 0.035 * load, a[1] + 0.025 * drive, a[2], a[3], a[4], a[5]] }, Math.min(205, f.length * 0.48)];
      }
      case 'punch': {
        // lands() aims the wrist, not the leather. Stop one glove length short
        // of the opponent's cheek or raised guard. Never chase a knocked-back head.
        const blocked = other.act === 'guard', target = blocked ? 0.35 : other.act === 'punch' ? 0.29 : 0.16;
        const padding = (f.big ? 0.25 : 0.205) * this.size + target * this.foe.size;
        const distance = Math.abs(other.x - f.x);
        const gap = Math.min(this.contact, (distance - padding) / this.size);
        if (f.since >= f.lands) this.contact = gap;
        const high = ((f.punch === 'cross' && !f.big && !blocked ? 1.2 : 1.47) * this.foe.size + clamp(other.y, 0, 0.5)) / this.size;
        const p = lands({ kind: f.punch, lead, big: f.big, gap, high, strength: f.strength });
        const back = soft((f.since - f.lands - 45) / clamp(f.length - f.lands - 45, 80, 300)), u = clamp(f.since / Math.max(1, f.lands)), a = p[h], round = f.punch === 'hook' ? Math.sin(Math.PI * u) * 0.24 * (lead ? -1 : 1) : 0;
        return [mix({ ...p, [h]: [a[0], a[1], a[2] + round, a[3], a[4], a[5]] }, idle, back), Math.max(1, f.lands)];
      }
      case 'guard': return [like({ hip: [GUARD.hip[0] - 0.1 * this.jolt, GUARD.hip[1] - 0.03 * this.jolt + 0.006 * Math.sin(t * 6), GUARD.hip[2]], lean: GUARD.lean - 0.14 * this.jolt,
        chest: GUARD.chest - 0.1 * this.jolt, nod: GUARD.nod + 0.12 * this.jolt,
        lead: [0.24 - 0.05 * this.jolt, 0.17 + 0.04 * this.jolt, -0.02, 0.1, -1, -0.12] }, GUARD), 55];
      case 'dodge': return [mix(f.lean * f.facing > 0 ? DUCK : SWAY, idle, soft((f.since - f.length + 170) / 170)), 85];
      case 'hurt': {
        if (this.landing) return [idle, 60];
        const b = this.blow, k = b ? { weak: 0.45, solid: 0.85, big: 1.2 }[b.size] : 0.5, turn = !b || b.punch === 'jab' ? 0 : (b.hand === 'right') === (b.by === 'you') ? 1 : -1;
        return [mix(hurt(k, b?.punch === 'hook' ? turn : turn * 0.45, !!b && b.y - f.y < 1.25), idle, soft((f.since - 90) / Math.max(120, f.length - 90))), 45];
      }
      case 'fly': return [flying(t, false), 70];
      case 'fall': case 'gone': return [flying(t, true), 120];
      case 'back': return [idle, 300];
      case 'won': return [won(f.since / 1000), 260];
      case 'lost': return [lost(t), 420];
      case 'walk': return [{ ...idle, lean: idle.lean + 0.07 * Math.sign(f.vx * f.facing), hip: [idle.hip[0], idle.hip[1] - 0.015, idle.hip[2]] }, 150];
      default: return [idle, 170];
    }
  }

  /** dt is on the fight's clock, wall on the real one, both in seconds. */
  update(f: Fighter, other: Fighter, t: number, dt: number, wall: number, arms: Arms | null): Pose {
    if (f.act !== this.act || f.since < this.since - 1) {
      this.contact = Infinity;
      this.landing = f.act === 'hurt' && this.act === 'fly';
      this.from = this.now;
      this.act = f.act;
      if (f.act === 'back') {
        // The old pose was tumbling off the platform. Start the new life in guard.
        this.from = GUARD;
        this.angle = this.aside = this.fell = this.y = 0;
        this.side = f.facing < 0 ? 1 : 0;
        this.off.set(0, 0);
        this.fresh = true;
      }
    }
    this.gloveEase = 1 - Math.exp(-wall * 28);
    this.since = f.since; this.jolt *= Math.exp(-wall * 9); this.off.multiplyScalar(Math.exp(-wall * 22)); this.thud = 0;
    const air = f.act === 'fly' || f.act === 'fall' || f.act === 'gone', [to, ms] = this.aim(f, other, t);
    let p = mix(this.from, to, f.act === 'punch' ? out(f.since / ms) : f.act === 'hurt' || f.act === 'fly' ? out((f.since + 16) / ms) : soft((f.since + 16) / ms));
    // Down from the air: deep into the knees, one glove on the floor, then up again.
    if (f.y > 0.12) this.fell = Math.min(this.fell, f.vy, 0); else if (this.y > 0.02 && f.y <= 0.02 && !air) { this.crouch = 0; this.thud = this.deep = clamp(-this.fell / 5, 0.35, 1); this.fell = 0; }
    this.y = f.y; this.crouch += dt;
    const low = this.crouch < 0.46 && !air ? soft((this.crouch + 0.016) / 0.07) * (1 - soft((this.crouch - 0.16) / 0.3)) * this.deep : 0; if (low > 0) p = mix(p, LANDED, low);
    // The transition already starts at the camera pose. Do not blend stale wrists
    // back into a punch or a block while their tracking weight fades.
    if (arms && (f.act === 'stand' || f.act === 'walk')) p = arms.on(p, f.facing < 0);
    // Limit the IK goals, never the rendered bones. Keep both players' live
    // wrists within their own guard. Simultaneous punches pass on opposite sides.
    const distance = (other.x - f.x) * f.facing;
    if (distance > 0 && distance < 1.7 && !air && other.y < 0.4 && other.act !== 'gone') {
      // A charged cross drives the hip nearly half a metre. When both boxers
      // step in, plant the front foot and send the excess weight to the back leg.
      const half = distance * 0.5 / this.size;
      const drive = Math.max(0, chestOf(p)[0] + Math.max(0, Math.sin(p.lean)) * 0.18 - half + 0.18);
      if (drive > 0) {
        p = { ...p, hip: [p.hip[0] - drive, p.hip[1], p.hip[2]] };
      }
      if (p.front[0] > half - 0.15) {
        const [, side, yaw, lift, heel] = p.front;
        p = { ...p, front: [half - 0.15, side, yaw, lift, heel] };
      }
      const centre = chestOf(p), hand = this.leads(f) ? 'lead' : 'rear';
      const limit = (which: 'lead' | 'rear'): Pose['lead'] => {
        const a = p[which], attacking = f.act === 'punch' && hand === which;
        const both = attacking && other.act === 'punch';
        const protect = other.act === 'guard' ? 0.35 : both ? 0.29 : 0.16;
        const reach = attacking ? (distance - protect * this.foe.size) / this.size - (f.big ? 0.25 : 0.205)
          : distance * 0.5 / this.size - 0.117;
        const x = Math.min(a[0] + (attacking ? drive : 0), Math.max(0.068, reach - centre[0]));
        const z = both ? a[2] + f.facing * 0.115 * soft(f.since / f.lands) : a[2];
        return [x, a[1], z, a[3], a[4], a[5]];
      };
      p = { ...p, lead: limit('lead'), rear: limit('rear') };
    }
    this.now = p;

    // Who goes over the edge falls beside the platform and not through it.
    this.aside = f.act === 'fall' ? Math.min(1, this.aside + dt / 0.22) : f.act === 'gone' ? this.aside : 0;
    const x0 = f.x + this.off.x, x = this.aside ? Math.sign(x0) * Math.max(Math.abs(x0), HALF + 0.5 * soft(this.aside)) : x0, y = f.y + this.off.y, grounded = y < 0.02 && !air; this.spot.set(x, y);
    p = this.stand(p, x, f, grounded, dt, f.act === 'punch' || f.act === 'windup' ? 0.09 : 0.14 / (1 + 0.35 * Math.abs(f.vx)));

    // Turned over in the air, and upright again in time for the platform.
    const way = Math.sign(f.vx || -f.facing), even = Math.round(this.angle / TAU) * TAU, over = Math.abs(f.x) < HALF + 0.05;
    if (air) {
      const speed = Math.hypot(f.vx, f.vy), rate = clamp(speed * 0.75, 2, 8) + (f.act === 'fly' ? 13 * Math.exp(-f.since / 85) : 0);
      if (f.act === 'fly' && over && f.vy < -0.5 && f.y < -f.vy * 0.3) this.angle += (even - this.angle) * (1 - Math.exp(-dt * 13)); else this.angle -= way * rate * dt;
    } else { this.angle += (even - this.angle) * (1 - Math.exp(-dt * 20)); if (Math.abs(this.angle - even) < 0.02) this.angle = 0; }
    this.side += clamp((f.facing < 0 ? 1 : 0) - this.side, -wall / 0.17, wall / 0.17);
    return p;
  }

  /** Feet stay where they stand until the body has gone on too far, then one after the other steps after it. */
  private stand(p: Pose, x: number, f: Fighter, on: boolean, dt: number, quick: number): Pose {
    const F = f.facing, slides = this.crouch < 0.3 || this.fresh || !on, [front, back] = [p.front, p.back].map((d, i) => {
      const s = this.foot[i], want = x + F * d[0] * this.size;
      if (slides) { s.at = want; s.u = -1; return d; }
      const far = Math.abs(want - s.at), free = this.foot[1 - i].u < 0 || this.foot[1 - i].u > 0.6;
      if (s.u < 0 && ((far > 0.07 && free) || far > 0.3)) { s.u = 0; s.from = s.at; }
      let up = 0; if (s.u >= 0) { s.u = Math.min(1, s.u + dt / quick); s.at = s.from + (want + f.vx * quick * 0.6 - s.from) * soft(s.u); up = 0.055 * Math.sin(Math.PI * s.u); if (s.u >= 1) s.u = -1; }
      return [((s.at - x) * F) / this.size, d[1], d[2], d[3] + up, d[4] + up * 4] as typeof d;
    });
    this.fresh = false;
    return { ...p, front, back };
  }

  /** Puts the body and the gloves into the picture. */
  place(p: Pose, f: Fighter, set: (frame: PoseFrame, free: boolean) => void) {
    const s = soft(this.side), a = s < 1 ? build(p) : null, b = s > 0 ? (a ? mirrored(a) : build(p, true)) : null, joints = a && b ? a.map((v, i) => v + (b[i] - v) * s) : (a ?? b)!;
    const g = this.group, on = f.act !== 'gone', k = this.size; g.visible = on; for (const m of this.gloves) m.visible = on;
    set({ t: 0, joints, footHeight: 0 }, Math.abs(this.angle) > 0.05 || this.spot.y > 0.25 || this.spot.y < -0.02);
    // The turn in the air goes round the hips.
    const hip = new THREE.Vector3(0, ((joints[J.leftHip * 3 + 1] + joints[J.rightHip * 3 + 1]) / 2) * k, 0);
    g.scale.setScalar(k); g.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.angle).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI * s));
    g.position.copy(hip).applyQuaternion(g.quaternion).negate().add(hip).add(new THREE.Vector3(this.spot.x, this.spot.y + HIGH, 0));
    const at = (i: number, v = new THREE.Vector3()) => v.set(joints[i * 3] * k, joints[i * 3 + 1] * k, joints[i * 3 + 2] * k).applyQuaternion(g.quaternion).add(g.position);
    // Nothing of a turning body goes through the platform.
    if (this.angle && Math.abs(this.spot.x) < HALF + 0.1 && this.spot.y > -0.05) { let low = 0; const v = new THREE.Vector3(); for (const i of SKIN) low = Math.min(low, at(i, v).y - HIGH - (i === J.leftWrist || i === J.rightWrist ? 0.19 : i < 29 ? 0.1 : 0.02)); g.position.y -= low; }
    g.updateMatrixWorld(true);
    this.middle.copy(at(J.leftHip)).lerp(at(J.rightHip), 0.5).lerp(at(J.leftShoulder).lerp(at(J.rightShoulder), 0.5), 0.45);
    this.dark.length = 0; for (const [heel, toe] of [[J.leftHeel, J.leftFoot], [J.rightHeel, J.rightFoot]]) { const h = at(heel), e = at(toe); this.dark.push([h.clone().lerp(e, 0.15), 0.06], [h.lerp(e, 0.8), 0.065]); } this.dark.push([at(J.leftHip).lerp(at(J.rightHip), 0.5), 0.16]);
    const attacks = f.act === 'windup' || f.act === 'punch', used = this.fist(f);
    ([[J.leftWrist, J.leftIndex, 17], [J.rightWrist, J.rightIndex, 18]] as const).forEach(([w, i, q], n) => {
      const W = at(w), I = at(i), K = at(q), y = I.clone().add(K).multiplyScalar(0.5).sub(W).normalize(), x = I.sub(K); x.addScaledVector(y, -x.dot(y)).normalize();
      const size = 1 + (f.bar >= 1 ? 0.1 : 0) + (attacks && used === n ? (f.big ? 0.21 : f.act === 'windup' ? 0.14 : 0.045) : 0); this.grow[n] += (size - this.grow[n]) * this.gloveEase;
      this.m.makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)).scale(new THREE.Vector3().setScalar(this.grow[n] * k)).setPosition(W);
      this.gloves[n].matrix.copy(this.m); this.gloves[n].matrixWorldNeedsUpdate = true; this.fists[n].copy(W).addScaledVector(y, 0.12 * this.grow[n] * k);
    });
  }

  /** What follows a moving body: bands behind fists and behind one that flies, lines beside it, the ring that warns. */
  follow(f: Fighter, dt: number, wall: number, bits: Bits, camera: THREE.Camera) {
    const used = this.fist(f), warn = f.act === 'windup', u = clamp(f.since / Math.max(1, f.length));
    this.bands.forEach((b, i) => b.tick(dt, f.act === 'punch' && used === i && f.since < f.lands + 60, this.fists[i].x, this.fists[i].y, this.fists[i].z, this.grow[i] * (f.big ? 1.5 : 1)));
    this.warning.visible = warn && u < 0.97; if (warn) { this.warning.position.copy(this.fists[used]); this.warning.quaternion.copy(camera.quaternion); this.warning.scale.setScalar((0.2 + (f.big ? 0.75 : 0.5) * (1 - u)) * this.size); }
    this.safe.visible = f.safe && f.act !== 'gone'; if (this.safe.visible) { this.safe.position.set(this.spot.x, HIGH + Math.max(0.006, this.spot.y - 0.02), 0); this.safe.scale.setScalar(1 + 0.06 * Math.sin(performance.now() / 90)); }
    if (f.bar >= 1 && f.act !== 'gone') for (this.sparks += wall * 26; this.sparks > 1; this.sparks--) { const g = this.fists[Math.random() < 0.5 ? 0 : 1]; bits.add({ shape: STREAK, at: g.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.24, 0.04, 0.12)), color: Math.random() < 0.5 ? this.colours.second : this.colours.main, life: 0.3, w: 0.035, h: 0.17, v: [0, 1.3 + Math.random(), 0], along: true }); }
    const speed = Math.hypot(f.vx, f.vy), fast = (f.act === 'fly' || f.act === 'fall') && speed > 1.5, c = this.foe.colours;
    this.trail.tick(dt, fast, this.middle.x, this.middle.y, -0.12, clamp(speed / 9, 0.35, 1.15));
    if (fast && dt > 0) for (this.lines += dt * speed * 3.2; this.lines > 1; this.lines--) { const ux = f.vx / speed, uy = f.vy / speed, s = (Math.random() - 0.5) * 1.7, back = Math.random() * 0.8; bits.add({ shape: STREAK, at: new THREE.Vector3(this.middle.x - uy * s - ux * back, this.middle.y + ux * s - uy * back, s > 0 ? -0.35 : 0.35), color: Math.random() < 0.6 ? c.main : c.third, life: 0.2, w: 0.035, h: 0.5 + speed * 0.05, v: [f.vx * 0.25, f.vy * 0.25, 0], along: true }); }
  }
}
/** The points of the body that could touch the floor. */
const SKIN = [J.nose, J.leftEar, J.leftShoulder, J.rightShoulder, J.leftElbow, J.rightElbow, J.leftWrist, J.rightWrist, J.leftHip, J.rightHip, J.leftKnee, J.rightKnee, J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot];
