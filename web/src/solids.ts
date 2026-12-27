import * as THREE from 'three';

/**
 * Makes a body solid, so an arm cannot pass through a leg, a shirt or the floor.
 * Every part is a rounded cone measured from the person's own skin and clothes. Where two parts would overlap, the lighter one gives way:
 * arms move before legs, legs move before the trunk, and a foot that stands on the floor moves least.
 * It only looks at the pose of this moment, so the same moment always gives the same body.
 */

type Vec = THREE.Vector3;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Where the bones are now. `turned` is how far each one has turned from standing at rest. */
export interface Pose { places: Map<string, Vec>; turned: Map<string, THREE.Quaternion> }

/** A chain of three bones and its tip. */
interface Limb { arm: boolean; bones: [string, string, string]; tail: string[]; length: [number, number]; at: [Vec, Vec, Vec]; was: [Vec, Vec, Vec]; planted: number }

/** Two spheres and everything between them. `a` and `b` are measured from the bone, at rest. */
interface Solid { bone: string; part: Part; limb: Limb | null; link: number; from: number; to: number; a: Vec; b: Vec; ra: number; rb: number; A: Vec; B: Vec; mid: Vec; size: number }
type Part = 'trunk' | 'head' | 'upperarm' | 'forearm' | 'hand' | 'thigh' | 'shin' | 'foot';
interface Pair { p: Solid; q: Solid; squeeze: number }

/** How heavy a litre of each part is, from Dempster 1955. The trunk is light, because the lungs hold air. */
const DENSITY: [RegExp, number][] = [[/^(Hips|Spine)/, 1.03], [/Head|Neck/, 1.11], [/Shoulder/, 1.04], [/ForeArm/, 1.13], [/Arm/, 1.07], [/UpLeg/, 1.05], [/Leg/, 1.09], [/Foot|Toe/, 1.1]];
/** A hand is 0.6 percent of the whole weight. Its spread fingers cannot be measured in slices. */
const HAND = 0.006;

/** How far a joint can bend, in degrees. 0 is straight. */
export const LIMITS = { knee: [0, 150], elbow: [0, 150] } as const;

const ROUNDS = 14;
const PALM = 0.03, FINGER = 0.011;

const middle = (list: number[], share: number) => list[Math.min(list.length - 1, Math.floor(list.length * share))];
/** Middle and half width of a list, without the few points that stick out. */
function span(list: number[], cut: number) {
  list.sort((p, q) => p - q);
  const lo = middle(list, cut), hi = middle(list, 1 - cut);
  return { mid: (lo + hi) / 2, half: (hi - lo) / 2 };
}

export class Solids {
  readonly parts: Solid[] = [];
  private limbs: Limb[] = [];
  private pairs: Pair[] = [];
  private soles: { bone: string; at: Vec }[] = [];
  private reaches: { bone: string; at: Vec }[] = [];
  private palms: { bone: string; tail: string[]; point: Vec; palm: Vec; length: number }[] = [];
  /** Which share of the whole weight each bone carries, and where the middle of that weight is, measured from the bone at rest. */
  readonly weights: { bone: string; share: number; at: Vec }[] = [];
  private chins: Vec[] = [];
  private guards: { bone: string; a: Vec; b: Vec; r: number }[] = [];

  constructor(skins: THREE.SkinnedMesh[], private rest: (bone: string) => Vec) {
    const skin = this.sort(skins);
    for (const S of ['Left', 'Right']) {
      const arm = this.limb(true, [`${S}Arm`, `${S}ForeArm`, `${S}Hand`], []), leg = this.limb(false, [`${S}UpLeg`, `${S}Leg`, `${S}Foot`], [`${S}ToeBase`]);
      this.tube('upperarm', arm, 0, skin.get(`${S}Arm`)!, [0.08, 0.45, 0.95]);
      this.tube('forearm', arm, 1, skin.get(`${S}ForeArm`)!, [0.05, 0.4, 0.95]);
      this.tube('thigh', leg, 0, skin.get(`${S}UpLeg`)!, [0.2, 0.55, 0.95]);
      this.tube('shin', leg, 1, skin.get(`${S}Leg`)!, [0.08, 0.35, 0.95]);
      this.hand(S, arm);
      this.foot(S, leg, [...skin.get(`${S}Foot`)!, ...skin.get(`${S}ToeBase`)!]);
    }
    // The points of every part that can reach the floor first. Feet have their own, and hands fold flat.
    for (const [bone, points] of skin) if (points.length > 20 && !/Hand|Foot|Toe|Shoulder/.test(bone)) this.reaches.push(...this.corners(points, 30, [-90, -60, -30, 0, 30, 60, 90, 120, 150, 180]).map((at) => ({ bone, at: at.clone().sub(rest(bone)) })));
    for (const bone of ['Hips', 'Spine', 'Spine1', 'Spine2']) this.slab('trunk', bone, skin.get(bone)!, 2);
    this.slab('trunk', 'Neck', skin.get('Neck')!, 1);
    this.slab('head', 'Head', skin.get('Head')!, 2);
    this.pair();
    this.weigh(skin);
    this.throat(skin);
  }

