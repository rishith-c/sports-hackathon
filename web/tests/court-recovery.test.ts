import { expect, it, vi } from 'vitest';
import { recoverCourt } from '../src/form/court-recovery';
import type { Attempt } from '../src/form/types';

const attempt: Attempt = { skill: 'pushup', side: 'left', values: {}, frames: [{ t: 1280, joints: [], footHeight: 0 }], moments: [] };
const make = () => ({
  load: vi.fn(async () => {}), moments: [{label: 'Bottom', t: 1920}], playing: true,
  show: vi.fn(), play: vi.fn(), pause: vi.fn(), seek: vi.fn(), live: vi.fn(), speed: vi.fn(), view: vi.fn(), inset: vi.fn(),
  onTime: vi.fn(() => vi.fn()),
});

it('keeps the whole screen API usable without a WebGL context and seeks the film', async () => {
  const report = vi.fn(), seek = vi.fn();
  const court = recoverCourt(() => { throw Error('no context'); }, report, seek);
  await court.load();
  court.show({ live: true });
  court.live(null);
  court.inset({ left: 0, top: 10, bottom: 12, right: 0 });
  court.pause(); court.play(); court.speed(1); court.view('side'); court.onTime(() => {})();
  expect(court.playing).toBe(false);
  expect(court.moments).toEqual([]);
  court.show({ attempt, beside: 'demo' });
  expect(seek).toHaveBeenLastCalledWith(1280);
  court.seek(1920);
  expect(seek).toHaveBeenLastCalledWith(1920);
  expect(report).toHaveBeenCalledOnce();
});

it('falls back on the current attempt when a slow asset fails after the first draw', async () => {
  const stage = make(), report = vi.fn(), seek = vi.fn();
  stage.load.mockRejectedValueOnce(Error('offline'));
  const court = recoverCourt(() => stage, report, seek);
  const loaded = court.load();
  court.show({ attempt, beside: null });
  await loaded;
  expect(report).toHaveBeenCalledOnce();
  expect(seek).toHaveBeenLastCalledWith(1280);
  court.live(null);
  expect(stage.live).not.toHaveBeenCalled();
});

it('keeps the real 3D clock and controls when available', async () => {
  const stage = make(), report = vi.fn(), seek = vi.fn();
  const court = recoverCourt(() => stage, report, seek);
  await court.load();
  court.show({ demo: 'pushup' });
  court.seek(1920);
  expect(stage.show).toHaveBeenCalledWith({ demo: 'pushup' });
  expect(stage.seek).toHaveBeenCalledWith(1920);
  expect(court.moments).toBe(stage.moments);
  expect(court.playing).toBe(true);
  expect(seek).not.toHaveBeenCalled();
  expect(report).not.toHaveBeenCalled();
});
