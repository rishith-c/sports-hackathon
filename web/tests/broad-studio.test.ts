import { describe, expect, it } from 'vitest';
import { Athlete } from '../../mobile/src/flow/athlete';
import { fullCheck } from '../src/form/courses';
import { findJumps } from '../src/form/find';
import { gradeSet } from '../src/form/grade';
import { skillOf } from '../src/form/skills';
import { JumpWatcher } from '../src/jump';
import { J } from '../src/types';
import { dice } from './flow-noise';
import { randomPlan } from './jump.study';
import { webFilm } from './web-camera';

const height = 178;
const skill = skillOf('broadjump')!;
const checks = fullCheck(skill).stats;

// Run a simulated body through the real floor tracker and jump watcher.
function jump(fps = 30) {
  const d = dice(100);
  const body = new Athlete('broadjump', 0).to(null, 2200).jump(randomPlan('broadjump', d)).to(null, 1200);
  const frames = webFilm(body, body.end, { fps, jitter: 0.03, drop: 0.05, strict: true }, d);
  const sensor = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: height });
  sensor.begin(frames[0].t - 1);
  const clip = frames.map(f => sensor.push(f)).find(c => c)!;
  return { frames, clip };
}

describe('broad jump in Form Studio', () => {
  it.each([30, 60])('keeps both estimates with the error margins from the watcher at %i fps', fps => {
    const { frames, clip } = jump(fps);
    const [a] = findJumps(frames, 'broadjump', { height });
    expect(clip.distanceErrorCm).toBeGreaterThan(0);
    expect(a.values.distance).toBeGreaterThan(20);
    expect(a.values).toMatchObject({
      distance: clip.rep.distanceCm, distanceErrorCm: clip.distanceErrorCm,
      height: clip.rep.heightCm, heightError: clip.heightError,
    });
    expect(a.moments.map(m => m.label)).toEqual(['Dip', 'Take-off', 'Top', 'Landing']);
    const g = gradeSet([a], checks, skill.stats);
    expect(g.rows.filter(r => r.stat.unit === 'cm')).toHaveLength(4);
    for (const row of g.rows.filter(r => r.stat.unit === 'cm')) {
      expect(row.stat.points).toBe(0);
      expect(row.stat.label).toMatch(/est\.|±/);
      expect(row.you).toBe(a.values[row.stat.id]);
    }
  });

  it('does not invent a distance without the player’s height', () => {
    const { frames } = jump();
    const [a] = findJumps(frames, 'broadjump');
    expect(a.values).toMatchObject({ distance: null, distanceErrorCm: null });
    expect(a.values.heightError).toBeGreaterThan(0);
  });

  it.each(['toe', 'heel'])('withholds flight estimates from a cropped %s while preserving visible checks', part => {
    const { frames, clip } = jump();
    const at = part === 'toe' ? clip.takeoff : clip.land;
    const hidden = [part === 'toe' ? J.leftFoot : J.rightHeel];
    const [a] = findJumps(frames.map(f => Math.abs(f.t - at) < 90 ? { ...f, hidden } : f), 'broadjump', { height });
    expect(a.values).toMatchObject({ distance: null, distanceErrorCm: null, height: null, heightError: null });
    expect(a.values.dip).toBe(clip.rep.lowAngle);
    expect(a.moments.map(m => m.label)).not.toContain(part === 'toe' ? 'Take-off' : 'Landing');
    if (part === 'heel') expect(a.values.landing).toBeNull();
  });

  it('does not praise a landing it missed or give a form grade for one visible arm check alone', () => {
    const [a] = findJumps(jump().frames, 'broadjump', { height });
    const landing = checks.find(s => s.id === 'landing')!;
    const visible = { ...a, values: { landing: 100, arms: 55 } };
    const cropped = { ...a, values: { landing: null, arms: 55 } };
    expect(gradeSet([visible, visible, cropped], [landing], skill.stats).good).toBeNull();
    expect(gradeSet([cropped], checks, skill.stats)).toMatchObject({ score: null, good: null, fix: null });
  });
});