  /** Weighs the body the way it is built: every bone is cut into slices, and each slice has the size of the skin and clothes around it. */
  private weigh(skin: Map<string, Vec[]>) {
    const up = V(0, 1, 0), end = (bone: string) => { const next = bone.replace(/UpLeg$|ForeArm$|Arm$|Shoulder$|Leg$/, (m) => ({ UpLeg: 'Leg', ForeArm: 'Hand', Arm: 'ForeArm', Shoulder: 'Arm', Leg: 'Foot' })[m]!); return next === bone ? null : this.rest(next); };
    // The leg starts at the hip joint, so what the pelvis moves below it still counts as thigh. That is how bodies are weighed.
    const hip = this.rest('LeftUpLeg').y, low = (v: Vec, S: string) => v.y < hip && v.x > 0 === (S === 'Left');
    const split = new Map([...skin].map(([bone, points]) => [bone, bone === 'Hips' ? points.filter((v) => v.y >= hip) : /UpLeg/.test(bone) ? [...points, ...skin.get('Hips')!.filter((v) => low(v, bone.replace('UpLeg', '')))] : points]));
    for (const [bone, points] of split) {
      if (/Hand/.test(bone) || points.length < 12) continue;
      const o = this.rest(bone), to = end(bone), along = to ? to.clone().sub(o).normalize() : /Foot|Toe/.test(bone) ? V(0, 0, 1) : up.clone();
      const x = Math.abs(along.y) > 0.9 ? V(1).cross(along).normalize() : up.clone().cross(along).normalize(), y = along.clone().cross(x), density = DENSITY.find(([k]) => k.test(bone))![1];
      const at = points.map((v) => { const d = v.clone().sub(o); return [d.dot(along), d.dot(x), d.dot(y)] as const; }), t = at.map((p) => p[0]).sort((p, q) => p - q), lo = middle(t, 0.01), hi = middle(t, 0.99), n = /Foot|Toe|Neck/.test(bone) ? 3 : 8, thick = (hi - lo) / n;
      let whole = 0;
      const mid = V();
      for (let i = 0; i < n; i++) {
        const c = lo + (i + 0.5) * thick, { area, u, v } = around(at.filter((p) => Math.abs(p[0] - c) < thick * 0.5).map((p) => [p[1], p[2]])), m = area * thick * density;
        whole += m; mid.addScaledVector(along, c * m).addScaledVector(x, u * m).addScaledVector(y, v * m);
      }
      if (whole) this.weights.push({ bone, share: whole, at: mid.divideScalar(whole) });
    }
    const rest = this.weights.reduce((sum, w) => sum + w.share, 0) / (1 - 2 * HAND);
    for (const w of this.weights) w.share /= rest;
    for (const S of ['Left', 'Right']) this.weights.push({ bone: `${S}Hand`, share: HAND, at: this.rest(`${S}HandMiddle1`).clone().sub(this.rest(`${S}Hand`)) });
  }

