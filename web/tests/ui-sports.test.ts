import { describe, expect, it } from 'vitest';
import { savedPath } from '../src/goal';
import { LESSONS, newProgress, type Progress } from '../src/learn';
import { SPORTS } from '../src/sports';
import { sportsView } from '../src/ui/sports';

const lessons = [...savedPath('jump further').lessons, ...LESSONS, ...SPORTS.flatMap((u) => u.lessons)];
const done = (...ids: string[]): Progress => ({ ...newProgress(), lessons: Object.fromEntries(ids.map((id) => [id, { stars: 2, best: 0.8, xp: 20, times: 1, lastDay: '2026-12-27' }])) }) as Progress;
const row = (p: Progress, id: string, all = lessons) => sportsView({ progress: p, lessons: all }).find((r) => r.id === id)!;

describe('the list of sports', () => {
  it('has the seven sports in order, each with what is measured and with what', () => {
    const all = sportsView({ progress: newProgress(), lessons });
    expect(all.map((r) => r.name)).toEqual(['Jump', 'Push-ups', 'Squats', 'Pickleball', 'Boxing', 'Follow the coach', 'Form studio']);
    for (const r of all) { expect(r.line).toMatch(/^[A-Z].+[a-z]$/); expect(r.with).toMatch(/^Camera(,? .*AirPods?.*)?$/); }
  });

  it('counts only the lessons of that sport, once each and without the optional one', () => {
    const ids = (unit: string) => SPORTS.find((u) => u.id === unit)!.lessons.map((l) => l.id), soft = ids('pickleball'), boxing = ids('boxing');
    expect(row(newProgress(), 'pickleball').count).toBe(`0 of ${soft.length} lessons`);
    expect(row(done(soft[0]), 'pickleball')).toMatchObject({ count: `1 of ${soft.length} lessons`, steps: soft.map((_, k) => k === 0) });
    expect(row(done(soft[0]), 'boxing').count).toBe(`0 of ${boxing.length} lessons`);
    expect(row(done(...boxing), 'boxing').count).toBe(`${boxing.length} of ${boxing.length} lessons`);
    const squats = LESSONS.filter((l) => l.spec.exercise === 'squat' && !l.optional).length;
    expect(row(newProgress(), 'squats', [...lessons, ...LESSONS]).steps).toHaveLength(squats);
    expect(row(done('squat-steady'), 'squats').count).toBe(`0 of ${squats} lessons`);
  });

  it('shows no count where there are no lessons', () => {
    expect(row(newProgress(), 'coach')).toMatchObject({ count: '', steps: [] });
    expect(row(newProgress(), 'form').count).toBe('');
    expect(row(newProgress(), 'jump', []).count).toBe('');
  });
});
