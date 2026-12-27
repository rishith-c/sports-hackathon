import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Arms, Body } from '../src/fight/body';
import { COATS } from '../src/fight/coats';
import { Bits, ORANGE } from '../src/fight/effects';
import { MadeUpFighter, SKILLS } from '../src/fight/madeup';
import { HIGH } from '../src/fight/platform';
import { build, FORE, SHIN, STANCE, THIGH, UPPER } from '../src/fight/poses';
import { dice, Fight } from '../src/fight/rules';
import { type Hit, PLATFORM } from '../src/fight/types';
import { J } from '../src/types';

const BONES = [[J.leftShoulder, J.leftElbow, UPPER], [J.rightShoulder, J.rightElbow, UPPER], [J.leftElbow, J.leftWrist, FORE], [J.rightElbow, J.rightWrist, FORE], [J.leftHip, J.leftKnee, THIGH], [J.rightHip, J.rightKnee, THIGH], [J.leftKnee, J.leftAnkle, SHIN], [J.rightKnee, J.rightAnkle, SHIN]] as const;

/** The points of the body that are drawn. Eyes and mouth are not. */
const DRAWN = Array.from({ length: 33 }, (_, i) => i).filter((i) => !(i > 0 && i < 7) && i !== 9 && i !== 10);

/** One whole made-up fight, drawn picture by picture without a screen. */
function draw(level: number, seed: number) {
  const fight = new Fight(level, seed), player = new MadeUpFighter(fight, SKILLS.regular, dice(seed)), stuff = new THREE.MeshBasicMaterial(), you = new Body('you', stuff), bot = new Body('bot', stuff), bits = new Bits(), camera = new THREE.PerspectiveCamera();
  you.foe = bot; bot.foe = you; you.group = new THREE.Group(); bot.group = new THREE.Group(); you.dress(ORANGE, COATS[level].colours); bot.dress(COATS[level].colours, ORANGE, COATS[level].size); you.reset(1); bot.reset(-1);
  const told = new Set<string>(), first = fight.picture(); let ends = 0, same = true;
  const worst = { bone: 0, floor: 0, reach: 0, hits: 0, near: 9, jump: 0, odd: 0 }, was = [new THREE.Vector3(), new THREE.Vector3()], acts = ['gone', 'gone']; let last = 0;
  fight.count();
  for (let i = 0, after = 0; i < 12000 && after < 90; i++) {
    if (fight.phase === 'over') after++;
    player.step(1000 / 60); fight.advance(1000 / 60);
    const s = fight.picture(), step = Math.max(0, s.t - last) / 1000, hits = s.events.flatMap((e): Hit[] => (e.k === 'hit' ? [e.hit] : [])); last = s.t;
    for (const e of s.events) { told.add(e.k); if (e.k === 'end' && s.winner && s.phase === 'over') ends++; }
    told.add(s.you.act); told.add(s.bot.act); same &&= s.you === first.you;
    for (const h of hits) (h.by === 'you' ? bot : you).hit(h);
    ([[you, s.you, s.bot], [bot, s.bot, s.you]] as const).forEach(([b, f, o], n) => {
      const p = b.update(f, o, s.t / 1000, step, 1 / 60, null);
      b.place(p, f, ({ joints: j }) => {
        if (j.some((v) => !Number.isFinite(v))) worst.odd++;
        for (const [a, c, long] of BONES) worst.bone = Math.max(worst.bone, Math.abs(Math.hypot(...[0, 1, 2].map((k) => j[a * 3 + k] - j[c * 3 + k])) - long));
      });
      b.follow(f, step, 1 / 60, bits, camera);
      if (f.act === 'gone' || Math.abs(b.spot.x) > PLATFORM / 2) { acts[n] = 'gone'; return; }
      b.place(p, f, ({ joints: j }) => { const v = new THREE.Vector3(); for (const q of DRAWN) { v.set(j[q * 3], j[q * 3 + 1], j[q * 3 + 2]); worst.floor = Math.min(worst.floor, b.group.localToWorld(v.clone()).y - HIGH); } });
      if (f.act !== 'back' && acts[n] !== 'gone') worst.jump = Math.max(worst.jump, b.middle.distanceTo(was[n]));
      was[n].copy(b.middle); acts[n] = f.act;
    });
    for (const h of hits) if (!h.blocked) { const by = h.by === 'you' ? you : bot, f = h.by === 'you' ? s.you : s.bot, fist = by.fists[by.fist(f)], head = by.foe.middle.clone().setY(HIGH + 1.4); worst.hits++; worst.reach = Math.max(worst.reach, Math.abs(fist.x - head.x)); }
    if (s.you.y < 0.05 && s.bot.y < 0.05 && s.you.act !== 'gone' && s.bot.act !== 'gone') worst.near = Math.min(worst.near, Math.abs(you.middle.x - bot.middle.x));
    bits.tick(1 / 60);
  }
  return { ...worst, told, ends, same, other: new Fight(level, seed).picture().you !== first.you };
}