  /** The points of the chin and jaw, and what they can bump into: the chest and the top of the shoulders. */
  private throat(skin: Map<string, Vec[]>) {
    const head = this.rest('Head'), jaw = skin.get('Head')!.filter((v) => v.y < head.y + 0.06 && v.z > head.z + 0.05);
    this.chins = this.corners(jaw, 30, [-30, 0, 30, 60]).map((v) => v.clone().sub(head));
    for (const S of ['Left', 'Right']) {
      const a = this.rest(`${S}Shoulder`), b = this.rest(`${S}Arm`), near = [...skin.get(`${S}Shoulder`)!, ...skin.get(`${S}Arm`)!].filter((v) => v.distanceTo(b) < 0.12), top = middle(near.map((v) => v.y).sort((p, q) => p - q), 0.98);
      this.guards.push({ bone: `${S}Shoulder`, a: a.clone().lerp(b, 0.45).sub(a), b: b.clone().sub(a), r: Math.max(0.03, top - b.y) });
    }
    for (const s of this.parts) if (s.bone === 'Spine2') this.guards.push({ bone: s.bone, a: s.a, b: s.b, r: Math.max(s.ra, s.rb) });
    // On a thick neck the jaw is close to the collar when someone just stands. That is not a bump.
    for (const g of this.guards) { const o = this.rest(g.bone), a = g.a.clone().add(o), b = g.b.clone().add(o); g.r = Math.min(g.r, ...this.chins.map((c) => apart(c.clone().add(head), a, b, w1) - 0.002)); }
  }

  /** How deep the chin is in the chest or a shoulder, in metres, and which way is out. */
  chin(pose: Pose, out: Vec): number {
    const head = pose.places.get('Head')!, turn = pose.turned.get('Head')!, p = V(), a = V(), b = V();
    let deep = 0;
    for (const g of this.guards) {
      const o = pose.places.get(g.bone)!, q = pose.turned.get(g.bone)!;
      a.copy(g.a).applyQuaternion(q).add(o); b.copy(g.b).applyQuaternion(q).add(o);
      for (const c of this.chins) {
        const under = g.r - apart(p.copy(c).applyQuaternion(turn).add(head), a, b, w1);
        if (under > deep) { deep = under; out.copy(w1).normalize(); }
      }
    }
    return deep;
  }

  /** Lifts or turns the head until the chin is out of the chest and shoulders. The neck takes a third of it. Returns how far the head turned, `start` included. */
  raise(pose: Pose, start = new THREE.Quaternion()): THREE.Quaternion {
    const neck = pose.turned.get('Neck')!, head = pose.turned.get('Head')!, from = [neck.clone(), head.clone()], by = start.clone(), still = new THREE.Quaternion(), out = V();
    const over = this.rest('Head').clone().sub(this.rest('Neck'));
    for (let round = 0; ; round++) {
      neck.slerpQuaternions(still, by, 0.35).multiply(from[0]); head.copy(by).multiply(from[1]);
      pose.places.get('Head')!.copy(over).applyQuaternion(neck).add(pose.places.get('Neck')!);
      const deep = this.chin(pose, out);
      if (deep < 0.001 || round === 6) return by;
      const axis = V(0, 0, 1).applyQuaternion(head).cross(out);
      if (axis.lengthSq() < 1e-6) axis.set(-1, 0, 0).applyQuaternion(head);
      by.premultiply(new THREE.Quaternion().setFromAxisAngle(axis.normalize(), Math.min(0.25, deep / 0.1)));
      const far = by.angleTo(still);
      if (far > 0.7) by.slerp(still, 1 - 0.7 / far);
    }
  }

