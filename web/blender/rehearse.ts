import { writeFileSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import type { Person } from '../src/person';
import type { Pose, Solids } from '../src/solids';
import { build } from '../tests/bodies';
import { calm, calmTurns, Joints } from './joints';

/**
 * Works out one recorded motion for one body, ahead of time, so the page only has to play it.
 * The recording says how the joints turn. The rest follows from physics and from the size of this body:
 * a foot that stands does not slide, no part goes into another part or the floor, and in the air the balance point falls at 9.81 m/s2.
 */

const G = 9.81;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();

interface Move { id: string; name: string; frames: number; at: number; cycle: boolean; source: string }
interface Recording { fps: number; bones: string[]; points: Record<string, number[]>; moves: Move[] }
interface Take { hips: THREE.Vector3[]; turns: THREE.Quaternion[][] }

/** Bones that give way when two parts touch. */
const LIMBS = ['Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg'].flatMap((b) => [`Left${b}`, `Right${b}`]);
/** Stored after the bones of the recording. */
const THUMBS = ['LeftHandThumb1', 'RightHandThumb1'];
const NEXT: Record<string, string> = { UpLeg: 'Leg', Leg: 'Foot', Foot: 'ToeBase', Arm: 'ForeArm', ForeArm: 'Hand' };
const smoothstep = THREE.MathUtils.smoothstep;

class Stage {
  readonly pose: Pose = { places: new Map(), turned: new Map() };
  readonly solids: Solids;
  readonly legs: number;
  readonly joints: Joints;
  private bones: { name: string; index: number; parent: string | null; offset: THREE.Vector3 }[];
  private fit: THREE.Quaternion[];

  constructor(person: Person, private about: Recording) {
    this.solids = person.solids;
    const all = new Map(person.skeleton().map((b) => [b.name, b])), at = (n: string) => all.get(n)!.at;
    this.bones = about.bones.map((name, index) => {
      const { parent } = all.get(name)!, own = about.bones.includes(parent ?? '') ? parent : null;
      this.pose.places.set(name, V()); this.pose.turned.set(name, Q());
      return { name, index, parent: own, offset: own ? at(name).clone().sub(at(own)) : V() };
    });
    this.legs = at('LeftUpLeg').distanceTo(at('LeftLeg')) + at('LeftLeg').distanceTo(at('LeftFoot'));
    this.joints = new Joints(about.bones, this.bones.map((b) => (b.parent ? about.bones.indexOf(b.parent) : -1)), at, about.fps);
    // Bodies stand differently at rest, so line up where each limb points. Feet only need the same heading. Hands and toes follow the bone above.
    const fit = new Map<string, THREE.Quaternion>();
    for (const [bone, want] of Object.entries(about.points)) {
      const next = bone.replace(/UpLeg$|ForeArm$|Arm$|Foot$|Leg$/, (m) => NEXT[m]), mine = at(next).clone().sub(at(bone)), theirs = V().fromArray(want);
      if (bone.endsWith('Foot')) { mine.y = 0; theirs.y = 0; }
      const q = Q().setFromUnitVectors(mine.normalize(), theirs.normalize());
      fit.set(bone, q);
      if (bone.endsWith('ForeArm')) fit.set(bone.replace('ForeArm', 'Hand'), q);
      if (bone.endsWith('Foot')) fit.set(bone.replace('Foot', 'ToeBase'), q);
    }
    this.fit = about.bones.map((b) => fit.get(b) ?? Q());
  }

  /** Puts the body in this pose, with the hips at 0, 0, 0. */
  set(turns: THREE.Quaternion[]) {
    const { places, turned } = this.pose;
    for (const b of this.bones) {
      turned.get(b.name)!.copy(turns[b.index]);
      const p = places.get(b.name)!;
      if (b.parent) p.copy(b.offset).applyQuaternion(turned.get(b.parent)!).add(places.get(b.parent)!); else p.set(0, 0, 0);
    }
    return this.pose;
  }

  /** The recording on this body: the turns, and the path of the hips over the floor. */
  read(data: Float32Array, m: Move) {
    const wide = 6 + this.about.bones.length * 4, turns: THREE.Quaternion[][] = [], hips: THREE.Vector3[] = [], flags: boolean[][] = [[], [], []];
    for (let i = 0; i < m.frames; i++) {
      const row = (m.at + i) * wide;
      hips.push(V(data[row] * this.legs, 0, data[row + 2] * this.legs));
      for (const k of [0, 1, 2]) flags[k].push(data[row + 3 + k] > 0.5);
      turns.push(this.about.bones.map((_, n) => Q().fromArray(data, row + 6 + n * 4).multiply(this.fit[n])));
    }
    return { turns, hips, air: flags[0], left: flags[1], right: flags[2] };
  }
}

/** Runs of true, as [first, last]. Short gaps are closed and short runs are dropped. */
function runs(list: boolean[], gap: number, least: number): [number, number][] {
  const out: [number, number][] = [];
  list.forEach((on, i) => {
    if (!on) return;
    const last = out[out.length - 1];
    if (last && i - last[1] <= gap + 1) last[1] = i; else out.push([i, i]);
  });
  return out.filter(([a, b]) => b - a + 1 >= least);
}

/** Moves the ankle to `to` by turning the thigh and the shin. The knee keeps pointing the way it did. */
function reach(pose: Pose, side: string, to: THREE.Vector3, turns: THREE.Quaternion[], bones: string[]) {
  const [a, b, c] = ['UpLeg', 'Leg', 'Foot'].map((n) => pose.places.get(side + n)!.clone()), l1 = a.distanceTo(b), l2 = b.distanceTo(c);
  const was = c.clone().sub(a), now = to.clone().sub(a), far = Math.min(now.length(), (l1 + l2) * 0.9995), dir = now.normalize();
  const knee = b.clone().sub(a).applyQuaternion(Q().setFromUnitVectors(was.normalize(), dir));
  const out = knee.addScaledVector(dir, -knee.dot(dir));
  if (out.lengthSq() < 1e-8) out.set(0, 0, 1).applyQuaternion(pose.turned.get(`${side}UpLeg`)!).addScaledVector(dir, 0);
  out.addScaledVector(dir, -out.dot(dir)).normalize();
  const x = (l1 * l1 - l2 * l2 + far * far) / (2 * far), y = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const b2 = a.clone().addScaledVector(dir, x).addScaledVector(out, y), c2 = a.clone().addScaledVector(dir, far);
  const swing = (p0: THREE.Vector3, q0: THREE.Vector3, p: THREE.Vector3, q: THREE.Vector3) => Q().setFromUnitVectors(q0.clone().sub(p0).normalize(), q.clone().sub(p).normalize());
  turns[bones.indexOf(`${side}UpLeg`)].premultiply(swing(a, b, a, b2));
  turns[bones.indexOf(`${side}Leg`)].premultiply(swing(b, c, b2, c2));
}

export interface Report { left: number; slide: number; under: number; air: string }

export function rehearse(stage: Stage, about: Recording, data: Float32Array, m: Move): { take: Take; report: Report } {
  const { solids, pose } = stage, bones = about.bones, fps = about.fps, { places } = pose;
  let { turns, hips, air, left, right } = stage.read(data, m);
  const round = m.frames - 1, travel = V();
  if (m.cycle) {
    // Close the circle: spread the small difference between the end and the start over the whole round. Then work on three rounds in a row and keep the middle one.
    const gap = bones.map((_, n) => { const q = turns[0][n].clone().multiply(turns[round][n].clone().invert()); return q.w < 0 ? q.set(-q.x, -q.y, -q.z, -q.w) : q; });
    turns.forEach((f, i) => f.forEach((q, n) => q.premultiply(Q().slerp(gap[n], i / round))));
    travel.copy(hips[round]).sub(hips[0]);
    const thrice = <T,>(list: T[], copy: (v: T, r: number) => T) => [0, 1, 2].flatMap((r) => list.slice(0, round).map((v) => copy(v, r)));
    turns = thrice(turns, (f) => f.map((q) => q.clone())); hips = thrice(hips, (h, r) => h.clone().addScaledVector(travel, r));
    air = thrice(air, (v) => v); left = thrice(left, (v) => v); right = thrice(right, (v) => v);
  }
  const N = turns.length, { joints } = stage;
  for (let r = 0; r < 2; r++) { joints.slow(turns); joints.bound(turns); }

  // Inside a shoe the toes only bend up and down. When the ball of the foot carries weight they lie flat on the floor, whatever the heel does.
  for (const side of ['Left', 'Right']) {
    const foot = bones.indexOf(`${side}Foot`), toes = bones.indexOf(`${side}ToeBase`), up = turns.map((f, i) => {
      stage.set(f);
      const bend = f[foot].clone().invert().multiply(f[toes]), free = THREE.MathUtils.clamp(-2 * Math.atan2(bend.x * Math.sign(bend.w || 1), Math.abs(bend.w)), -0.15, 0.35);
      const high = places.get(`${side}ToeBase`)!.y - Math.min(...['LeftToeBase', 'RightToeBase', 'LeftHand', 'RightHand', 'Head'].map((n) => places.get(n)!.y));
      const flat = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(-V(0, 0, 1).applyQuaternion(f[foot]).y, -1, 1)), 0, 0.9);
      return air[i] ? free : flat + (free - flat) * smoothstep(high, 0.02, 0.08);
    });
    calm(up, 1.5).forEach((v, i) => turns[i][toes].copy(turns[i][foot]).multiply(Q().setFromAxisAngle(V(1), -v)));
  }

  // The ball of a standing foot stays where it is.
  const feet = (['Left', 'Right'] as const).map((side) => ({ side, stands: runs(side === 'Left' ? left : right, 0, 5) }));
  const stood = feet.map(({ stands }) => turns.map((_, i) => stands.some(([a, b]) => i >= a && i <= b)));
  const both = runs(turns.map((_, i) => stood[0][i] && stood[1][i]), 0, 1);
  const hold = () => {
    // Two standing feet stand on the same floor, so each leg makes up half of the difference.
    const apart = turns.map((f) => { stage.set(f); return THREE.MathUtils.clamp((solids.sole(pose, 'Righ') - solids.sole(pose, 'Left')) / 2, -0.06, 0.06); }), level = turns.map(() => 0);
    both.forEach(([a, b], k) => {
      const before = k ? both[k - 1][1] : -1, after = both[k + 1]?.[0] ?? N;
      for (let i = a; i <= b; i++) level[i] = apart[i];
      for (let i = Math.max(before + 1, a - 8); i < a; i++) level[i] += apart[a] * smoothstep(i, Math.max(before, a - 9), a);
      for (let i = b + 1; i < Math.min(after, b + 9); i++) level[i] += apart[b] * (1 - smoothstep(i, b, Math.min(after, b + 9)));
    });
    const up = calm(level, 1.5);
    for (const { side, stands } of feet) {
      const ball = turns.map((f, i) => { stage.set(f); return places.get(`${side}ToeBase`)!.clone().add(hips[i]); });
      const off = ball.map(() => V());
      stands.forEach(([a, b], k) => {
        const spot = V(), far = (i: number) => { const d = spot.clone().sub(ball[i]).setY(0); return d.length() > 0.08 ? d.setLength(0.08) : d; };
        for (let i = a; i <= b; i++) spot.addScaledVector(ball[i], 1 / (b - a + 1));
        for (let i = a; i <= b; i++) off[i].copy(far(i));
        // On its way to the spot and away from it, the foot takes the difference along.
        const before = k ? stands[k - 1][1] : -1, after = stands[k + 1]?.[0] ?? N;
        for (let i = Math.max(before + 1, a - 8); i < a; i++) off[i].addScaledVector(off[a], smoothstep(i, Math.max(before, a - 9), a));
        for (let i = b + 1; i < Math.min(after, b + 9); i++) off[i].addScaledVector(off[b], 1 - smoothstep(i, b, Math.min(after, b + 9)));
      });
      off.forEach((o, i) => o.setY(side === 'Left' ? up[i] : -up[i]));
      turns.forEach((f, i) => { if (off[i].lengthSq() > 1e-10) { stage.set(f); reach(pose, side, places.get(`${side}Foot`)!.clone().add(off[i]), f, bones); } });
    }
  };

  // No part goes into another one. Each frame starts from the correction of the frame before, so an arm stays on the side it was on.
  const limb = LIMBS.map((b) => bones.indexOf(b));
  const fix = turns.map(() => limb.map(() => Q()));
  let rest = 0;
  const solve = (i: number, start: THREE.Quaternion[]) => {
    const f = turns[i].map((q) => q.clone());
    limb.forEach((n, k) => f[n].premultiply(start[k]));
    stage.set(f);
    const over = solids.separate(pose);
    fix[i] = limb.map((n) => pose.turned.get(bones[n])!.clone().multiply(turns[i][n].clone().invert()));
    return over;
  };
  // Legs that had to give way move the feet, so the feet then get a new spot that fits, and it is all checked again.
  for (const wides of [[5, 4, 3, 2.2, 1.6], [4, 2.5, 1.6], [3, 2, 1.4], [2, 1.4]]) {
    hold();
    for (let i = 0; i < N; i++) solve(i, i ? fix[i - 1].map((q) => Q().slerp(q, 0.9)) : fix[0].map(() => Q()));
    for (const wide of wides) {
      const soft = limb.map((_, k) => calmTurns(fix.map((f) => f[k]), wide));
      rest = 0;
      for (let i = 0; i < N; i++) rest = Math.max(rest, solve(i, soft.map((s) => s[i])));
    }
    turns.forEach((f, i) => limb.forEach((n, k) => f[n].premultiply(fix[i][k])));
    joints.bound(turns);
  }

  // The head gives way when the chin would go into the chest or a shoulder.
  const neck = bones.indexOf('Neck'), head = bones.indexOf('Head');
  let nod = turns.map(() => Q());
  for (const wide of [4, 2.5, 1.5, 1, 0.7]) nod = calmTurns(turns.map((f, i) => solids.raise(stage.set(f), nod[i])), wide);
  turns.forEach((f, i) => { f[neck].premultiply(Q().slerp(nod[i], 0.35)); f[head].premultiply(nod[i]); });

  // Height: the lowest part is on the floor, or the body is thrown through the air.
  const low = turns.map((f) => solids.lowest(stage.set(f))), balance = turns.map((f) => solids.balance(stage.set(f)));
  const y = low.map((v) => -v), flights: [number, number][] = [], notes: string[] = [];
  for (const [a0, b0] of runs(air, 2, 5)) {
    if (a0 < 2 || b0 > N - 3) continue; // It starts or ends outside this part of the recording.
    let best = { cost: Infinity, p: a0 - 1, q: b0 + 1, gap: 0, off: 0 };
    for (let p = Math.max(1, a0 - 7); p <= a0 + 5; p++) for (let q = Math.max(p + 5, b0 - 5); q <= Math.min(N - 2, b0 + 7); q++) {
      const T = (q - p) / fps, yp = y[p] + balance[p].y, yq = y[q] + balance[q].y, v0 = (yq - yp) / T + (G * T) / 2;
      let gap = Infinity;
      for (let i = p + 1; i < q; i++) { const t = (i - p) / fps; gap = Math.min(gap, yp + v0 * t - (G * t * t) / 2 - balance[i].y + low[i]); }
      const s = Math.max(0, p - 3), before = p > s ? ((y[p] + balance[p].y - y[s] - balance[s].y) * fps) / (p - s) : v0, off = v0 - before;
      const cost = 60 * Math.max(0, 0.002 - gap) + Math.abs(off) * 0.5 + 0.02 * (Math.abs(p - a0 + 1) + Math.abs(q - b0 - 1));
      if (cost < best.cost) best = { cost, p, q, gap, off };
    }
    flights.push([best.p, best.q]);
    notes.push(`${((best.q - best.p) / fps).toFixed(2)}s gap ${(best.gap * 100).toFixed(1)}cm step ${best.off.toFixed(1)}m/s`);
  }
  // On the ground, take the small shake out of the height, but never go below the floor.
  const ground: [number, number][] = [];
  let from = 0;
  for (const [p, q] of [...flights, [N - 1, N] as [number, number]]) { if (p >= from) ground.push([from, p]); from = q; }
  for (const [a, b] of ground) {
    const need = y.slice(a, b + 1);
    let soft = need;
    for (let r = 0; r < 3; r++) soft = calm(soft, 1.5).map((v, i) => Math.max(v, need[i]));
    soft.forEach((v, i) => { y[a + i] = Math.max(need[i], v + (need[i] - v) * Math.max(0, 1 - Math.min(i, soft.length - 1 - i) / 3)); });
  }
  let under = 0;
  for (const [p, q] of flights) {
    const T = (q - p) / fps, start = balance[p].clone().add(hips[p]).setY(y[p] + balance[p].y), end = balance[q].clone().add(hips[q]).setY(y[q] + balance[q].y), v0 = (end.y - start.y) / T + (G * T) / 2;
    for (let i = p + 1; i < q; i++) {
      const t = (i - p) / fps, u = t / T, h = start.y + v0 * t - (G * t * t) / 2 - balance[i].y;
      under = Math.max(under, -low[i] - h);
      y[i] = Math.max(-low[i], h);
      hips[i].x = start.x + (end.x - start.x) * u - balance[i].x; hips[i].z = start.z + (end.z - start.z) * u - balance[i].z;
    }
  }
  // A hand opens on its way to the floor and is flat when it gets there.
  const hands = ['LeftHand', 'RightHand'].map((s) => ({ s, n: bones.indexOf(s) }));
  let open = turns.map(() => hands.map(() => Q()));
  const lay = (i: number) => {
    const f = turns[i].map((q) => q.clone());
    hands.forEach(({ n }, k) => f[n].premultiply(open[i][k]));
    stage.set(f);
    solids.lay(pose, -y[i]);
    return hands.map(({ s, n }) => pose.turned.get(s)!.clone().multiply(turns[i][n].clone().invert()));
  };
  open = turns.map((_, i) => lay(i));
  for (const wide of [6, 4, 2.5, 1.5]) {
    const soft = hands.map((_, k) => calmTurns(open.map((o) => o[k]), wide));
    open = turns.map((_, i) => soft.map((s) => s[i]));
    open = turns.map((_, i) => lay(i));
  }
  turns.forEach((f, i) => { hips[i].y = y[i]; hands.forEach(({ n }, k) => f[n].premultiply(open[i][k])); });
  for (const { s } of hands) joints.slowOne(turns, s);

  let slide = 0;
  for (const { side, stands } of feet) for (const [a, b] of stands) {
    const inAir = (i: number) => flights.some(([p, q]) => i > p && i < q), spots: THREE.Vector3[] = [];
    for (let i = a; i <= b; i++) if (!inAir(i)) { stage.set(turns[i]); spots.push(places.get(`${side}ToeBase`)!.clone().add(hips[i]).setY(0)); }
    slide = Math.max(slide, ...spots.map((p) => p.distanceTo(spots[0])));
  }
  if (m.cycle) {
    turns = [...turns.slice(round, 2 * round), turns[round].map((q) => q.clone())];
    const start = hips[round].clone().setY(0);
    hips = hips.slice(round, 2 * round).map((h, i) => h.clone().sub(start).addScaledVector(travel, -i / round));
    hips.push(hips[0].clone());
  }
  return { take: { hips, turns }, report: { left: rest, slide, under, air: notes.join('; ') } };
}