describe('the bodies in a made-up fight', () => {
  const all = [0, 1, 2, 3, 4].map((level) => draw(level, level + 3)); console.table(all.map((w) => Object.fromEntries(Object.entries(w).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, +(v as number).toFixed(3)]))));
  it('are always whole: every number is one, and no bone grows or shrinks, not even in a turn', () => { for (const w of all) { expect(w.odd).toBe(0); expect(w.bone).toBeLessThan(0.05); } });
  it('are told everything the picture needs: the edge, the way back, and one end with a winner', () => {
    for (const w of all) { expect(w.ends).toBe(1); expect(w.same).toBe(true); expect(w.other).toBe(true); expect([...w.told]).toEqual(expect.arrayContaining(['won', 'end'])); }
    expect([...new Set(all.flatMap((w) => [...w.told]))]).toEqual(expect.arrayContaining(['edge', 'gone', 'back', 'fall', 'fly', 'guard']));
  });
  it('stay on the platform, and never jump from one place to another', () => { for (const w of all) { expect(w.floor).toBeGreaterThan(-0.03); expect(w.jump).toBeLessThan(1); } });
  it('reach the other with the fist that hits, and do not stand in each other', () => { for (const w of all) { expect(w.hits).toBeGreaterThan(5); expect(w.reach).toBeLessThan(0.7); expect(w.near).toBeGreaterThan(0.35); } });
});

describe('the real arms on the boxer', () => {
  type P = [number, number, number];
  /** Somebody who looks along `turn` (0 is into the camera). The hands are given from the shoulder: to his right, up, ahead. */
  const person = (turn: number, right: [P, P], left: [P, P]) => {
    const joints = new Array<number>(99).fill(0), c = Math.cos(turn), s = Math.sin(turn);
    const put = (i: number, [r, y, a]: P) => { joints[i * 3] = -r * c + a * s; joints[i * 3 + 1] = y; joints[i * 3 + 2] = r * s + a * c; };
    put(J.nose, [0, 1.57, 0.1]); put(J.leftEar, [-0.07, 1.6, 0]); put(J.rightEar, [0.07, 1.6, 0]);
    for (const [side, arm, S, E, W] of [[1, right, J.rightShoulder, J.rightElbow, J.rightWrist], [-1, left, J.leftShoulder, J.leftElbow, J.leftWrist]] as const) { const at: P = [side * 0.18, 1.4, 0]; put(S, at); put(E, at.map((v, i) => v + arm[0][i]) as P); put(W, at.map((v, i) => v + arm[1][i]) as P); }
    return { t: 0, joints, footHeight: 0 };
  };
  const ahead: [P, P] = [[0, 0, 0.28], [0, 0, 0.54]], up: [P, P] = [[0.02, 0.27, 0.02], [0.02, 0.53, 0.04]], guard: [P, P] = [[0.04, -0.26, 0.08], [-0.04, 0.02, 0.24]];
  const shown = (turn: number, right: [P, P], left: [P, P], flip: boolean) => {
    const arms = new Arms(), f = person(turn, right, left); for (let i = 0; i < 400; i++) arms.see(f, 1 / 60, true);
    const j = build(arms.on(STANCE, flip), flip), from = (a: number, b: number) => [0, 1, 2].map((k) => j[b * 3 + k] - j[a * 3 + k]); return { right: from(J.rightShoulder, J.rightWrist), left: from(J.leftShoulder, J.leftWrist) };
  };
  for (const flip of [false, true]) for (const turn of [0, 0.6, -1.2]) it(`shows the same hand, as far ahead and up, ${flip ? 'to the left' : 'to the right'}, for a player turned by ${turn}`, () => {
    const a = shown(turn, ahead, guard, flip), b = shown(turn, guard, up, flip);
    expect(a.right[0]).toBeGreaterThan(0.45); expect(Math.abs(a.right[1])).toBeLessThan(0.12); expect(a.left[0]).toBeLessThan(0.35);
    expect(b.left[1]).toBeGreaterThan(0.4); expect(b.right[1]).toBeLessThan(0.15);
  });
  it('forgets a broken picture, and does not follow a hand that nobody sees', () => {
    const arms = new Arms(), good = person(0, ahead, guard), broken = { ...good, joints: good.joints.map((v, i) => (i === J.rightWrist * 3 ? NaN : v)) };
    for (let i = 0; i < 5; i++) arms.see(broken, 1 / 60, true); for (let i = 0; i < 400; i++) arms.see(good, 1 / 60, true);
    expect(build(arms.on(STANCE, false)).every(Number.isFinite)).toBe(true);
    const blind = new Arms(), dark = { ...person(0, up, up), picture: Array.from({ length: 99 }, (_, i) => (i % 3 === 2 ? (([J.leftWrist, J.rightWrist] as number[]).includes((i - 2) / 3) ? 0 : 1) : 0.5)) };
    for (let i = 0; i < 400; i++) blind.see(dark, 1 / 60, true);
    expect(blind.on(STANCE, false)).toEqual(STANCE);
  });
});
