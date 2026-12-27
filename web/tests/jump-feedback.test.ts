import { describe, expect, it } from 'vitest';
import { jumpFeedback } from '../src/app/jump-feedback';
import type { JumpClip, Rep, Rule } from '../src/contract';
import { FAKE_JUMPS } from '../src/fixtures';

const angle: Rule = { metric: 'takeoffAngle', is: 'atMost', value: 42, points: 50, cue: 'More forward, less up' };
const landing: Rule = { metric: 'landAngle', is: 'atMost', value: 115, points: 50, cue: 'Softer' };
const jump = (rep: Partial<Rep> = {}, options: Partial<JumpClip> = {}): JumpClip => ({
  exercise: 'broadjump', takeoff: 9900, top: 10100, land: 10457, video: null, frames: [],
  heightError: 5, distanceErrorCm: 6.4, ...options,
  rep: { ...FAKE_JUMPS[0], distanceCm: 182.6, takeoffAngle: 59.6, landAngle: 93, ...rep },
});

describe('first-jump feedback', () => {
  it('gives a specific push cue, the measured reason and one positive even on the first try', () => {
    const f = jumpFeedback(jump(), [angle, landing]);
    expect(f.distance).toBe('183 cm ± 7 cm');
    expect(f.good).toMatch(/landing.*93°/);
    expect(f.cue).toBe('Drive your hips forward as you push off.');
    expect(f.why).toMatch(/59.6°.*42° or less/);
  });
  it('respects rule order, supporting opposite targets and identical cue text', () => {
    const low: Rule = { ...angle, is: 'atLeast', value: 29 };
    const shot = jump({ takeoffAngle: 13, landAngle: 148 });
    const f = jumpFeedback(shot, [angle, low, landing]);
    expect(f.cue).toContain('Push up');
    expect(f.why).toContain('29° or more');
    expect(f.good).toBeNull();
    expect(jumpFeedback(shot, [landing, low]).cue).toContain('knees bend');
  });
  it('does not correct a miss that falls within the error margin or an unreliable arm reading', () => {
    const arm: Rule = { ...angle, metric: 'armSwing', is: 'atLeast', value: 45 };
    const f = jumpFeedback(jump({ takeoffAngle: 51, armSwing: 0 }), [arm, angle]);
    expect(f.why).toContain('within camera error');
    expect(f.cue).toContain('Repeat');
    expect(f.good).toBeNull();
  });
  it('never uses jump height as a broad jump distance or invents a readable joint', () => {
    const f = jumpFeedback(jump({ distanceCm: null, takeoffAngle: null, landAngle: NaN }), [angle, landing]);
    expect(f.distance).toBe('Distance not seen');
    expect(f.good).toBeNull();
    expect(f.cue).toContain('feet in view');
    expect(f.why).not.toMatch(/\d|NaN/);
  });
  it('asks for a visible landing after a crop and a still landing after a step', () => {
    const crop = jumpFeedback(jump({}, { cut: true }), [angle, landing]);
    expect(crop.distance).toBe('Distance not seen');
    expect(crop.good).toBeNull();
    expect(crop.why).toContain('outside');
    expect(jumpFeedback(jump({}, { stepped: true }), [landing]).cue).toContain('Hold');
  });
  it('uses the height and its own uncertainty for vertical jumps', () => {
    const f = jumpFeedback(jump({ lowAngle: 130 }, { exercise: 'highjump' }), [angle, { ...angle, metric: 'lowAngle', value: 105 }]);
    expect(f.distance).toBe('38 cm ± 5 cm');
    expect(f.cue).toContain('Bend your knees');
    expect(f.why).toMatch(/130°.*105°/);
    expect(jumpFeedback(jump({}, { distanceErrorCm: null }), []).distance).toBe('183 cm');
  });
});
