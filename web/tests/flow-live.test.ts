import { describe, expect, it } from 'vitest';
import { savedPath } from '../../mobile/src/ai/saved';
import { Athlete, KEY, shift } from '../../mobile/src/flow/athlete';
import { Flow } from '../../mobile/src/flow/machine';
import type { FeelEvent, Film, FlowPorts } from '../../mobile/src/flow/types';
import type { AirPodsEvent, BodyEvent, ToStage } from '../../mobile/src/link';
import type { CoachState } from '../../mobile/src/coach/types';
import type { CoachNote, Exercise } from '../src/contract';

/**
 * The real flow with stand-ins for the phone's own parts: a made-up player in front of a made-up camera. Simulation only.
 */
class World {
  now = Date.UTC(2026, 11, 27, 20);
  person: Athlete;
  stage: ToStage[] = [];
  feel: FeelEvent[] = [];
  steps: string[] = [];
  on = { body: 0, air: 0, film: 0 };
  tooMany = false;
  sees = true;
  films: 'good' | 'none' | 'broken' | 'unclear' | 'turned' = 'good';
  sent = 0;
  coach: ((s: CoachState) => void) | null = null;
  flow: Flow;
  private bodyTo: ((e: BodyEvent) => void) | null = null;
  private airTo: ((e: AirPodsEvent) => void) | null = null;
  private filmTo: ((c: { uri: string }) => void) | null = null;
  private frame = 0;
  private filmed = new Set<number>();

  constructor(exercise: Exercise, readonly store = new Map<string, string>(), over: Partial<FlowPorts> = {}) {
    this.person = new Athlete(exercise, this.now, KEY.stand);
    const watch = <K extends 'body' | 'air' | 'film'>(k: K) => { this.on[k]++; if (this.on[k] > 1) this.tooMany = true; let over = false; return () => { if (!over) this.on[k]--; over = true; }; };
    this.flow = new Flow({
      body: (_, on) => { const stop = watch('body'); this.bodyTo = on; return () => { stop(); this.bodyTo = null; }; },
      airpods: (on) => { const stop = watch('air'); this.airTo = on; return () => { stop(); this.airTo = null; }; },
      onFilm: (on) => { const stop = watch('film'); this.filmTo = on; return () => { stop(); this.filmTo = null; }; },
      readFilm: async (uri) => this.film(Number(uri)),
      planPath: async (g) => savedPath(g, 'p1'), savedPath: (g) => savedPath(g, 'p1'),
      coach: { paired: async () => true, pair: async () => ({ ok: true }), unpair: async () => {}, watch: (_, __, on) => { this.sent++; this.coach = on; return () => { this.coach = null; }; } },
      stage: (m) => this.stage.push(m), feel: (e) => this.feel.push(e),
      store: { get: async (k) => this.store.get(k) ?? null, set: async (k, v) => { this.store.set(k, v); } }, ...over,
    }, { clock: () => this.now });
    this.flow.subscribe(() => { if (this.steps[this.steps.length - 1] !== this.s.step) this.steps.push(this.s.step); });
  }

  get s() { return this.flow.state; }
  get a() { return this.flow.actions; }

  private film(at: number): Film {
    if (this.films === 'broken') throw new Error('unreadable');
    const j = this.person.jumps[at], events: BodyEvent[] = [];
    for (let t = j.start - 500; t <= j.end; t += 1000 / 60) events.push(this.person.body(t));
    return { events, fps: 240, contact: { takeoff: j.takeoff + 2, land: j.landed - 2, offMs: 4 }, video: `file:///jump-${at}.mov`, side: this.films === 'turned' ? null : 'right', facing: this.films === 'turned' ? 0 : 1, problem: this.films === 'unclear' ? 'Your feet were out of the picture.' : null };
  }

