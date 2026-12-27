import { describe, it, expect, vi } from 'vitest';
import { Readings } from '../src/app/readings';
import type { Active } from '../src/app/types';
import type { AstraNote } from '../src/coach';
import type { JumpClip, Rep } from '../src/contract';
import { BROAD_GAME, FAKE_JUMPS, FAKE_REPS, SAMPLE_NOTE } from '../src/fixtures';
import { lessonById, newProgress } from '../src/learn';
import { MOVES } from '../src/moves';
import { readingFacts } from '../src/ui/readings';

const record = (reps: Rep[], lastJump: JumpClip | null = null): Active => ({
  phase: 'playing', game: { set: 1, phase: 'playing', score: 0, rep: reps.length, form: 1, streak: 0, last: reps.at(-1) ?? null, cue: null },
  source: 'lesson', lesson: lastJump ? { ...lessonById('pushup-line')!, id: 'broad-1', title: BROAD_GAME.title, spec: BROAD_GAME } : lessonById('pushup-line')!,
  saved: false, move: lastJump ? null : MOVES.pushup, reps, lastJump, progress: newProgress(), message: null, paused: false, heldMs: 0,
});
const jump = (n = 1): JumpClip => ({
  exercise: 'broadjump', rep: { ...FAKE_JUMPS[n - 1], distanceCm: 150 + n }, video: 'private-film', frames: [{ t: 0, joints: [1, 2, 3], footHeight: 0 }],
  heightError: 4, distanceErrorCm: 8, takeoff: n * 9000 + 880, top: n * 9000 + 1110, land: n * 9000 + 1480,
});
const waiting = { note: null, clip: null, uncounted: false };
const note: AstraNote = { ...SAMPLE_NOTE, better: 'first', drill: 'Two jumps', say: 'Push off' };
function memory(raw: string | null = null) {
  return { getItem: () => raw, setItem: vi.fn((_key: string, text: string) => { raw = text; }) };
}

describe('private reading history', () => {
  it('links a later Astra note to its original jump across redraws and reloads', () => {
    const store = memory(), log = new Readings(store), a = jump(), b = jump(2);
    log.observe(record([a.rep], a), waiting, false);
    const next = record([a.rep, b.rep], b);
    log.observe(next, waiting, false);
    log.observe(next, { ...waiting, clip: a, note }, false);
    log.observe({ ...next, reps: [...next.reps] }, { ...waiting, clip: a, note }, false);
    expect(log.rows).toHaveLength(2);
    expect(store.setItem).not.toHaveBeenCalled();
    expect(log.flush()).toBe(true);
    expect(store.setItem).toHaveBeenCalledTimes(1);
    expect(store.getItem()).not.toMatch(/video|frames|joints|private-film/);
    const reload = new Readings(store);
    expect(reload.rows[0]).toMatchObject({ at: expect.any(String), lesson: 'broad-1', exercise: 'broadjump', rep: { distanceCm: 151 }, jump: { distanceErrorCm: 8 }, astra: { cue: note.cue } });
    expect(reload.rows[1].astra).toBeNull();
    expect(readingFacts(reload.rows[0])).toContainEqual(['Distance', '151 cm ± 8 cm']);
    expect(readingFacts(reload.rows[0])).toContainEqual(['Time in the air', '0.56 s']);
    reload.observe(next, { ...waiting, clip: b, note, uncounted: true }, false);
    expect(reload.rows).toHaveLength(2);
    expect(reload.rows[1].astra).toBeNull();
  });

  it('keeps the first correction with the first push-up even after the set verdict arrives', () => {
    const store = memory(), log = new Readings(store), state = record(FAKE_REPS.slice(0, 2));
    log.observe(state, { ...waiting, note, firstRepN: 1 }, false);
    expect(log.rows[0].astra?.fix).toBe(note.fix);
    expect(log.rows[1].astra).toBeNull();
    const verdict = { n: 1, real: true, clean: false, reason: 'Short' };
    log.observe(state, { ...waiting, note: { ...note, fix: 'Lower', reps: [verdict] } }, false);
    log.flush();
    expect(new Readings(store).rows[0]).toMatchObject({ firstAstra: { fix: note.fix }, astra: { fix: 'Lower', verdict } });
  });

  it('leaves out practice and made-up attempts, including standalone clips', () => {
    const store = memory(), log = new Readings(store), clip = { ...jump(), madeUp: true };
    log.observe(record(FAKE_REPS), waiting, true);
    log.observe({ ...record(FAKE_REPS), madeUp: true }, waiting, false);
    log.observe(record([clip.rep], clip), waiting, false);
    log.flush();
    expect(log.rows).toEqual([]);
    expect(store.setItem).not.toHaveBeenCalled();
  });

  it('preserves null readings and maps individual set verdicts by rep number', () => {
    const store = memory(), log = new Readings(store);
    const one = { ...FAKE_REPS[0], lowAngle: null, flaw: 'Half way down', front: { depth: 0.5, left: null, right: 0.48, flare: 20, sag: null }, picture: 'private' };
    const active = record([one, FAKE_REPS[1], FAKE_REPS[2]]);
    const reps = [{ n: 2, clean: true, real: true, reason: '' }, { n: 1, clean: false, real: true, reason: 'Short' }];
    log.observe(active, { ...waiting, note: { ...note, reps } }, false);
    log.flush();
    expect(store.getItem()).not.toContain('picture');
    const rows = new Readings(store).rows;
    expect(rows[0]).toMatchObject({ rep: { lowAngle: null, flaw: 'Half way down', front: { depth: 0.5, left: null } }, astra: { verdict: reps[1] } });
    expect(rows[1].astra?.verdict).toEqual(reps[0]);
    expect(rows[2].astra).toBeNull();
  });

  it('records the actual move name instead of the temporary exercise family', () => {
    const log = new Readings(memory());
    log.observe({ ...record(FAKE_REPS), move: MOVES.plank }, waiting, false);
    expect(log.rows[0]).toMatchObject({ move: MOVES.plank.name, exercise: 'plank' });
    log.flush();
  });

  it('bounds the history and recovers from malformed or unavailable storage', () => {
    const store = memory('{broken'), log = new Readings(store);
    expect(log.rows).toEqual([]);
    const reps = Array.from({ length: 310 }, (_, i) => ({ ...FAKE_REPS[0], n: i + 1 }));
    log.observe(record(reps), waiting, false);
    store.setItem.mockImplementationOnce(() => { throw new Error('quota'); });
    expect(log.flush()).toBe(false);
    expect(log.failed).toBe(true);
    expect(log.rows).toHaveLength(300);
    expect(log.flush()).toBe(true);
    expect(new Readings(store).rows[0].rep.n).toBe(11);
  });
});
