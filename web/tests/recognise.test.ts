import { describe, expect, it } from 'vitest';
import data from './data/motions.json';
import { Session } from '../src/app';
import { MoveCounter, type Move, MOVES, recognise, Recogniser, rulesFor } from '../src/moves';
import type { PoseFrame } from '../src/types';

type Name = keyof typeof data.moves;
/** A recorded motion, played `times` times after each other, after a moment of standing still in its first position. */
function film(name: Name, times = 1, still = 0): PoseFrame[] {
  const rows = data.moves[name], step = rows[1][0] - rows[0][0], frames: PoseFrame[] = [];
  const put = (row: number[]) => {
    const joints = new Array<number>(99).fill(0);
    data.joints.forEach((j, i) => { for (let c = 0; c < 3; c++) joints[j * 3 + c] = row[1 + i * 3 + c] / 100; });
    frames.push({ t: 1000 + frames.length * step, joints, footHeight: 0 });
  };
  for (let i = 0; i < still; i++) put(rows[0]);
  for (let n = 0; n < times; n++) rows.forEach(put);
  return frames;
}
function lesson(move: Move, frames: PoseFrame[]) {
  const counter = new MoveCounter(move), looks = new Recogniser(move), said: string[] = [];
  let raw = 0, kept = 0;
  for (const f of frames) {
    const rep = counter.push(f), v = looks.push(f, rep);
    if (rep) raw++;
    if (v?.same) kept++; else if (v) said.push(v.say);
  }
  return { raw, kept, said };
}

describe('telling movements apart, on recorded people', () => {
  it('knows what somebody does without being told', () => {
    expect(recognise(film('jacks', 3))?.id).toBe('jumpingjack');
    expect(recognise(film('squat', 2))?.id).toBe('squat');
    expect(recognise(film('kneelift', 2))?.id).toBe('running');
  });
  it('counts real jumping jacks in their own lesson', () => {
    const { raw, kept } = lesson(MOVES.jumpingjack, film('jacks', 3));
    expect(kept).toBeGreaterThanOrEqual(6);
    expect(kept).toBe(raw);
  });
  it('counts real squats and knee lifts in theirs', () => {
    for (const [name, move] of [['squat', MOVES.squat], ['kneelift', MOVES.running]] as const) { const { raw, kept } = lesson(move, film(name, 2)); expect(kept, name).toBeGreaterThan(0); expect(kept, name).toBe(raw); }
  });
  it('does not take a side bend or a free throw for a jumping jack', () => {
    for (const name of ['sidebend', 'freethrow'] as const) { const { raw, kept } = lesson(MOVES.jumpingjack, film(name, 2)); expect(raw, name).toBeGreaterThan(0); expect(kept, name).toBe(0); }
  });
  it('names the jumping jack in every other lesson, and does not count it there', () => {
    for (const move of [MOVES.squat, MOVES.lateralraise, MOVES.bicepscurl, MOVES.throw, MOVES.shot, MOVES.running]) {
      const { kept, said } = lesson(move, film('jacks', 4));
      expect(kept, move.name).toBe(0);
      expect(said, move.name).toContain('That looks like a jumping jack');
    }
  });
});

describe('a lesson', () => {
  const start = (move: Move, frames: PoseFrame[]) => {
    const said: string[] = [], session = new Session({ save: () => true, onOther: (say) => said.push(say) });
    session.begins({ id: 'x', title: move.name, teaches: move.name, how: move.how.slice(0, 2), needs: 'camera', optional: false, xp: 10,
      spec: { title: move.name, why: 'x', goal: 'x', exercise: 'squat', move, sets: 1, repsPerSet: 30, restSeconds: 0, rules: rulesFor(move), airpods: 'ears' } } as Parameters<Session['begins']>[0]);
    for (const f of frames) session.frame(f);
    const s = session.state;
    if (!('reps' in s)) throw new Error(s.phase);
    return { reps: s.reps.length, other: s.other, said };
  };
  it('counts the jumping jacks of a jumping jack lesson and says nothing else', () => {
    const { reps, other, said } = start(MOVES.jumpingjack, film('jacks', 4, 20));
    expect(reps).toBeGreaterThanOrEqual(6);
    expect(other ?? null).toBeNull();
    expect(said).toEqual([]);
  });
  it('shows and says once that the player does something else', () => {
    const { reps, other, said } = start(MOVES.lateralraise, film('jacks', 4, 20));
    expect(reps).toBe(0);
    expect(other).toEqual({ say: 'That looks like a jumping jack', cue: 'Lift both arms out to the side' });
    expect(said.filter((s) => s === 'That looks like a jumping jack')).toHaveLength(1);
  });
});
