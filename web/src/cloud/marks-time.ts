/** The clock and the camera of the jump analysis. Plain numbers with no 3D, so all of it can be tested. */

export type Moment = 'real' | 'takeoff' | 'top' | 'landing' | 'number' | 'fix' | 'done';
/** The clip's own times, in milliseconds. `fix` is the instant the better version is shown for. */
export interface Times { first: number; last: number; takeoff: number; top: number; land: number; high: boolean; fix: number | null }

/** Where the show stands: seconds of show in, milliseconds of clip out. */
export interface Score {
  long: number;
  /** When each part begins, in seconds of show. A part that is left out is missing. */
  beat: Partial<Record<Moment | 'rewind' | 'slow' | 'fall' | 'close' | 'wide', number>>;
  clip(s: number): number;
}

const STEP = 1 / 240;
export const smooth = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (x * (x * 6 - 15) + 10); };
export const ramp = (s: number, from: number, long: number) => smooth((s - from) / long);

/**
 * Real speed once, a quick rewind, then slow round take-off and landing. The clip never skips: every part starts at the
 * speed the last one ended with. `from` holds the picture until then before the fix starts, for a fix that comes late.
 */
export function score(c: Times, from = 0): Score {
  const t = [Math.max(c.first, c.takeoff - 780)], beat: Score['beat'] = { real: 0 };
  const now = () => (t.length - 1) * STEP, at = () => t[t.length - 1];
  const during = (long: number, f: (u: number) => number) => { const n = Math.max(1, Math.round(long / STEP)), a = at(); for (let i = 1; i <= n; i++) t.push(a + f(i / n)); };
  const hold = (long: number) => during(long, () => 0);
  /** From standing still to standing still. */
  const slide = (to: number, long: number) => { const d = to - at(); during(long, (u) => d * smooth(u)); };
  /** Speeds are milliseconds of clip in a second of show, so 1000 is real speed. */
  const launch = (to: number, speed: number) => { const d = to - at(); if (d > 0) during((2 * d) / speed, (u) => d * u * u); };
  const brake = (to: number, speed: number) => { const d = to - at(); if (d > 0) during((2 * d) / speed, (u) => d * (1 - (1 - u) ** 2)); };
  const run = (to: number, speed: (t: number) => number) => { while (at() < to) t.push(Math.min(to, at() + speed(at()) * STEP)); };
  const mark = (m: Moment, when: number) => { let i = t.length - 1; while (i > 0 && t[i - 1] >= when) i--; beat[m] = i * STEP; };

  // Once, as it was.
  const end = Math.min(c.last, c.land + 330);
  run(Math.min(end - 90, c.land + 130), () => 1000);
  brake(end, 1000);
  hold(0.06);
  beat.rewind = now();
  slide(Math.max(c.first, c.takeoff - 260), 0.65);
  beat.slow = now();

  // Again. Slow where the feet leave the floor and where they come back.
  const near = (x: number, wide: number) => Math.exp(-((x / wide) ** 2)), FAST = 700, SLOW = 200;
  const speed = (x: number) => FAST + (SLOW - FAST) * Math.max(near(x - c.takeoff, 105), near(x - c.land, 95));
  const go = Math.min(c.takeoff - 40, at() + 90);
  launch(go, speed(go));
  if (c.high) {
    // At the top of a jump straight up the body hangs still, and that is where the height is read.
    const slowing = c.top - (c.top - c.takeoff) * 0.4;
    run(slowing, speed); mark('takeoff', c.takeoff);
    brake(c.top, speed(slowing)); beat.top = now() - 0.25; beat.number = now() - 0.1;
    hold(0.75);
    // A fix that comes late finds him still up there.
    if (c.fix !== null) { if (from > now()) hold(from - now()); beat.fall = now(); const down = Math.min(c.land - 40, c.top + 90); launch(down, speed(down)); }
  } else { run(c.top, speed); mark('takeoff', c.takeoff); beat.top = now(); }
  if (!c.high || c.fix !== null) {
    const stop = Math.min(c.last, c.land + 200), slowing = Math.min(stop - 40, c.land + 50);
    run(slowing, speed); mark('landing', c.land);
    brake(stop, speed(slowing));
    // He stands up beside his number, as far as the film goes.
    if (!c.high) { beat.number = now() - 0.2; slide(Math.max(stop, Math.min(c.last, c.land + 930)), 1.15); hold(0.1); }
  }

  if (c.fix !== null) {
    if (from > now()) hold(from - now());
    beat.close = now();
    slide(c.fix, 0.75);
    beat.fix = now() - 0.1;
    hold(0.95);
    beat.wide = now();
    hold(0.6);
  }
  beat.done = now();
  return { long: now(), beat, clip: (s) => { const x = Math.min(t.length - 1, Math.max(0, s / STEP)), i = Math.min(t.length - 2, Math.floor(x)); return t[i] + (t[i + 1] - t[i]) * (x - i); } };
}

/** One place for the camera: what it looks at, how far round, how high, and how many metres fit in the picture. */
export type Eye = { s: number; x: number; y: number; z: number; yaw: number; rise: number; tall: number; wide: number };

