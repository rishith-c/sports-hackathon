import { describe, expect, it } from 'vitest';
import { newProgress } from '../src/learn';
import { barView, type BarState } from '../src/ui/bar';

const now = new Date('2026-12-27T14:00:00');
const state = (over: Partial<BarState> = {}): BarState => ({ page: 'learn', air: null, progress: newProgress(), now, ...over });

describe('the top bar', () => {
  it('marks the open page, and none of the four on the AirPods page or in a game', () => {
    expect(barView(state({ page: 'sports' })).tab).toBe('sports');
    expect(barView(state({ page: 'pods' })).tab).toBeNull();
    expect(barView(state({ page: null })).tab).toBeNull();
  });

  it('says where the AirPods are worn only while they send movement', () => {
    expect(barView(state())).toMatchObject({ air: 'AirPods off', live: false });
    expect(barView(state({ air: { status: 'no-airpods' }, worn: 'on your wrist' }))).toMatchObject({ air: 'AirPods not in', live: false });
    expect(barView(state({ air: { status: 'paused' }, worn: 'on your wrist' }))).toMatchObject({ air: 'AirPods paused', live: false });
    expect(barView(state({ air: { status: 'moving' }, worn: 'on your wrist' }))).toMatchObject({ air: 'AirPods on your wrist', live: true });
    expect(barView(state({ air: { status: 'moving' } }))).toMatchObject({ air: 'AirPods live', live: true });
  });

  it('shows a kept streak, one that waits for today, and none after a missed day', () => {
    const on = (lastDay: string, streak: number) => barView(state({ progress: { ...newProgress(), xp: 140, streak, bestStreak: 5, lastDay } }));
    expect(on('2026-12-27', 3)).toMatchObject({ days: '3', dayWord: 'days', kept: true, xp: '140', stats: 'Streak 3 days, 140 XP. Open Progress' });
    expect(on('2026-12-26', 1)).toMatchObject({ days: '1', dayWord: 'day', kept: false });
    expect(on('2026-12-24', 5)).toMatchObject({ days: '0', dayWord: 'days', kept: false });
  });
});
