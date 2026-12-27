import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Body } from '../src/fight/body';
import { COATS } from '../src/fight/coats';
import { Bits, ORANGE } from '../src/fight/effects';
import { MadeUpFighter, SKILLS } from '../src/fight/madeup';
import { HIGH } from '../src/fight/platform';
import { FORE, SHIN, THIGH, UPPER } from '../src/fight/poses';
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
  const worst = { bone: 0, floor: 0, reach: 0, hits: 0, near: 9, jump: 0, odd: 0 }, was = [new THREE.Vector3(), new THREE.Vector3()], acts = ['gone', 'gone']; let last = 0;
  fight.count();
  for (let i = 0; i < 12000 && fight.phase !== 'over'; i++) {
    player.step(1000 / 60); fight.advance(1000 / 60);
    const s = fight.picture(), step = Math.max(0, s.t - last) / 1000, hits = s.events.flatMap((e): Hit[] => (e.k === 'hit' ? [e.hit] : [])); last = s.t;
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
  return worst;
}

describe('the bodies in a made-up fight', () => {
  const all = [0, 1, 2, 3, 4].map((level) => draw(level, level + 3)); console.table(all.map((w) => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, +v.toFixed(3)]))));
  it('are always whole: every number is one, and no bone grows or shrinks, not even in a turn', () => { for (const w of all) { expect(w.odd).toBe(0); expect(w.bone).toBeLessThan(0.05); } });
  it('stay on the platform, and never jump from one place to another', () => { for (const w of all) { expect(w.floor).toBeGreaterThan(-0.03); expect(w.jump).toBeLessThan(0.45); } });
  it('reach the other with the fist that hits, and do not stand in each other', () => { for (const w of all) { expect(w.hits).toBeGreaterThan(5); expect(w.reach).toBeLessThan(0.5); expect(w.near).toBeGreaterThan(0.35); } });
});