/** Smooth through every key and never past one, so the camera does not swing out. */
export function glide(keys: Eye[], s: number): Omit<Eye, 's'> {
  const get = (k: keyof Eye) => {
    const n = keys.length;
    if (s <= keys[0].s) return keys[0][k];
    if (s >= keys[n - 1].s) return keys[n - 1][k];
    let i = 0;
    while (keys[i + 1].s < s) i++;
    const slope = (a: number) => (keys[a + 1][k] - keys[a][k]) / (keys[a + 1].s - keys[a].s);
    const tangent = (a: number) => {
      if (a === 0 || a === n - 1) return 0;
      const l = slope(a - 1), r = slope(a);
      if (l * r <= 0) return 0;
      const p = keys[a].s - keys[a - 1].s, q = keys[a + 1].s - keys[a].s;
      return (3 * (p + q)) / ((2 * q + p) / l + (q + 2 * p) / r);
    };
    const h = keys[i + 1].s - keys[i].s, u = (s - keys[i].s) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * keys[i][k] + (u3 - 2 * u2 + u) * h * tangent(i) + (3 * u2 - 2 * u3) * keys[i + 1][k] + (u3 - u2) * h * tangent(i + 1);
  };
  return { x: get('x'), y: get('y'), z: get('z'), yaw: get('yaw'), rise: get('rise'), tall: get('tall'), wide: get('wide') };
}

/** What the camera needs to know: how long or high the jump was in metres, the highest his hands get, and for the fix the left and right end and the height of all that must be seen. */
export interface Scene { high: boolean; far: number; reach: number; fix: { tall: number; from: number; to: number } | null }

/** The one camera move: side on, then low and close from behind him round to the front, then back for the number. */
export function eyes(b: Score['beat'], v: Scene): Eye[] {
  const k = (s: number, x: number, y: number, yaw: number, rise: number, tall: number, wide: number, z = 0): Eye => ({ s, x, y, z, yaw, rise, tall, wide });
  const D = v.far, out: Eye[] = [], full = v.reach + 0.5, mid = full / 2 - 0.2;
  // Close on the limb, with his whole pose, the number and the labels in the picture.
  const near = (s: number, yaw: number) => { const { tall, from, to } = v.fix!; return k(s, (from + to) / 2, tall / 2 - 0.14, yaw, 0.03, tall, to - from); };
  // The last picture: a wide one that keeps all of that too.
  const last = (from: number, to: number, y: number, yaw: number) => { const a = Math.min(from, v.fix!.from), c = Math.max(to, v.fix!.to), tall = Math.max(2.5, v.fix!.tall); return k(b.done! + 0.1, (a + c) / 2, y + tall - 2.5, yaw, 0.05, tall, c - a); };
  if (v.high) {
    // With his arms up he is 2.7 m tall at the top, so the picture is tall and its floor low.
    out.push(k(0, 0.1, mid, 0.1, 0.02, full, 1.9), k(b.rewind!, 0.1, mid, 0.14, 0.02, full, 1.9), k(b.slow!, 0.05, 0.86, 0.8, -0.12, 2.15, 1.4), k(b.takeoff!, 0.08, mid - 0.2 - D * 0.25, 0.72, -0.16, full - D * 0.7, 1.5));
    out.push(k(b.top! + 0.1, 0.35, mid, 0.46, -0.13, full, 2.2), k(b.number! + 1.05, 0.62, mid - 0.05, 0.32, -0.04, full - 0.08, 3.1));
    if (b.fall! > b.number! + 1.06) out.push({ ...out[out.length - 1], s: b.fall! });
    if (b.landing) out.push(k(b.landing, 0.6, 1.05, 0.34, 0.02, 2.75, 3.1));
    if (b.close && v.fix) out.push(near(b.fix! + 0.1, 0.26), near(b.wide!, 0.16), last(-1.03, 2.27, 0.98, 0.3));
    return out;
  }
  out.push(k(0, D * 0.5, mid, 0, 0.02, full, D + 1.9), k(b.rewind!, D * 0.5, mid, 0.05, 0.02, full, D + 1.8));
  out.push(k(b.slow!, 0.02, 0.72, 0.98, -0.12, 1.9, 1.5), k(b.takeoff!, 0.32, mid - 0.1, 0.9, -0.17, full - 0.2, 1.6));
  out.push(k(b.top!, D * 0.5 + 0.05, mid, 0.74, -0.15, full - 0.05, 1.8), k(b.landing!, D - 0.22, 0.74, 0.62, -0.08, 2.0, 1.6), k(b.number! + 1.1, D * 0.5 + 0.42, 0.86, 0.26, 0.05, 2.5, D + 1.95));
  // It stays until the film goes back, so it never leaves him alone, however late the fix comes.
  if (b.close && v.fix) out.push({ ...out[out.length - 1], s: Math.max(b.close, b.number! + 1.11) }, near(b.fix! + 0.25, 0.24), near(b.wide!, 0.14), last(-1.05, D + 0.9, 0.86, 0.26));
  return out;
}
