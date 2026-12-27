import { describe, expect, it } from 'vitest';
import { savedPath } from '../src/goal';
import { LESSONS, newProgress, type Progress } from '../src/learn';
import { SPORTS } from '../src/sports';
import { sportsView } from '../src/ui/sports';

const lessons = [...savedPath('jump further').lessons, ...LESSONS, ...SPORTS.flatMap((u) => u.lessons)];
const done = (...ids: string[]): Progress => ({ ...newProgress(), lessons: Object.fromEntries(ids.map((id) => [id, { stars: 2, best: 0.8, xp: 20, times: 1, lastDay: '2026-12-27' }])) }) as Progress;
const row = (p: Progress, id: string, all = lessons) => sportsView({ progress: p, lessons: all }).find((r) => r.id === id)!;

describe('the list of sports', () => {
  it('has the active sports in order, each with what it trains, and the three with a ball only when they can be opened', () => {
    const all = sportsView({ progress: newProgress(), lessons }), more = sportsView({ progress: newProgress(), lessons }, { ball: true, study: true, any: true });
    expect(all.map((r) => r.name)).toEqual(['Jump', 'Push-ups', 'Squats', 'Boxing', 'Follow the coach', 'Form studio']);
    expect(more.filter(r => ['shot', 'pound', 'throw'].includes(r.id)).map(r => r.name)).toEqual(['Shooting', 'Dribbling', 'Throwing']);
    for (const r of more) { expect(r.trains).toMatch(/^[A-Z].+[a-zA-Z]$/); expect(r.trains.length).toBeLessThan(52); }
  });

  it('puts the film study and any movement first, without a count, and each only when it can be opened', () => {
    const names = (has: Parameters<typeof sportsView>[1]) => sportsView({ progress: newProgress(), lessons }, has).map((r) => r.name), plain = names({});
    expect(names({ study: true })).toEqual(['Film study', ...plain]); expect(names({ any: true })).toEqual(['Do anything', ...plain]);
    expect(names({ study: true, any: true })).toEqual(['Film study', 'Do anything', ...plain]);
    expect(sportsView({ progress: newProgress(), lessons }, { study: true, any: true }).slice(0, 2)).toMatchObject([{ id: 'study', count: '' }, { id: 'any', trains: 'Any move you like: it gets a name and its numbers', count: '' }]);
  });

  it('has the match with the bot only at boxing, and only when it can be opened', () => {
    const at = (has: Parameters<typeof sportsView>[1]) => sportsView({ progress: newProgress(), lessons }, has).filter((r) => r.fight).map((r) => r.id);
    expect(at({ ball: true, study: true, any: true, fight: true })).toEqual(['boxing']); expect(at({ ball: true, study: true, any: true })).toEqual([]);
  });

  it('counts only the lessons of that sport, once each and without the optional one', () => {
    const boxing = SPORTS.find(u => u.id === 'boxing')!.lessons.map(l => l.id);
    expect(SPORTS.some(u => u.id === 'pickleball' || u.lessons.some(l => l.spec.exercise === 'dink'))).toBe(false);
    const legacy = done('pickleball-soft');
    expect(sportsView({ progress: legacy, lessons }, { ball: true, study: true, any: true }).map(r => r.id)).not.toContain('pickleball');
    expect(row(legacy, 'boxing').count).toBe(`0 of ${boxing.length} lessons`);
    expect(row(done(boxing[0]), 'boxing').count).toBe(`1 of ${boxing.length} lessons`);
    expect(row(done(...boxing), 'boxing').count).toBe(`${boxing.length} of ${boxing.length} lessons`);
    const squats = LESSONS.filter((l) => l.spec.exercise === 'squat' && !l.optional).length;
    expect(row(newProgress(), 'squats', [...lessons, ...LESSONS]).count).toBe(`0 of ${squats} lessons`);
    expect(row(done('squat-steady'), 'squats').count).toBe(`0 of ${squats} lessons`);
  });

  it('shows no count where there are no lessons', () => {
    expect(row(newProgress(), 'coach')).toMatchObject({ count: '' });
    expect(row(newProgress(), 'form').count).toBe('');
    expect(row(newProgress(), 'jump', []).count).toBe('');
  });
});
