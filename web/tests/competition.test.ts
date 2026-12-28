import { describe, expect, it, vi } from 'vitest';
import { newMatch, nextTurn, scoreTurn, finished, EVENTS, type Match } from '../src/form/competition';
import { FormSession } from '../src/form/session';
import { DEMOS, filmOf } from '../src/arena/demos';
import { skillOf } from '../src/form/skills';
import type { Graded } from '../src/form/types';
import { J } from '../src/types';

const make = (id: string) => newMatch(id)!;
function mark(m: Match, value: number | null, error = 0): Graded {
  return { score: value, cue: null, checks: [], attempt: {
    skill: m.event.id, frames: [], moments: [], side: 'right',
    values: { [m.event.stat]: value, ...(m.event.error && { [m.event.error]: error }) },
  } };
}
const play = (m: Match, v: number, error = 0) => scoreTurn(m,[mark(m,v,error)]);

describe('one camera, two competitors', () => {
  it('waits for a measurement, ignores repeated actions and ends when one player wins twice', () => {
    const start = make('highjump');
    expect(newMatch('madeup')).toBeNull();
    for (const v of [null, -1, Infinity, NaN]) expect(scoreTurn(start,[mark(start,v)])).toBe(start);
    expect(nextTurn(start)).toBe(start);
    const a = play(start, 41, 2);
    expect(play(a, 60)).toBe(a);
    const b = play(nextTurn(a), 25, 2);
    expect(b).toMatchObject({ outcome: 0, points: [1,0] });
    const c = nextTurn(b);
    expect(c).toMatchObject({ player: 1, marks: [null,null], round: 2 });
    const final = play(nextTurn(play(c, 33)), 44);
    expect(finished(final)).toBe(true);
    expect(final.points).toEqual([2,0]);
    expect(nextTurn(final)).toBe(final);
    expect(start.points).toEqual([0,0]);
  });
  it('does not award a close jump when the estimate ranges overlap', () => {
    const m = play(nextTurn(play(make('broadjump'),188,5)),196,4);
    expect(m).toMatchObject({ outcome:'tie', points:[0,0] });
  });
  it('compares visible wrist speed, takes the best of three, and uses displayed precision for ties', () => {
    const m = make('throw');
    const p = scoreTurn(m,[6.2,7.01,5.4,19.6].map(n => mark(m,n)));
    expect(p.marks[0]).toMatchObject({index:1,value:7});
    expect(play(nextTurn(p),7.03).outcome).toBe('tie');
  });
  it.each(EVENTS.filter(e => e.id !== 'shot').map(e => e.id))('grades a %s clip without updating either player’s personal history', async id => {
    const save = vi.fn(), saveHeight = vi.fn(), best = { save:vi.fn(), load:vi.fn() };
    const frames = filmOf(DEMOS[id], 3, !/^(Face|Stand at an angle)/.test(skillOf(id)!.setup), 30);
    const s = new FormSession({ save, saveHeight, height:172, best, tools: {
      open: async () => { throw new Error(); }, read: async () => ({ frames, film:null }),
    } });
    const before = s.state.progress;
    s.compete(id);
    expect(s.state).toMatchObject({ phase:'lesson', skill:{id}, height:null });
    if (id === 'broadjump') s.setHeight(178);
    await s.clip(new File([], 'turn.mp4'));
    expect(s.state.phase).toBe('result');
    expect(s.state.match?.marks[0]?.value).toBeGreaterThan(0);
    s.passTurn();
    expect(s.state).toMatchObject({phase:'lesson',match:{player:1},height:null});
    if (id === 'broadjump') s.setHeight(165);
    await s.clip(new File([], 'turn.mp4'));
    expect(s.state.match?.marks[1]).not.toBeNull();
    s.back();
    expect(s.state).toMatchObject({phase:'home', height:172});
    expect(s.state.progress).toEqual(before);
    expect(save).not.toHaveBeenCalled();
    expect(saveHeight).not.toHaveBeenCalled();
    expect(best.save).not.toHaveBeenCalled();
  });
  it('does not infer throws from a hidden wrist', () => {
    const cropped = filmOf(DEMOS.throw,3,true).map(f=>({...f,hidden:[J.leftWrist,J.rightWrist]}));
    expect(skillOf('throw')!.find(cropped)).toHaveLength(0);
  });
});