  /** Lets time pass. The camera sends 30 frames a second, the AirPods 50 readings. */
  async run(ms: number, until?: () => boolean): Promise<boolean> {
    for (const end = this.now + ms; this.now < end;) {
      this.now += 20;
      this.airTo?.(this.person.airpods(this.now, 'waist'));
      if (this.now - this.frame >= 33) {
        this.frame = this.now;
        const e = this.person.body(this.now);
        this.bodyTo?.(this.sees ? e : { ...e, confidence: 0.1, seen: [] });
      }
      this.person.jumps.forEach((j, i) => { if (this.films !== 'none' && this.filmTo && !this.filmed.has(i) && this.now > j.landed + 1200) { this.filmed.add(i); this.filmTo({ uri: String(i) }); } });
      this.flow.tick();
      await null; await null; await null;
      if (until?.()) return true;
    }
    return !until;
  }
  async to(step: string, ms = 30_000) { expect(await this.run(ms, () => this.s.step === step), `never reached ${step}, stuck in ${this.s.step}`).toBe(true); }
  jump(plan = {}) { this.person.until(this.now).to(null, 300).jump(plan).to(null, 600); }

  /** From a goal to standing in front of the camera. */
  async begin(goal: string) {
    await new Promise((r) => setTimeout(r, 0));
    this.a.setBodyHeight(180);
    this.a.submit(goal);
    await this.to('path');
    this.a.openLesson(this.s.path!.lessons[0].id);
    this.a.cardsDone();
    this.a.placed();
    expect(this.s.step).toBe('setup');
  }
  async first(goal = 'add 10 cm to my broad jump') { await this.begin(goal); await this.to('jump'); }
}

const NOTE: CoachNote = { good: 'Quick dip.', fix: 'Finish the push.', why: 'It adds height.', cue: 'Push the floor away', moments: [], clear: true };

describe('one real lesson, hands free', () => {
  it('starts by itself after two still seconds and 3-2-1, then measures the jump', async () => {
    const w = new World('broadjump');
    await w.begin('add 10 cm to my broad jump');
    const from = w.now, counts: (number | null)[] = [];
    w.flow.subscribe(() => { if (counts[counts.length - 1] !== w.s.count) counts.push(w.s.count); });
    await w.to('jump');
    expect(w.now - from).toBeGreaterThan(4900);
    expect(w.now - from).toBeLessThan(6500);
    expect(counts.filter(Boolean)).toEqual([3, 2, 1]);
    w.jump();
    await w.to('answer');
    const j = w.person.jumps[0], { rep } = w.s.jump!;
    expect(Math.abs(rep.flightMs! - (j.landed - j.takeoff))).toBeLessThan(8);
    expect(Math.abs(rep.distanceCm! - j.distanceCm)).toBeLessThan(4);
    // This lesson puts the AirPod on the wrist, and a swinging wrist cannot time a flight.
    expect(w.s.lesson!.place).toBe('wrist');
    expect(w.s.check).toBeNull();
    expect(w.on).toEqual({ body: 0, air: 1, film: 0 });
    expect(w.tooMany).toBe(false);
  });

  it('plays the replay moments itself when the 3D page says nothing, and then moves on', async () => {
    const w = new World('broadjump');
    await w.first();
    w.jump();
    await w.to('answer');
    expect(await w.run(15_000, () => w.s.moment === 'end')).toBe(true);
    expect(w.feel.filter((e) => e.k === 'measured')).toHaveLength(1);
    await w.to('setup');
  });

  it('stays on an answer that was touched', async () => {
    const w = new World('broadjump');
    await w.first();
    w.jump();
    await w.to('answer');
    w.a.touched();
    await w.run(60_000);
    expect(w.s.step).toBe('answer');
  });

  it('follows the 3D page when it does answer', async () => {
    const w = new World('broadjump');
    await w.first();
    w.jump();
    await w.to('answer');
    for (const at of ['dip', 'takeoff', 'top', 'land', 'end', 'dip', 'end'] as const) { await w.run(300); w.a.fromStage({ k: 'moment', at }); }
    expect(w.feel.filter((e) => e.k === 'moment').map((e) => (e as { at: string }).at)).toEqual(['dip', 'takeoff', 'top', 'land', 'end']);
  });
});

describe('the AirPod at the waist', () => {
  it('times the same flight by itself', async () => {
    const w = new World('highjump');
    await w.first('jump higher');
    w.jump();
    await w.to('answer');
    expect(w.s.check).toMatchObject({ place: 'waist', agree: true });
    expect(w.s.jump!.rep).toMatchObject({ seenBy: 'both', impact: null });
  });
});