  /** Which skin points belong to which bone. */
  private sort(skins: THREE.SkinnedMesh[]) {
    const out = new Map<string, Vec[]>(), names = skins[0].skeleton.bones.map((b) => b.name.replace(/^mixamorig:?/, ''));
    for (const n of names) out.set(n, []);
    for (const s of skins) {
      if (/eye|high-poly|hair/.test(s.name)) continue; // Hair is soft, and eyes are inside the head.
      const { position, skinIndex, skinWeight } = s.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        let best = 0;
        for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
        out.get(names[skinIndex.getComponent(i, best)])!.push(V().fromBufferAttribute(position, i).applyMatrix4(s.matrixWorld));
      }
    }
    return out;
  }

  private limb(arm: boolean, bones: [string, string, string], tail: string[]): Limb {
    const [a, b, c] = bones.map(this.rest);
    const limb: Limb = { arm, bones, tail, length: [a.distanceTo(b), b.distanceTo(c)], at: [V(), V(), V()], was: [V(), V(), V()], planted: 0 };
    this.limbs.push(limb);
    return limb;
  }

  private add(part: Part, bone: string, a: Vec, b: Vec, ra: number, rb: number, limb: Limb | null = null, link = 0, from = 0, to = 1) {
    const o = this.rest(bone);
    this.parts.push({ bone, part, limb, link, from, to, a: a.clone().sub(o), b: b.clone().sub(o), ra, rb, A: V(), B: V(), mid: V(), size: a.distanceTo(b) / 2 + Math.max(ra, rb) });
  }

  /** Rounded cones along one bone, as thick as the skin and clothes around it. */
  private tube(part: Part, limb: Limb, link: number, skin: Vec[], stops: number[]) {
    const from = this.rest(limb.bones[link]), to = this.rest(limb.bones[link + 1]), along = to.clone().sub(from), length = along.length();
    along.normalize();
    const side = V(0, 0, 1).cross(along).normalize(), front = along.clone().cross(side);
    const ring = stops.map((t) => {
      const near = skin.map((v) => v.clone().sub(from)).filter((v) => Math.abs(v.dot(along) / length - t) < 0.12);
      const s = span(near.map((v) => v.dot(side)), 0.03), f = span(near.map((v) => v.dot(front)), 0.03);
      return { t, r: (s.half + f.half) / 2, at: from.clone().addScaledVector(along, t * length).addScaledVector(side, s.mid).addScaledVector(front, f.mid) };
    });
    for (let i = 0; i + 1 < ring.length; i++) this.add(part, limb.bones[link], ring[i].at, ring[i + 1].at, ring[i].r, ring[i + 1].r, limb, link, ring[i].t, ring[i + 1].t);
  }

  /** Flat slices: the trunk is wide and not deep, the head is deep and not wide. */
  private slab(part: Part, bone: string, skin: Vec[], slices: number) {
    const y = span(skin.map((v) => v.y), 0.02), cut = part === 'head' ? 0.08 : 0.04;
    for (let i = 0; i < slices; i++) {
      const lo = y.mid - y.half + (2 * y.half * i) / slices, hi = lo + (2 * y.half) / slices, near = skin.filter((v) => v.y >= lo && v.y <= hi);
      if (near.length < 12) continue;
      const x = span(near.map((v) => v.x), cut), z = span(near.map((v) => v.z), cut), r = Math.min(x.half, z.half);
      const c = V(x.mid, (lo + hi) / 2, z.mid), d = x.half > z.half ? V(x.half - r) : V(0, 0, z.half - r);
      this.add(part, bone, c.clone().add(d), c.clone().sub(d), r, r);
    }
  }

  private hand(S: string, limb: Limb) {
    const at = (n: string) => this.rest(`${S}Hand${n}`), wrist = this.rest(`${S}Hand`);
    const tip = (n: string) => at(`${n}3`).clone().add(at(`${n}3`).clone().sub(at(`${n}2`)).setLength(0.02));
    this.add('hand', `${S}Hand`, wrist, at('Middle1'), 0.024, 0.02, limb, 2);
    for (const n of ['Index', 'Pinky']) this.add('hand', `${S}Hand`, at(`${n}1`), tip(n), 0.013, 0.01, limb, 2);
    this.add('hand', `${S}Hand`, at('Thumb1'), tip('Thumb'), 0.014, 0.011, limb, 2);
    const palm = at('Index1').clone().sub(wrist).cross(at('Pinky1').clone().sub(wrist)).normalize();
    if (palm.y > 0) palm.negate(); // At rest the palms look down and in.
    const point = tip('Middle').sub(wrist), length = point.length();
    this.palms.push({ bone: `${S}Hand`, tail: [], point: point.normalize(), palm, length });
  }

  private foot(S: string, limb: Limb, skin: Vec[]) {
    const z = span(skin.map((v) => v.z), 0.01), low = skin.filter((v) => v.y < 0.1);
    const ring = [0.2, 0.55, 0.88].map((t) => {
      const c = z.mid - z.half + 2 * z.half * t, near = low.filter((v) => Math.abs(v.z - c) < 0.03), w = span(near.map((v) => v.x), 0.03), h = span(near.map((v) => v.y), 0.02);
      const r = Math.min(w.half, h.half + 0.008);
      return { at: V(w.mid, h.mid, c), r };
    });
    this.add('foot', `${S}Foot`, ring[0].at, ring[1].at, ring[0].r, ring[1].r, limb, 2);
    this.add('foot', `${S}ToeBase`, ring[1].at, ring[2].at, ring[1].r, ring[2].r, limb, 2);
    // The points of the shoe that can touch the floor first, however the foot is tipped.
    const toe = this.rest(`${S}ToeBase`).z;
    for (const at of this.corners(skin, 15)) { const bone = at.z > toe ? `${S}ToeBase` : `${S}Foot`; this.soles.push({ bone, at: at.clone().sub(this.rest(bone)) }); }
  }

  /** The points of a part that touch the floor first when it is tipped, in steps of so many degrees. */
  private corners(points: Vec[], each: number, pitches = Array.from({ length: Math.floor(180 / each) + 1 }, (_, i) => i * each - 90)) {
    const found = new Set<Vec>(), down = V();
    for (const pitch of pitches) for (const roll of [-60, -30, 0, 30, 60]) {
      const p = THREE.MathUtils.degToRad(pitch), r = THREE.MathUtils.degToRad(roll);
      down.set(Math.sin(r), -Math.cos(r) * Math.cos(p), Math.cos(r) * Math.sin(p));
      found.add(points.reduce((best, v) => (v.dot(down) > best.dot(down) ? v : best)));
    }
    return [...found];
  }

  /** Which parts can meet, and how far soft parts may press into each other. Neighbours are joined, so they are left out. */
  private pair() {
    const heavy = (s: Solid) => s.part === 'trunk' || s.part === 'head';
    for (let i = 0; i < this.parts.length; i++) for (let j = 0; j < i; j++) {
      const p = this.parts[i], q = this.parts[j];
      if ((!p.limb && !q.limb) || p.limb === q.limb) continue;
      const parts = [p.part, q.part], body = heavy(p) ? p : heavy(q) ? q : null, other = body === p ? q : p;
      let squeeze = 0;
      if (parts.every((n) => n === 'thigh')) {
        // Upper thighs and wide shorts touch when someone just stands. From there they press in by 1.5 cm at most.
        for (const s of [p, q]) { const o = this.rest(s.bone); s.A.copy(s.a).add(o); s.B.copy(s.b).add(o); }
        squeeze = Math.min(p.from, q.from) < 0.5 ? Math.max(0.005, this.meet(p, q).deep) + 0.015 : 0.008;
      }
      else if (body && other.part === 'thigh') { if (other.from < 0.5) continue; squeeze = 0.02; }
      else if (body && other.part === 'upperarm') { if (body.bone === 'Neck' || other.from < 0.4) continue; squeeze = 0.02; } // The shoulder is joined to the trunk.
      else if (parts.includes('hand')) squeeze = -0.003;
      this.pairs.push({ p, q, squeeze });
    }
  }

  /** The same body for the physics engine, see physics/simulate.py. */
  describe() {
    return {
      parts: this.parts.map(({ bone, part, a, b, ra, rb }) => ({ bone, part, a, b, ra, rb })), soles: this.soles,
      pairs: this.pairs.map(({ p, q, squeeze }) => [this.parts.indexOf(p), this.parts.indexOf(q), squeeze]),
    };
  }

  private move(pose: Pose, s: Solid) {
    const o = pose.places.get(s.bone)!, turn = pose.turned.get(s.bone)!;
    s.A.copy(s.a).applyQuaternion(turn).add(o); s.B.copy(s.b).applyQuaternion(turn).add(o);
    s.mid.addVectors(s.A, s.B).multiplyScalar(0.5);
  }

  /** How deep two parts are in each other now, and where. */
  private meet(p: Solid, q: Solid) {
    const { s, t } = closest(p.A, p.B, q.A, q.B);
    hit.n.copy(p.A).lerp(p.B, s).sub(w1.copy(q.A).lerp(q.B, t));
    const d = hit.n.length();
    if (d > 1e-6) hit.n.divideScalar(d); else hit.n.set(0, 0, 1);
    hit.s = s; hit.t = t; hit.deep = p.ra + (p.rb - p.ra) * s + q.ra + (q.rb - q.ra) * t - d;
    return hit;
  }

  /** The deepest overlap in this pose as it is, in metres. */
  overlap(pose: Pose): number {
    for (const s of this.parts) this.move(pose, s);
    return Math.max(0, ...this.pairs.map(({ p, q, squeeze }) => this.meet(p, q).deep - squeeze));
  }

  /** Moves arms and legs until no part is inside another. Returns the deepest overlap that is left, in metres. */
  separate(pose: Pose): number {
    const floor = this.lowest(pose);
    for (const s of this.parts) this.move(pose, s);
    for (const l of this.limbs) {
      l.bones.forEach((b, i) => l.at[i].copy(pose.places.get(b)!));
      // 1 when this foot is on the floor, or as low as the other one.
      l.planted = l.arm ? 0 : 1 - THREE.MathUtils.smoothstep(this.sole(pose, l.bones[2]) - floor, 0.01, 0.1);
    }
    let left = 0;
    for (let round = 0; round < ROUNDS; round++) {
      left = 0;
      for (const { p, q, squeeze } of this.pairs) {
        const far = p.size + q.size;
        if (p.mid.distanceToSquared(q.mid) > far * far) continue;
        const { n, s, t, deep } = this.meet(p, q), need = deep - squeeze;
        if (need <= 0.0005) continue;
        left = Math.max(left, need);
        // One contact at a time, and the body is updated in between. Two contacts at the same spot would push twice as far otherwise.
        const wp = give(p, q), wq = give(q, p), sum = wp + wq;
        if (p.limb && wp) { keep(p.limb); push(p, s, n, (need * wp) / sum); this.bend(pose, p.limb); }
        if (q.limb && wq) { keep(q.limb); push(q, t, n, (-need * wq) / sum); this.bend(pose, q.limb); }
      }
      if (!left) break;
    }
    return left;
  }

  /** Turns the bones of a limb so that they reach the points it was pushed to. Bones keep their length. */
  private bend(pose: Pose, l: Limb) {
    const [a, b, c] = l.at;
    b.sub(a).setLength(l.length[0]).add(a);
    c.sub(b).setLength(l.length[1]).add(b);
    const upper = turn(l.was[0], l.was[1], a, b), lower = turn(l.was[1], l.was[2], b, c, new THREE.Quaternion());
    pose.turned.get(l.bones[0])!.premultiply(upper);
    pose.turned.get(l.bones[1])!.premultiply(lower);
    if (l.arm) pose.turned.get(l.bones[2])!.premultiply(lower);
    pose.places.get(l.bones[1])!.copy(b);
    const shift = w1.copy(c).sub(pose.places.get(l.bones[2])!);
    pose.places.get(l.bones[2])!.copy(c);
    for (const t of l.tail) pose.places.get(t)!.add(shift);
    for (const s of this.parts) if (s.limb === l) this.move(pose, s);
  }

  sole(pose: Pose, foot: string) {
    let low = Infinity;
    for (const s of this.soles) if (s.bone.slice(0, 4) === foot.slice(0, 4)) low = Math.min(low, w2.copy(s.at).applyQuaternion(pose.turned.get(s.bone)!).y + pose.places.get(s.bone)!.y);
    return low;
  }

  /** The lowest point of the body. Hands count as if they lie flat, because `rest` folds them when they reach the floor. */
  lowest(pose: Pose): number {
    let low = Math.min(this.sole(pose, 'Left'), this.sole(pose, 'Righ'));
    // Muscle and cloth give in by a centimetre.
    for (const s of this.reaches) low = Math.min(low, w2.copy(s.at).applyQuaternion(pose.turned.get(s.bone)!).y + pose.places.get(s.bone)!.y + 0.01);
    for (const h of this.palms) low = Math.min(low, pose.places.get(h.bone)!.y - PALM);
    return low;
  }

  /** Lays a hand flat when it would go through the floor, the way a wrist bends in a handstand. */
  lay(pose: Pose, floor: number) {
    for (const h of this.palms) {
      const o = pose.places.get(h.bone)!, now = pose.turned.get(h.bone)!, d = w1.copy(h.point).applyQuaternion(now), under = floor + FINGER - (o.y + d.y * h.length);
      if (under <= 0) continue;
      const palm = w2.copy(h.palm).applyQuaternion(now), y = THREE.MathUtils.clamp((floor + FINGER - o.y) / h.length, -1, 1);
      // Fingers go where they already point. In a hand that points straight down, they bend toward its back.
      const flat = V(d.x - palm.x * 0.6, 0, d.z - palm.z * 0.6);
      if (flat.lengthSq() < 1e-6) flat.set(d.x, 0, d.z + 1e-3);
      const point = flat.setLength(Math.sqrt(1 - y * y)).setY(y), down = V(0, -1, 0);
      const want = basis(point, down).multiply(basis(h.point, h.palm).transpose()), k = THREE.MathUtils.smoothstep(under, 0, 0.05);
      const swing = new THREE.Quaternion().setFromUnitVectors(d.normalize(), point).multiply(now);
      now.copy(swing.slerp(new THREE.Quaternion().setFromRotationMatrix(want), k));
    }
  }

  /** The point where the whole weight balances. */
  balance(pose: Pose, out = V()): Vec {
    out.set(0, 0, 0);
    for (const w of this.weights) out.addScaledVector(w2.copy(w.at).applyQuaternion(pose.turned.get(w.bone)!).add(pose.places.get(w.bone)!), w.share);
    return out;
  }
}

