import { describe, expect, it } from 'vitest';
import { hasShot, shotOf } from '../src/arena/shooters';
import { playerDemo } from '../src/arena/styles';
import { PLAYERS, playerOf, playersFor } from '../src/form/players';
import { SKILLS, skillOf } from '../src/form/skills';
import { J } from '../src/types';

describe('the player library', () => {
  it('has players for shooting, dribbling and jumping, each once', () => {
    expect(new Set(PLAYERS.map((p) => p.id)).size).toBe(PLAYERS.length); expect(PLAYERS.length).toBeGreaterThanOrEqual(20);
    expect(playersFor('shot').length).toBeGreaterThanOrEqual(8);
    for (const s of SKILLS.filter((k) => k.group === 'Handles')) expect(playersFor(s.id).length, s.id).toBeGreaterThan(0);
    expect(playerOf('steph')?.name).toBe('Stephen Curry'); expect(playerOf('nobody')).toBeNull();
  });
  it.each(PLAYERS.map((p) => [p.name, p] as const))('%s only does movements that exist, and every fact has a page', (_n, p) => {
    for (const s of p.skills) { expect(skillOf(s), s).toBeTruthy(); expect(p.teaches).toContain(skillOf(s)!.group); expect(s === 'shot' ? hasShot(p.id) : !!playerDemo(p.id, s), `${p.id} ${s}`).toBe(true); }
    expect(p.facts.length).toBeGreaterThan(1);
    for (const f of p.facts) expect(f.source).toMatch(/^https:\/\//);
    expect(p.learn.length).toBeGreaterThanOrEqual(2); expect(p.basis.length).toBeGreaterThan(20);
    expect(p.look.number === '' || p.look.number === p.number).toBe(true);
    for (const c of [p.look.jersey, p.look.shorts, p.look.trim, p.look.skin, p.look.hair]) expect(c).toMatch(/^#[0-9a-f]{6}$/i);
  });
  it.each(playersFor('shot').map((p) => [p.name, p.id] as const))('%s dips, sets, lets go, and the ball goes in without a jump in the movement', (_n, id) => {
    const s = shotOf(id), order = s.moments.map((m) => m.label);
    expect(order.indexOf('Dip')).toBeLessThan(order.indexOf('Set')); expect(order.indexOf('Set')).toBeLessThan(order.indexOf('Release')); expect(order.indexOf('Release')).toBeLessThan(order.indexOf('Rim'));
    let last: number[] | null = null, low = Infinity, fastest = 0;
    for (let t = s.from; t < s.to; t += 1 / 240) {
      const { pose } = s.at(t); low = Math.min(low, pose.joints[29 * 3 + 1], pose.joints[31 * 3 + 1]);
      expect(pose.joints.every(Number.isFinite)).toBe(true);
      if (last) for (const j of [J.nose, J.leftHip, J.rightElbow, J.rightWrist, J.leftWrist, J.leftAnkle]) fastest = Math.max(fastest, Math.hypot(...[0, 1, 2].map((k) => pose.joints[j * 3 + k] - last![j * 3 + k])) * 240);
      last = pose.joints;
    }
    expect(low).toBeGreaterThan(-0.05); expect(fastest, 'metres a second').toBeLessThan(16);
    expect(s.at(s.moments.find((m) => m.label === 'Rim')!.t + 0.02).scored).not.toBeNull();
  });
  it('jumps as high and as far as the published numbers', () => {
    const rise = (id: string) => { const d = playerDemo(id, 'highjump')!, hip = (t: number) => d.pose(t).joints[J.leftHip * 3 + 1]; let top = 0; for (let t = 0; t < d.long; t += 0.005) top = Math.max(top, hip(t)); return top - hip(1.22); };
    expect(rise('lavine')).toBeCloseTo(1.05, 1); expect(rise('keon')).toBeCloseTo(1.22, 1);
    const far = playerDemo('jones', 'broadjump')!, a = far.pose(0).joints, b = far.pose(far.long).joints;
    expect(Math.min(b[29 * 3 + 2], b[30 * 3 + 2]) - Math.max(a[31 * 3 + 2], a[32 * 3 + 2])).toBeCloseTo(3.73, 1);
  });
});