describe('when something goes wrong', () => {
  it('measures the live frames when no film comes, and says there is no film to send', async () => {
    const w = new World('highjump');
    w.films = 'none';
    await w.first('jump higher');
    w.jump();
    await w.to('answer');
    const j = w.person.jumps[0];
    expect(Math.abs(w.s.jump!.rep.flightMs! - (j.landed - j.takeoff))).toBeLessThan(40);
    expect(w.s.coach).toMatchObject({ state: 'off', why: 'This jump has no film.' });
  });

  it('falls back to the live frames for an unreadable film, and asks again when there is nothing', async () => {
    const w = new World('highjump');
    w.films = 'unclear';
    await w.first('jump higher');
    w.jump({ flightMs: 200 });
    await w.run(6000, () => !!w.s.problem || w.s.step === 'answer');
    expect(w.s.problem).toBe('Your feet were out of the picture.');
    w.films = 'good';
    w.jump();
    await w.to('answer');
    expect(w.s.problem).toBeNull();
    expect(w.s.jumps).toHaveLength(1);
  });

  it('asks twice to turn side on, then takes the height without the angles', async () => {
    const w = new World('highjump');
    w.films = 'turned';
    await w.first('jump higher');
    for (const _ of [1, 2]) {
      w.jump();
      await w.run(6000, () => !!w.s.problem && !w.s.measuring);
      expect(w.s.problem).toMatch(/from the side/);
    }
    w.jump();
    await w.to('answer');
    expect(w.s.jump!.rep).toMatchObject({ lowAngle: null, extendAngle: null, landAngle: null, armSwing: null, heightCm: expect.any(Number) });
    expect(w.s.verdict!.right).toBeNull();
  });

  it('starts over when the player walks off while it counts', async () => {
    const w = new World('broadjump');
    await w.begin('add 10 cm to my broad jump');
    await w.run(10_000, () => w.s.count === 2);
    w.sees = false;
    await w.run(2500);
    expect(w.s).toMatchObject({ step: 'setup', count: null, hold: 0, todo: 'step-in' });
    w.sees = true;
    await w.to('jump');
  });

  it('asks to stand still while the player walks', async () => {
    const w = new World('broadjump');
    await w.begin('add 10 cm to my broad jump');
    w.person.until(w.now).walk(3, 4000);
    await w.run(3800);
    expect(w.s.hold).toBeLessThan(0.3);
    expect(w.s.count).toBeNull();
    await w.to('jump');
  });

  it('says when it lost the player, and carries on alone', async () => {
    const w = new World('broadjump');
    await w.first();
    w.sees = false;
    await w.run(2000);
    expect(w.s.paused).toBe('lost');
    w.sees = true;
    await w.run(500);
    expect(w.s.paused).toBeNull();
    w.jump();
    await w.to('answer');
  });

  it('counts on its own clock when the voice stops', async () => {
    const w = new World('broadjump', new Map(), { countdown: (on) => { on(3); return () => {}; } });
    await w.begin('add 10 cm to my broad jump');
    await w.to('jump', 12_000);
  });

  it('turns everything off in the background and starts again from standing still', async () => {
    const w = new World('broadjump');
    await w.first();
    w.a.setActive(false);
    expect(w.on).toEqual({ body: 0, air: 0, film: 0 });
    await w.run(20_000);
    w.a.setActive(true);
    expect(w.s.step).toBe('setup');
    expect(w.on).toEqual({ body: 1, air: 1, film: 1 });
    await w.to('jump');
  });

  it('leaves no sensor on after going home, at any step', async () => {
    for (const step of ['setup', 'jump', 'answer']) {
      const w = new World('broadjump');
      await w.begin('add 10 cm to my broad jump');
      if (step !== 'setup') await w.to('jump');
      if (step === 'answer') { w.jump(); await w.to('answer'); }
      w.a.home();
      expect(w.on).toEqual({ body: 0, air: 0, film: 0 });
      expect(w.s).toMatchObject({ step: 'path', camera: 'off', airpods: 'off', count: null });
      await w.run(3000);
      expect(w.s.step).toBe('path');
    }
  });
});

