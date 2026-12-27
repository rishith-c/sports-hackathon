import type { GameSpec, Rule } from '../../../web/src/contract';
import { isJump } from '../../../web/src/contract';
import type { BodyEvent } from '../link';
import { Athlete, GOOD, GOOD_JUMP, KEY, shift, type JumpPlan, type RepPlan } from './athlete';
import type { Film } from './types';

/**
 * Practice mode: a made-up player who does the lesson, so the whole app runs with no camera, no AirPods and no AI.
 * Everything goes through the same measuring as a real jump. The screens must say that it is made up.
 */

const limit = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

/** Comfortably inside a rule, or clearly outside it. */
const past = (r: Rule, good: boolean, by: number) => r.value + ((r.is === 'atLeast') === good ? by : -by);

/** The jump that keeps every rule, except the one with this index. */
export function jumpFor(spec: GameSpec, broken: number | null): Partial<JumpPlan> {
  const kind = spec.exercise === 'broadjump' ? 'broadjump' : 'highjump', p = { ...GOOD_JUMP[kind] };
  spec.rules.forEach((r, i) => {
    const good = i !== broken;
    if (r.metric === 'lowAngle') p.low = limit(past(r, good, good ? 9 : 16), 62, 150);
    else if (r.metric === 'extendAngle') p.extend = limit(past(r, good, good ? 6 : 14), 130, 176);
    else if (r.metric === 'landAngle') p.land = limit(past(r, good, good ? 12 : 22), 70, 158);
    else if (r.metric === 'armSwing') p.arms = limit(past(r, good, good ? 14 : 20) + 5, 4, 95);
    else if (r.metric === 'takeoffAngle') {
      const rise = (p.flightMs / 1000) * 4.9;
      p.speed = limit(rise / Math.tan((limit(past(r, good, good ? 5 : 10), 18, 70) * Math.PI) / 180), 1.1, 3.8);
    } else if (r.metric === 'heightCm') p.flightMs = limit(Math.sqrt((limit(past(r, good, 4), 10, 70) * 8) / 981) * 1000, 300, 750);
    else if (r.metric === 'distanceCm') p.speed = limit(p.speed + (past(r, good, 12) - 190) / 47, 1.1, 3.8);
    else if (r.metric === 'downMs') p.downMs = limit(past(r, good, 120), 350, 1400);
  });
  return p;
}

export function repFor(spec: GameSpec, broken: number | null): Partial<RepPlan> {
  const p = { ...GOOD };
  spec.rules.forEach((r, i) => {
    const good = i !== broken;
    if (r.metric === 'lowAngle') p.low = limit(past(r, good, good ? 9 : 16), 55, 138);
    else if (r.metric === 'lineOff') p.line = limit(past(r, good, good ? 6 : 12), 3, 40);
    else if (r.metric === 'downMs') p.downMs = limit(r.value * ((r.is === 'atLeast') === good ? 1.25 : 0.65), 400, 4500);
    else if (r.metric === 'upMs') p.upMs = limit(r.value * ((r.is === 'atLeast') === good ? 1.25 : 0.65), 380, 4500);
    else if (r.metric === 'shake') p.shake = limit(past(r, good, good ? 0.04 : 0.12), 0.01, 0.4);
    else if (r.metric === 'headTilt') p.tilt = limit(past(r, good, good ? 7 : 14), 2, 60);
  });
  return p;
}

/** Which rule attempt number n breaks: first one mistake of each kind, then good ones. At least half are good. */
export const mistakeAt = (spec: GameSpec, n: number, of: number): number | null => (n < Math.min(spec.rules.length, Math.floor(of / 2)) ? n : null);

const STEP = 33, AIR = 20, FILM_FPS = 120;

/** Plays the lesson in real time. `pump` gives everything the sensors would have sent since the last call. */
export class PracticePlayer {
  private athlete: Athlete;
  private body: number;
  private air: number;
  private film: { at: number; film: Film } | null = null;

  constructor(private readonly spec: GameSpec, now: number, first = true) {
    // The first time the player walks into the picture.
    this.athlete = new Athlete(spec.exercise, now, shift(KEY.stand, first ? -0.9 : 0));
    if (first) this.athlete.walk(0.9, 1300);
    this.body = now;
    this.air = now;
  }

  /** Gets into the start position and waits there. */
  ready(now: number) {
    if (now > this.athlete.end + 400) this.athlete = new Athlete(this.spec.exercise, now, KEY.stand);
    this.body = Math.max(this.body, now);
    this.air = Math.max(this.air, now);
    if (this.spec.exercise === 'pushup') this.athlete.intoPosition();
  }

  /** Does the next jump, or a whole set of push-ups or squats. */
  go(now: number, done: number, of: number) {
    const { spec, athlete: a } = this;
    if (isJump(spec.exercise)) {
      a.until(now).to(null, 600).jump(jumpFor(spec, mistakeAt(spec, done, of)));
      const j = a.jumps[a.jumps.length - 1], events: BodyEvent[] = [];
      for (let t = j.start - 500; t <= j.end; t += 1000 / FILM_FPS) events.push(a.body(t));
      const off = Math.round(5000 / FILM_FPS) / 10;
      this.film = { at: j.landed + 1200, film: { events, fps: FILM_FPS, contact: { takeoff: j.takeoff, land: j.landed, offMs: off }, video: '', side: 'right', facing: 1 } };
      return;
    }
    a.until(now).to(null, 500);
    for (let i = 0; i < spec.repsPerSet; i++) a.rep(repFor(spec, mistakeAt(spec, done + i, of)));
  }

  pump(now: number): { bodies: BodyEvent[]; air: { json: string; t: number }[]; film: Film | null } {
    const bodies: BodyEvent[] = [], air: { json: string; t: number }[] = [], place = this.spec.airpods ?? 'ears';
    for (; this.body <= now; this.body += STEP) if (now - this.body < 1500) bodies.push(this.athlete.body(this.body));
    for (; this.air <= now; this.air += AIR) if (now - this.air < 1500) air.push({ ...this.athlete.airpods(this.air, place), t: this.air });
    const film = this.film && now >= this.film.at ? this.film.film : null;
    if (film) this.film = null;
    return { bodies, air, film };
  }
}
