import { describe, expect, it } from 'vitest';
import { savedPath } from '../../mobile/src/ai/saved';
import type { ToStage } from '../../mobile/src/link';
import { Flow } from '../../mobile/src/flow/machine';
import type { FeelEvent, FlowPorts, GoalPath } from '../../mobile/src/flow/types';

/** The whole app without a phone: a made-up clock, no camera, no AirPods and no AI. */
function world(over: Partial<FlowPorts> = {}, saved: Record<string, string> = {}) {
  let now = Date.UTC(2026, 11, 27, 20);
  const stage: ToStage[] = [], feel: FeelEvent[] = [], store = new Map(Object.entries(saved)), steps: string[] = [];
  const never = () => { throw new Error('practice must not start a sensor'); };
  const flow = new Flow({
    body: never, airpods: never, planPath: never, savedPath: (g) => savedPath(g, 'p1'),
    stage: (m) => stage.push(m), feel: (e) => feel.push(e),
    store: { get: async (k) => store.get(k) ?? null, set: async (k, v) => { store.set(k, v); } }, ...over,
  }, { clock: () => now });
  flow.subscribe(() => { if (steps[steps.length - 1] !== flow.state.step) steps.push(flow.state.step); });
  const wait = (ms: number, until?: () => boolean) => { for (const end = now + ms; now < end && !until?.();) { now += 33; flow.tick(); } return until?.() ?? true; };
  const until = (step: string, ms = 60_000) => { const ok = wait(ms, () => flow.state.step === step); expect(ok, `never reached ${step}, stuck in ${flow.state.step}`).toBe(true); };
  return { flow, a: flow.actions, stage, feel, store, steps, wait, until, now: () => now, get s() { return flow.state; } };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

async function practising(goal: string) {
  const w = world();
  await settle();
  w.a.setPractice(true);
  w.a.submit(goal);
  w.until('path');
  return w;
}

describe('practice mode, start to finish', () => {
  it('builds a path one lesson at a time', async () => {
    const w = world();
    await settle();
    w.a.setPractice(true);
    w.a.submit('add 10 cm to my broad jump');
    const sizes: number[] = [];
    w.wait(8000, () => { const n = w.s.path?.lessons.length ?? 0; if (n !== sizes[sizes.length - 1]) sizes.push(n); return w.s.step === 'path'; });
    expect(sizes[0]).toBe(0);
    expect(sizes.length).toBeGreaterThan(5);
    expect(w.s.path!.exercise).toBe('broadjump');
  });

  it.each(['add 10 cm to my broad jump', 'jump higher', 'better pushups', 'stronger legs squat'])('plays every lesson of "%s" and earns stars', async (goal) => {
    const w = await practising(goal), lines: string[] = [];
    for (const l of w.s.path!.lessons) {
      w.a.openLesson(l.id);
      expect(w.s.step, `${l.id} is locked`).toBe('cards');
      w.a.cardsDone();
      w.a.placed();
      w.until('complete', 400_000);
      const { reps, jumps, earned, summary } = w.s, asked = l.spec.sets * l.spec.repsPerSet;
      lines.push(`${l.skill} ${l.spec.exercise} ${l.spec.rules.map((r) => `${r.metric} ${r.is} ${r.value}: ${reps.map((x) => x[r.metric]).join(' ')}`).join(' | ')} stars ${earned!.stars} score ${summary!.score}/${summary!.most}`);
      expect(reps.length, lines.join('\n')).toBe(asked);
      expect(jumps.length).toBe(l.spec.exercise.endsWith('jump') ? asked : 0);
      expect(earned!.finished && earned!.measured, lines.join('\n')).toBe(true);
      expect(earned!.stars, lines.join('\n')).toBeGreaterThan(0);
      w.a.home();
    }
    w.store.set('lines', lines.join('\n'));
    if (process.env.SHOW) (await import('node:fs')).appendFileSync(process.env.SHOW, `${goal}\n${lines.join('\n')}\n`);
  }, 60_000);

  it('saves nothing from practice, and gives the real progress back', async () => {
    const w = await practising('jump higher');
    w.a.openLesson(w.s.path!.lessons[0].id);
    w.a.cardsDone();
    w.a.placed();
    w.until('complete', 400_000);
    expect(w.s.progress.xp).toBeGreaterThan(0);
    expect(w.s.history.length).toBe(1);
    expect([...w.store.keys()]).toEqual([]);
    w.a.setPractice(false);
    expect(w.s.progress.xp).toBe(0);
    expect(w.s.history).toEqual([]);
    expect(w.s.step).toBe('goal');
  });
});

export type { GoalPath };