describe('Astra', () => {
  it('gets no film until the player taps, and never holds the game up', async () => {
    const w = new World('broadjump');
    await w.first();
    w.jump();
    await w.to('answer');
    expect(w.s.coach.state).toBe('ask');
    await w.run(8000);
    expect(w.sent).toBe(0);
    w.a.sendFilm();
    expect(w.sent).toBe(1);
    expect(w.s.step).toBe('coach');
    w.coach!({ k: 'sending', part: 0.5 });
    expect(w.s.coach).toMatchObject({ state: 'sending', part: 0.5 });
    w.a.nextJump();
    expect(w.s.step).toBe('setup');
    // The note comes while the player already stands ready for the next jump.
    w.coach!({ k: 'note', note: NOTE });
    expect(w.s.cue).toEqual({ text: 'Push the floor away', from: 'astra' });
    await w.to('jump');
    w.jump();
    await w.to('answer');
    expect(w.s.coach).toMatchObject({ state: 'ask', n: 2, note: null });
  });

  it('shows why it failed, and lets the same film be sent again', async () => {
    const w = new World('broadjump');
    await w.first();
    w.jump();
    await w.to('answer');
    w.a.sendFilm();
    w.coach!({ k: 'none', why: 'busy', text: 'Astra is busy.', again: true });
    expect(w.s.coach).toMatchObject({ state: 'failed', why: 'Astra is busy.', again: true });
    w.a.sendFilm();
    expect(w.sent).toBe(2);
    w.coach!({ k: 'note', note: { ...NOTE, clear: false, cue: '' } });
    expect(w.s.coach.state).toBe('done');
    expect(w.s.cue?.from).not.toBe('astra');
  });
});

describe('what is kept', () => {
  it('saves paths, progress, days and best jumps, and finds them again', async () => {
    const w = new World('broadjump');
    await w.first();
    const spec = w.s.lesson!.spec;
    for (let i = 0; i < spec.sets * spec.repsPerSet; i++) {
      if (i) await w.to('jump', 90_000);
      w.jump({ arms: 75, speed: 2.4 + 0.2 * i });
      await w.to('answer');
      if (i) expect(w.s.newBest).toBe(true);
      w.a.nextJump();
    }
    expect(w.s.step).toBe('complete');
    expect(w.s.earned!.stars).toBe(3);
    expect(w.s.earned!.unlocked).toBe(w.s.path!.lessons[1].id);
    const again = new World('broadjump', w.store);
    await again.run(100);
    expect(again.s).toMatchObject({ loaded: true, step: 'path', bodyHeightCm: 180, days: w.s.days });
    expect(again.s.progress).toEqual(w.s.progress);
    expect(again.s.path!.lessons.map((l) => l.id)).toEqual(w.s.path!.lessons.map((l) => l.id));
    expect(again.s.history).toEqual([{ day: expect.any(String), exercise: 'broadjump', cm: Math.max(...w.s.jumps.map((j) => j.rep.distanceCm!)), offCm: null }]);
    again.a.openLesson(again.s.path!.lessons[0].id);
    expect(again.s.before).toBe(again.s.history[0].cm);
  });

  it('starts fresh from broken saved text', async () => {
    const w = new World('broadjump', new Map([['somatic.paths', '[{"id":3},null,{'], ['somatic.progress', 'nope'], ['somatic.height', 'tall'], ['somatic.history', '[null,{"day":1}]']]));
    await w.run(100);
    expect(w.s).toMatchObject({ loaded: true, step: 'goal', paths: [], bodyHeightCm: null, history: [] });
  });
});

describe('push-ups', () => {
  it('waits when the player stands up, and goes on in the same set', async () => {
    const w = new World('pushup');
    await w.begin('better pushups');
    w.person.until(w.now).intoPosition();
    await w.to('jump');
    w.person.until(w.now).to(null, 400).rep().rep();
    await w.run(6500);
    expect(w.s.reps).toHaveLength(2);
    w.person.until(w.now).to(shift(KEY.stand, 0), 900).to(null, 4000);
    await w.run(4000);
    expect(w.s.paused).toBe('away');
    w.person.until(w.now).intoPosition().to(null, 1200);
    await w.run(6000);
    expect(w.s.paused).toBeNull();
    w.person.until(w.now).rep().rep().rep();
    await w.run(10_000, () => w.s.reps.length === 5);
    expect(w.s.reps).toHaveLength(5);
    expect(w.s.reps.map((r) => r.n)).toEqual([1, 2, 3, 4, 5]);
  });
});