const w1 = V(), w2 = V(), hit = { n: V(), s: 0, t: 0, deep: 0 };

/** How far a point is from the line between two points. `way` becomes the way from the line to the point. */
function apart(p: Vec, a: Vec, b: Vec, way: Vec): number {
  const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, t = THREE.MathUtils.clamp(((p.x - a.x) * x + (p.y - a.y) * y + (p.z - a.z) * z) / Math.max(1e-9, x * x + y * y + z * z), 0, 1);
  return way.set(p.x - a.x - x * t, p.y - a.y - y * t, p.z - a.z - z * t).length();
}

/** The area inside a ring of points, and its middle. The points may come in any order. */
function around(points: [number, number][]): { area: number; u: number; v: number } {
  const p = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]), side = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => { const h: [number, number][] = []; for (const q of list) { while (h.length > 1 && side(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  const ring = [...half(p), ...half([...p].reverse())];
  let area = 0, u = 0, v = 0;
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], c = a[0] * b[1] - b[0] * a[1]; area += c / 2; u += ((a[0] + b[0]) * c) / 6; v += ((a[1] + b[1]) * c) / 6; });
  return area > 1e-9 ? { area, u: u / area, v: v / area } : { area: 0, u: 0, v: 0 };
}

/** How easily a part gives way to the other. */
function give(s: Solid, to: Solid): number {
  if (!s.limb) return 0;
  if (s.limb.arm) return 1;
  return to.limb?.arm ? 0 : 1.05 - s.limb.planted;
}

