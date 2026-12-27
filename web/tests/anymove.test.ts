import { describe, expect, it } from 'vitest';
import { AnyWatcher, type AnyMove, nameMove } from '../src/anymove';
import { J, type PoseFrame } from '../src/types';
import { kickKeys, MOVES, play, SQUAT, UP, walk } from './anybody';

const watch = (frames: PoseFrame[], tall: number | null = 170) => { const w = new AnyWatcher(); w.heightCm = tall; const out: (AnyMove & { late: number })[] = []; for (const f of frames) for (const m of w.push(f)) out.push({ ...m, late: f.t - m.end }); return out; };
const names = (m: AnyMove[]) => m.map((x) => (x.side ? `${x.name} ${x.side}` : x.name));

describe('do anything', () => {
  it.each(Object.keys(MOVES))('names one %s, once', (name) => { expect(names(watch(MOVES[name]()))).toEqual([name]); });

  it('knows the name of a jump or a kick at once, and does not change it', () => {
    for (const [name, ended] of [['jump', 2.1], ['flying kick right', 2.05], ['flying kick left', 2.05], ['kick right', 1.85], ['kick left', 1.85]] as const) {
      const w = new AnyWatcher(); let first: { t: number; name: string } | null = null, said = '';
      for (const f of MOVES[name]()) { const got = w.push(f); if (w.early && !first) first = { t: f.t, name: names([w.early as AnyMove])[0] }; if (got.length) said = names(got)[0]; }
      expect([name, first?.name, said]).toEqual([name, name, name]); expect(first!.t - 1000 - ended * 1000).toBeLessThan(150);
    }
  });

  it('names them at other frame rates and with other trembling', () => {
    const wrong: string[] = [];
    for (const [name, make] of Object.entries(MOVES)) for (const drop of [2, 3]) { const got = names(watch(make().filter((_, i) => i % drop !== 1 || drop === 3))); if (got.join() !== name) wrong.push(`${name} with every ${drop}: ${got.join()}`); }
    expect(wrong).toEqual([]);
  });

  it('measures a turn, also all the way round', () => {
    const [quarter] = watch(MOVES['turn left']()), [half] = watch(MOVES['turn right']()), whole = watch(play([[1, {}], [2.4, { yaw: 360 }], [3.6, {}]]));
    expect(quarter.measured.turn?.value.to).toBe('left'); expect(Math.abs(quarter.measured.turn!.value.degrees - 90)).toBeLessThanOrEqual(5);
    expect(half.measured.turn?.value.to).toBe('right'); expect(Math.abs(half.measured.turn!.value.degrees - 180)).toBeLessThanOrEqual(10);
    expect(names(whole)).toEqual(['turn left']); expect(Math.abs(whole[0].measured.turn!.value.degrees - 360)).toBeLessThanOrEqual(10);
  });

  it('is not fooled when the tracker takes left for right while it sees the back', () => {
    const swapped = play([[1, {}], [2.4, { yaw: 360 }], [3.6, {}]]).map((f, i) => {
      const yaw = Math.atan2(-(f.joints[33 + 2] - f.joints[36 + 2]), f.joints[33] - f.joints[36]) * (180 / Math.PI);
      if (Math.abs(yaw) < 130 || i % 9 > 3) return f;
      const g = { ...f, joints: [...f.joints], picture: [...f.picture!] };
      for (let j = 11; j < 33; j += 2) for (const a of [g.joints, g.picture]) for (let k = 0; k < 3; k++) [a[j * 3 + k], a[j * 3 + 3 + k]] = [a[j * 3 + 3 + k], a[j * 3 + k]];
      return g;
    });
    const [m] = watch(swapped);
    expect(m.name).toBe('turn'); expect(Math.abs(m.measured.turn!.value.degrees - 360)).toBeLessThanOrEqual(15);
  });

  it('measures the air of a jump and a flying kick, and how high the foot was', () => {
    const [j] = watch(MOVES.jump()), [k] = watch(MOVES['flying kick right']());
    expect(j.measured.airMs!.value).toBeGreaterThan(440); expect(j.measured.airMs!.value).toBeLessThan(580); expect(j.measured.highestFoot?.value.level).toBe('floor');
    expect(k.measured.airMs).not.toBeNull(); expect(k.measured.highestFoot?.value).toMatchObject({ side: 'right' }); expect(['hip', 'shoulder', 'head']).toContain(k.measured.highestFoot!.value.level);
  });

  it('says nothing about someone who stands still for 20 seconds', () => {
    expect(watch(play([[20, {}]]))).toEqual([]);
    expect(watch(play([[20, {}]], 30, 3, (t, p) => { p.lean = 2 * Math.sin(t * 1.3); p.x = 0.02 * Math.sin(t * 0.9); p.armL.raise = 5 + 5 * Math.sin(t); }))).toEqual([]);
  });

  it('calls walking through the picture steps, with the way it went', () => {
    const got = watch(play([[0, { yaw: 90 }], [5, {}]], 30, 7, walk(1, 3.6, -1.3, 1.3)));
    expect(names(got)).toEqual(['step']); expect(Math.abs(got[0].measured.travelCm!.value - 260)).toBeLessThanOrEqual(30);
  });

  it('cuts two that follow at once into two', () => {
    const two = play([[1, {}], [1.9, SQUAT], [2.7, UP], ...kickKeys('legR', 2.95), [5, {}]]);
    expect(names(watch(two))).toEqual(['squat', 'kick right']);
    const kicks = play([...kickKeys('legR', 1), ...kickKeys('legL', 2.1), [4, {}]]);
    expect(names(watch(kicks))).toEqual(['kick right', 'kick left']);
  });

  it('waits for the end of a squat that is held', () => {
    expect(names(watch(play([[1, {}], [1.9, SQUAT], [2.9, {}], [3.8, UP], [5, {}]])))).toEqual(['squat']);
  });

  it('gives no centimetres without a height, and nothing for joints that were not seen', () => {
    const [j] = watch(MOVES['kick right'](), null);
    expect(j.measured.travelCm).toBeNull(); expect(j.measured.fastestFoot).toBeNull(); expect(j.measured.highestFoot?.from).toMatch(/ankle/);
    const hidden = MOVES.squat().map((f) => { const p = [...f.picture!]; for (const i of [J.leftWrist, J.rightWrist]) p[i * 3 + 2] = 0.1; return { ...f, picture: p }; });
    const [s] = watch(hidden);
    expect(s.name).toBe('squat'); expect(s.measured.highestHand).toBeNull(); expect(s.measured.handsOnFloorMs).toBeNull();
  });

  it('names nothing when only half of the body is in the picture, or nobody', () => {
    const near = MOVES.squat().map((f) => ({ ...f, picture: f.picture!.map((v, i) => (i % 3 === 1 ? v * 1.9 : v)) }));
    expect(watch(near)).toEqual([]);
    const w = new AnyWatcher(); expect(w.push(null, 1000)).toEqual([]); expect(w.state).toBe('nobody');
  });

  it('never makes a movement longer than six seconds, and is quick', () => {
    const w = new AnyWatcher(), all = play([[30, {}]], 30, 7, (t, p) => { p.armR.out = 60 + 40 * Math.sin(t * 5); p.armL.raise = 60 * Math.sin(t * 4); });
    let most = 0;
    for (const f of all) for (const m of w.push(f)) most = Math.max(most, m.end - m.start);
    expect(most).toBeGreaterThan(1000); expect(most).toBeLessThanOrEqual(6100);
    const piece = MOVES['flying kick right'](), t0 = performance.now();
    for (let i = 0; i < 20; i++) nameMove(piece, 170);
    expect((performance.now() - t0) / 20).toBeLessThan(60);
  });
});