/** node rehearse.mjs runs this once for every person. */
/** Thumbs hang lower than a flat hand. One that would go into the floor lies on it instead. Returns how each thumb turns, for every moment. */
function thumbs(person: Person, bones: string[], stage: Stage, take: Take) {
  const at = new Map(person.skeleton().map((b) => [b.name, b.at])), THICK = 0.012;
  const each = ['Left', 'Right'].map((S) => {
    const [hand, base, middle, end] = ['', 'Thumb1', 'Thumb2', 'Thumb3'].map((n) => at.get(`${S}Hand${n}`)!);
    return { hand: `${S}Hand`, index: bones.indexOf(`${S}Hand`), base: base.clone().sub(hand), tip: end.clone().sub(base).add(end.clone().sub(middle).setLength(0.025)) };
  });
  return take.turns.map((f, i) => {
    stage.set(f);
    return each.map(({ hand, index, base, tip }) => {
      const now = f[index], from = stage.pose.places.get(hand)!.y + take.hips[i].y + base.clone().applyQuaternion(now).y, d = tip.clone().applyQuaternion(now), long = d.length();
      const is = Math.asin(d.y / long), least = Math.asin(THREE.MathUtils.clamp((THICK - from) / long, -1, 0.7));
      if (is >= least) return now.clone();
      const axis = V(-d.z, 0, d.x); // Turning this way lifts the tip.
      return Q().setFromAxisAngle(axis.lengthSq() < 1e-8 ? V(1) : axis.normalize(), least - is).multiply(now);
    });
  });
}