function keep(l: Limb) { l.at.forEach((v, i) => l.was[i].copy(v)); }

/** Pushes the joints of a limb so that the point at `u` of this solid moves by `far` along `n`. */
function push(s: Solid, u: number, n: Vec, far: number) {
  const l = s.limb!, at = s.from + (s.to - s.from) * u;
  if (s.link === 0) {
    const k = far * Math.min(1.6, 1 / at);
    l.at[1].addScaledVector(n, k); l.at[2].addScaledVector(n, k * (1 - 0.7 * l.planted));
  } else if (s.link === 1) {
    const k = far / ((1 - at) ** 2 + at ** 2);
    l.at[1].addScaledVector(n, k * (1 - at)); l.at[2].addScaledVector(n, k * at);
  } else { l.at[1].addScaledVector(n, far * 0.4); l.at[2].addScaledVector(n, far); }
}

const turnQ = new THREE.Quaternion(), from = V(), to = V();
function turn(a0: Vec, b0: Vec, a: Vec, b: Vec, out = turnQ) {
  return out.setFromUnitVectors(from.subVectors(b0, a0).normalize(), to.subVectors(b, a).normalize());
}

function basis(d: Vec, up: Vec) {
  const y = d.clone().normalize(), x = up.clone().addScaledVector(y, -up.dot(y)).normalize();
  return new THREE.Matrix4().makeBasis(x, y, V().crossVectors(x, y));
}

const d1 = V(), d2 = V(), r = V(), near = { s: 0, t: 0 };
/** Closest points of two line pieces, from Ericson, Real-Time Collision Detection, 5.1.9. */
function closest(p1: Vec, q1: Vec, p2: Vec, q2: Vec) {
  d1.subVectors(q1, p1); d2.subVectors(q2, p2); r.subVectors(p1, p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r), unit = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  let s = 0, t = 0;
  if (a <= 1e-9 && e <= 1e-9) { s = 0; t = 0; }
  else if (a <= 1e-9) t = unit(f / e);
  else {
    const c = d1.dot(r);
    if (e <= 1e-9) s = unit(-c / a);
    else {
      const b = d1.dot(d2), den = a * e - b * b;
      s = den > 1e-9 ? unit((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = unit(-c / a); } else if (t > 1) { t = 1; s = unit((b - c) / a); }
    }
  }
  near.s = s; near.t = t;
  return near;
}
