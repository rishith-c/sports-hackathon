import { describe, expect, it } from 'vitest';
import { advice, ASTRA_MS, sureCue } from '../src/advice';
import type { AutoState } from '../src/auto';
import type { JumpClip, Rule } from '../src/contract';

const rules: Rule[] = [
  { metric: 'armSwing', is: 'atLeast', value: 45, cue: 'Swing your arms further back', points: 30 },
  { metric: 'takeoffAngle', is: 'atMost', value: 42, cue: 'More forward, less up', points: 30 },
  { metric: 'landAngle', is: 'atMost', value: 115, cue: 'Land softer', points: 40 },
];
const jump = (rep: object, more = {}) => ({ land: 1000, rep, ...more }) as unknown as JumpClip;
const astra = (over: Partial<AutoState>): AutoState => ({ on: true, asked: true, k: 'looking', fix: null, note: null, text: null, clip: null, uncounted: false, ...over });

describe('the one line after a jump', () => {
  it('never coaches from the arm swing, or from a miss the measurement can be off by', () => {
    expect(sureCue({ rules }, jump({ armSwing: 0, takeoffAngle: 41, landAngle: 90 }))).toBeNull();
    expect(sureCue({ rules }, jump({ armSwing: 0, takeoffAngle: 48.4, landAngle: 118 }))).toBeNull();
    expect(sureCue({ rules }, jump({ armSwing: null, takeoffAngle: 59.6, landAngle: 71 }))).toBe('More forward, less up');
  });

  it('says that Astra looks, then what Astra says, and our own line only after 12 seconds or without Astra', () => {
    const clip = jump({ armSwing: 0, takeoffAngle: 60, landAngle: 90 }), own = 'More forward, less up';
    expect(advice({ rules }, clip, astra({ clip }), 1200)).toEqual({ waits: true, fix: 'Got it. Walk back, I’m looking at it.' });
    // Astra still has the jump before.
    expect(advice({ rules }, clip, astra({ k: 'note', fix: 'Old words', clip: jump({}) }), 1200).waits).toBe(true);
    expect(advice({ rules }, clip, astra({ k: 'fix', fix: 'Throw your arms at the wall', clip }), 6000)).toEqual({ waits: false, fix: 'Throw your arms at the wall' });
    expect(advice({ rules }, clip, astra({ clip }), 1000 + ASTRA_MS)).toEqual({ waits: false, fix: own });
    // A late answer still comes through.
    expect(advice({ rules }, clip, astra({ k: 'note', fix: 'Throw your arms at the wall', clip }), 20_000).fix).toBe('Throw your arms at the wall');
    expect(advice({ rules }, clip, astra({ k: 'no', clip }), 1200)).toEqual({ waits: false, fix: own });
    for (const off of [null, astra({ on: false }), astra({ on: null })]) expect(advice({ rules }, clip, off, 1200)).toEqual({ waits: false, fix: own });
    expect(advice({ rules }, jump(clip.rep, { madeUp: true }), astra({}), 1200)).toEqual({ waits: false, fix: own });
  });

  it('says only that it has the jump when there is nothing sure to say', () => {
    expect(advice({ rules }, jump({ armSwing: 0 }), null, 1200)).toEqual({ waits: false, fix: 'Got it. Walk back.' });
  });
});