function main() {
  const [who, work, out, only] = process.argv.slice(2), about = JSON.parse(readFileSync(`${work}/recorded.json`, 'utf8')) as Recording, raw = readFileSync(`${work}/recorded.bin`);
  const data = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), { person } = build(who as never), stage = new Stage(person, about);
  const wide = 3 + (about.bones.length + THUMBS.length) * 4, last = about.moves[about.moves.length - 1], file = new Int16Array((last.at + last.frames) * wide), lines: string[] = [], q = Q();
  for (const m of about.moves) {
    if (only && !only.split(',').includes(m.id)) continue;
    const { take, report: r } = rehearse(stage, about, data, m);
    const lifted = thumbs(person, about.bones, stage, take);
    take.turns.forEach((f, i) => f.push(...lifted[i]));
    take.turns.forEach((f, i) => {
      const at = (m.at + i) * wide, h = take.hips[i];
      for (const [k, v] of [h.x, h.y, h.z].entries()) { if (Math.abs(v) > 8.19) throw new Error(`${m.id} goes too far to store`); file[at + k] = Math.round(v * 4000); }
      // Neighbours keep the same sign, so the page can mix them.
      f.forEach((now, n) => { q.copy(now).normalize(); if (i && q.dot(take.turns[i - 1][n]) < 0) q.set(-q.x, -q.y, -q.z, -q.w); f[n] = q.clone(); });
      f.forEach((now, n) => { [now.x, now.y, now.z, now.w].forEach((v, k) => { file[at + 3 + n * 4 + k] = Math.round(v * 32767); }); });
    });
    lines.push(`${who.padEnd(5)} ${m.id.padEnd(10)} still inside ${(r.left * 100).toFixed(1)} cm   feet slide ${(r.slide * 100).toFixed(1)} cm   under in the air ${(r.under * 100).toFixed(1)} cm   ${r.air}`);
  }
  if (!only) writeFileSync(`${out}/${who}.moves`, Buffer.from(file.buffer));
  console.log(lines.join('\n'));
}
main();
