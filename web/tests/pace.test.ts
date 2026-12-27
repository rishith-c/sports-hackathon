import { describe, expect, it } from 'vitest';
import { Pace } from '../src/pace';
import { Chooser } from '../src/tracker-look';

/** Seconds of drawing at a steady rate. Gives how often the picture was changed. */
function draw(pace: Pace, seconds: number, fps: number, from = 1000) {
  let now = from;
  for (; now < from + seconds * 1000; now += 1000 / fps) if (pace.due(now)) pace.drew(now);
  return now;
}

describe('Pace', () => {
  it('leaves a fast computer alone, and draws every second picture of a 144 screen', () => {
    let changes = 0, drawn = 0;
    const pace = new Pace(() => 2, () => { changes++; });
    for (let i = 0; i < 1440; i++) { const now = 1000 + (i * 1000) / 144; if (pace.due(now)) { drawn++; pace.drew(now); } }
    expect(drawn).toBeGreaterThan(700);
    expect(drawn).toBeLessThan(740);
    expect(changes).toBe(0);
    expect(pace.ratio).toBe(2);
  });

  it('keeps all pictures of a 60 screen', () => {
    const pace = new Pace(() => 1, () => {});
    let drawn = 0;
    for (let i = 0; i < 600; i++) if (pace.due(1000 + (i * 1000) / 60)) drawn++;
    expect(drawn).toBe(600);
  });

  it('gets softer, then plainer, then smaller when it is too slow, and stops at half', () => {
    const steps: [number, boolean][] = [], pace: Pace = new Pace(() => 2, () => steps.push([pace.ratio, pace.plain]));
    draw(pace, 30, 12);
    const plainAt = steps.findIndex(([, plain]) => plain);
    expect(steps[plainAt][0]).toBe(1);
    expect(steps.slice(0, plainAt).every(([ratio]) => ratio >= 1)).toBe(true);
    expect(pace.ratio).toBe(0.5);
  });

  it('gives most of the time to the tracker when even that is too slow', () => {
    const pace = new Pace(() => 1, () => {});
    const end = draw(pace, 30, 12);
    expect(pace.calm).toBe(true);
    expect(pace.due(end + 100)).toBe(true);
    expect(pace.due(end + 140)).toBe(false);
    expect(pace.due(end + 165)).toBe(true);
  });

  it('does not change for a hitch of a second, wherever it falls', () => {
    for (let shift = 0; shift < 1; shift += 0.1) {
      let changes = 0;
      const pace = new Pace(() => 2, () => { changes++; });
      const hitch = draw(pace, 1, 8, draw(pace, 5 + shift, 60));
      draw(pace, 10, 60, hitch);
      expect(changes).toBe(0);
    }
  });

  it('gets sharp again after good seconds, but not after a rest that only looked slow', () => {
    const pace = new Pace(() => 2, () => {});
    const end = draw(pace, 5, 30);
    expect(pace.ratio).toBeLessThan(2);
    draw(pace, 60, 60, end);
    expect(pace.ratio).toBe(2);
    pace.rest();
    pace.drew(end + 100_000);
    expect(pace.ratio).toBe(2);
  });
});

describe('Chooser', () => {
  /** Reads pictures until nothing changes any more, with the time each way takes. */
  const settle = (ms: Record<string, number>, pictures = 600, hitch = (_: number) => 0) => {
    let way: { model: 'full' | 'lite'; delegate: 'GPU' | 'CPU' } = { model: 'full', delegate: 'GPU' };
    const chooser = new Chooser(way), changes: string[] = [];
    for (let i = 0; i < pictures; i++) { const next = chooser.timed(ms[`${way.model} ${way.delegate}`] + hitch(i), i * 33); if (next) { way = next; changes.push(`${way.model} ${way.delegate}`); } }
    return { way: `${way.model} ${way.delegate}`, changes };
  };

  it('stays on a fast graphics chip', () => expect(settle({ 'full GPU': 17 }).changes).toEqual([]));
  it('does not leave it for a slow start or a hitch of a second', () => {
    expect(settle({ 'full GPU': 17 }, 600, (i) => (i < 100 || (i > 300 && i < 330) ? 80 : 0)).changes).toEqual([]);
  });
  it('goes to the processor when the graphics chip is slow', () => expect(settle({ 'full GPU': 61, 'full CPU': 24, 'lite CPU': 18 })).toEqual({ way: 'full CPU', changes: ['full CPU'] }));
  it('takes the small model when only that is fast enough', () => expect(settle({ 'full GPU': 61, 'full CPU': 40, 'lite CPU': 20 }).way).toBe('lite CPU'));
  it('goes back to the fastest when none is fast enough, and then stays', () => expect(settle({ 'full GPU': 40, 'full CPU': 90, 'lite CPU': 60 }, 2000)).toEqual({ way: 'full GPU', changes: ['full CPU', 'lite CPU', 'full GPU'] }));
});
