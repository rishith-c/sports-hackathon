import { afterEach, describe, expect, it, vi } from 'vitest';
import { FormSession, type Camera } from '../src/form/session';
import { skillOf } from '../src/form/skills';
import { sampleMove } from '../src/screens/sample';
import { J, type PoseFrame } from '../src/types';

// Travel partway along the same side-on demonstration. The elbow bends from
// about 155° to 112° on a shallow attempt, and to about 90° on a clean one.
function pushup(start: number, depth: 'shallow' | 'clean' | 'tremor', duration = 2400) {
  const travel = { shallow: 430, clean: 620, tremor: 100 }[depth];
  return Array.from({ length: (duration + 400) / 40 }, (_, i) => {
    const ms = i * 40, phase = Math.min(1, ms / duration);
    const frame = sampleMove('pushup', travel * (1 - Math.cos(2 * Math.PI * phase)) / 2);
    return { ...frame, t: start + ms };
  });
}

async function recording() {
  vi.useFakeTimers();
  const frames: PoseFrame[] = [];
  let send!: (f: PoseFrame | null) => void;
  const camera: Camera = {
    video: {} as HTMLVideoElement, onFrame(tell) { send = tell; },
    record() { frames.length = 0; }, close() {},
    async stop() { return { frames, film: null }; },
  };
  const session = new FormSession({
    skill: 'pushup', save: () => true,
    tools: { open: async () => camera, read: async () => { throw new Error('Not a clip'); } },
  });
  session.check(false);
  await session.openCamera();
  session.record();
  vi.advanceTimersByTime(3000);
  const feed = (batch: PoseFrame[]) => {
    for (const f of batch) {
      frames.push(f);
      send(f);
      vi.advanceTimersByTime(40);
    }
  };
  return { session, feed, send };
}

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('live push-up corrections', () => {
  it('counts a shallow attempt, then clears its cue on a clean rep and grades both', async () => {
    const { session, feed } = await recording();
    const cue = skillOf('pushup')!.stats.find(s => s.id === 'range')!.high!.cue;
    feed(pushup(0, 'shallow'));
    expect(session.state).toMatchObject({ phase: 'record', found: 1, clean: 0, correction: cue });
    feed(pushup(2800, 'clean'));
    expect(session.state).toMatchObject({ phase: 'record', found: 2, clean: 1, correction: null });
    await session.stop();
    expect(session.state).toMatchObject({ phase: 'result', clean: 1, corrections: [cue, null], attempts: [{ cue }, { cue: null }], fix: { cue } });
  });

  it.each([15, 30, 60])('coaches a shorter bend at %i fps only after a return', async fps => {
    const { session, feed } = await recording();
    const frames = Array.from({ length: fps * 3 }, (_, i) => {
      const t = 1000 * i / fps, phase = Math.min(1, t / 2400);
      return { ...sampleMove('pushup', 300 * (1 - Math.cos(2 * Math.PI * phase)) / 2), t };
    });
    feed(frames.filter(f => f.t < 1300));
    expect(session.state).toMatchObject({ found: 0 });
    feed(frames.filter(f => f.t >= 1300));
    expect(session.state).toMatchObject({ found: 1, clean: 0, correction: 'Go lower' });
    await session.stop();
    expect(session.state).toMatchObject({ clean: 0, corrections: ['Go lower'] });
  });

  it('does not manufacture an attempt or a cue from tremor or a missing turn', async () => {
    const { session, feed, send } = await recording();
    feed(pushup(0, 'tremor'));
    const incomplete = pushup(2800, 'clean');
    feed(incomplete.slice(0, 23));
    send(null);
    vi.advanceTimersByTime(800);
    feed(incomplete.slice(43));
    expect(session.state).toMatchObject({ phase: 'record', found: 0 });
    if (session.state.phase === 'record') expect(session.state.correction).toBeFalsy();
    await session.stop();
    expect(session.state).toMatchObject({ phase: 'result', attempts: [], score: null, fix: null });
  });

  it('does not coach an imaginary elbow bend when both wrists are out of frame', async () => {
    const { session, feed } = await recording();
    const frames = pushup(0, 'shallow').map(f => ({ ...f, hidden: [J.leftWrist, J.rightWrist] }));
    feed(frames);
    expect(session.state).toMatchObject({ phase: 'record', found: 0, clean: 0, correction: null });
    await session.stop();
    expect(session.state).toMatchObject({ phase: 'result', attempts: [], corrections: [], score: null });
  });

  it('still counts a measured push-up when one arm is hidden', async () => {
    const { session, feed } = await recording();
    feed(pushup(0, 'shallow').map(f => ({ ...f, hidden: [J.rightElbow] })));
    expect(session.state).toMatchObject({ phase: 'record', found: 1, clean: 0 });
    await session.stop();
    expect(session.state).toMatchObject({ phase: 'result', clean: 0, corrections: [expect.any(String)] });
  });

  it('keeps a rep with cropped ankles separate from both misses and clean reps', async () => {
    const { session, feed } = await recording();
    feed(pushup(0, 'clean').map(f => ({ ...f, hidden: [J.leftAnkle, J.rightAnkle] })));
    expect(session.state).toMatchObject({ found: 1, clean: 0, unverified: 1, correction: null });
    await session.stop();
    expect(session.state).toMatchObject({ clean: 0, unverified: 1, corrections: [null] });
  });

  it('ignores callbacks from the previous camera during a retake', async () => {
    const { session, send } = await recording();
    session.again();
    await session.openCamera();
    session.record();
    vi.advanceTimersByTime(3000);
    for (const f of pushup(0, 'shallow')) send(f);
    expect(session.state).toMatchObject({ phase: 'record', inView: false, found: 0 });
  });

  it.each(['first', 'last'])('keeps a quick shallow %s push-up in a set of four', async edge => {
    const { session, feed } = await recording();
    let t = 0;
    for (let n = 0; n < 4; n++) {
      const quick = n === (edge === 'first' ? 0 : 3);
      const frames = pushup(t, quick ? 'shallow' : 'clean', quick ? 1000 : 2400);
      feed(frames);
      t += frames.length * 40;
    }
    expect(session.state).toMatchObject({ phase: 'record', found: 4, clean: 3 });
    await session.stop();
    const result = session.state;
    if (result.phase !== 'result') throw new Error(result.phase);
    expect(result.attempts).toHaveLength(4);
    expect(result.clean).toBe(3);
    expect(result.attempts[edge === 'first' ? 0 : 3].cue).toBeTruthy();
  });
});

describe('front view in the form studio', () => {
  it('counts a mixed set from the laptop without claiming to see the hips', async () => {
    const { filmed, set } = await import('./front-body');
    const { at, ms } = set([{}, {depth: .45}, {}, {depth: .55}, {}, {}, {depth: .45}, {}]);
    const { session, feed } = await recording();
    feed(filmed(at, ms, { fps: 25 }).flatMap(({f}) => f ? [f] : []));
    expect(session.state).toMatchObject({ phase: 'record', found: 8, clean: 5 });
    await session.stop();
    const s = session.state;
    if (s.phase !== 'result') throw new Error(s.phase);
    expect(s.attempts).toHaveLength(8);
    expect(s.clean).toBe(5);
    expect(s.corrections?.filter(Boolean)).toEqual(['Go lower', 'Go lower', 'Go lower']);
    for (const rep of s.attempts) {
      expect(rep.attempt.values.line).toBeNull();
      expect(rep.attempt.values.range).toBeNull();
    }
  });
});
