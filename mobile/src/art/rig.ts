/**
 * The character's body and how it moves, as plain numbers. No React here: the app (on the UI thread) and the browser
 * check page call the same two functions, so what is checked is what ships.
 *   posed(pose, t)  the joints at t seconds into a pose
 *   rig(joints)     where every part of the drawing goes
 * The drawing is 220 x 202, as in Suhas's mascot.ts. The ground is at y = 185.
 */

export const POSES = ['idle', 'jump', 'cheer', 'sad', 'tired', 'think', 'watch', 'point', 'sleep', 'coach', 'airpods', 'film',
  'swing', 'swing-small', 'dip', 'dip-small', 'straight', 'bent', 'soft', 'stiff', 'forward', 'up', 'squat', 'pushup',
  'on-ears', 'on-waist', 'on-ankle', 'on-wrist', 'on-pocket'] as const;
export type PoseName = (typeof POSES)[number];

/** Matrix as [a, b, c, d, e, f]. */
export type M = [number, number, number, number, number, number];

/**
 * Arms and hands of the right side are given mirrored, so the same numbers on both sides make an even pose.
 * Hands move with the body; feet stay on the ground unless they are lifted.
 */
export interface Joints {
  /** Body: offset, height (1 is rest; the width answers so the volume stays), tilt in degrees. */
  x: number; y: number; tall: number; tilt: number;
  /** Where the face looks, in points of the drawing. */
  fx: number; fy: number;
  /** 1 open, 0 shut. eyes: 0 open, 1 happy, 2 squeezed, 3 asleep. */
  open: number; eyes: number;
  /** Eyelids: how far down (0 to 1) and their slope. */
  lidL: number; lidR: number; lidA: number;
  /** Mouth: half width, curve (smile above 0), opening, offset. */
  mw: number; mk: number; mo: number; mx: number;
  /** The two ends of the headband, in degrees. */
  t1: number; t2: number;
  /** Left hand: place, turn, elbow, in front of the body, glove (0 mitt, 1 pointing, 2 grip), shoulder shift. */
  lx: number; ly: number; lr: number; lex: number; ley: number; lf: number; lk: number; lsx: number; lsy: number;
  rx: number; ry: number; rr: number; rex: number; rey: number; rf: number; rk: number; rsx: number; rsy: number;
  /** Feet: offset from rest, turn, knee push, hip shift. */
  ax: number; ay: number; ar: number; akx: number; aky: number; ahx: number;
  bx: number; by: number; br: number; bkx: number; bky: number; bhx: number;
  /** 1 when both shoes point right. */
  side: number;
  /** Extras, 0 to 1. */
  ticks: number; tickR: number; drops: number; zed: number; zt: number; dots: number; dt: number; pods: number; board: number; phone: number; glass: number;
  /** Where an AirPod goes: 0 nowhere, 1 ears, 2 waistband, 3 sock, 4 wrist, 5 pocket. in: 0 outside, 1 in its place. */
  spot: number; into: number; gleam: number;
}

const PI = Math.PI;

export function rest(): Joints {
  'worklet';
  return {
    x: 0, y: 0, tall: 1, tilt: -5, fx: 0, fy: 0, open: 1, eyes: 0, lidL: 0, lidR: 0, lidA: 0, mw: 14.5, mk: 5, mo: 23, mx: 0, t1: 0, t2: 0,
    lx: 40, ly: 127, lr: 180, lex: -15, ley: -9, lf: 0, lk: 0, lsx: 0, lsy: 0,
    rx: 40, ry: 127, rr: 180, rex: -15, rey: -9, rf: 0, rk: 0, rsx: 0, rsy: 0,
    ax: 0, ay: 0, ar: 0, akx: 0, aky: 0, ahx: 0, bx: 0, by: 0, br: 0, bkx: 0, bky: 0, bhx: 0, side: 0,
    ticks: 0, tickR: 0, drops: 0, zed: 0, zt: 0, dots: 0, dt: 0, pods: 0, board: 0, phone: 0, glass: 0, spot: 0, into: 0, gleam: 0,
  };
}

function ease(kind: number, u: number): number {
  'worklet';
  if (kind === 1) return u * u * (3 - 2 * u);
  if (kind === 2) return 1 - (1 - u) * (1 - u) * (1 - u);
  if (kind === 3) return u * u;
  if (kind === 4) { const v = u - 1; return 1 + 2.7 * v * v * v + 1.7 * v * v; }
  return u;
}

/** Values over time: [time, value, ease into it, ...]. Eases: 0 even, 1 in and out, 2 out, 3 in, 4 out and past. */
function track(t: number, k: number[]): number {
  'worklet';
  if (t <= k[0]!) return k[1]!;
  for (let i = 3; i < k.length; i += 3) {
    if (t <= k[i]!) return k[i - 2]! + (k[i + 1]! - k[i - 2]!) * ease(k[i + 2]!, (t - k[i - 3]!) / (k[i]! - k[i - 3]!));
  }
  return k[k.length - 2]!;
}

function wave(t: number, period: number): number {
  'worklet';
  return Math.sin((t / period) * 2 * PI);
}

/** 1 open, shut for a moment every few seconds, sometimes twice. */
function blinking(t: number): number {
  'worklet';
  const u = t % 3.9, two = Math.floor(t / 3.9) % 3 === 1;
  const one = (at: number) => { const d = Math.abs(u - at) / 0.085; return d < 1 ? d : 1; };
  return Math.min(one(2.6), two ? one(2.86) : 1);
}

/** One jump on the clock: how high (0 to 1), how tall the body is, and the ends of the headband. */
function hop(t: number, off: number, land: number, deep: number): { up: number; tall: number; tail: number; dip: number } {
  'worklet';
  const u = (t - off) / (land - off), air = u > 0 && u < 1;
  const up = air ? 4 * u * (1 - u) : 0, speed = air ? 1 - 2 * u : 0;
  const dip = track(t, [0, 0, 0, off - 0.14, 1, 1, off - 0.06, 1, 0, off, 0, 3]);
  const tall = air ? 1 + 0.15 * speed * speed
    : t <= off ? track(t, [0, 1, 0, off - 0.14, 1 - deep, 1, off - 0.06, 1 - deep * 1.06, 0, off, 1.15, 3])
      : track(t, [land, 1.13, 0, land + 0.08, 1 - deep * 1.05, 2, land + 0.25, 1.07, 1, land + 0.4, 0.975, 1, land + 0.54, 1, 1]);
  // Cloth trails: down on the way up, up on the way down.
  const tail = air ? -34 * speed : t <= off ? 9 * dip : track(t, [land, 34, 0, land + 0.13, -26, 2, land + 0.33, 10, 1, land + 0.52, 0, 1]);
  return { up, tall, tail, dip };
}

/** An arm seen from the side, at an angle from hanging down (0), forward above 0 and back below 0. It lengthens as it lifts. */
export function reach(angle: number): { x: number; y: number } {
  'worklet';
  const r = (angle * PI) / 180, len = 46 + 32 * Math.abs(Math.sin(r));
  return { x: 100 + len * Math.sin(r), y: 138 + len * Math.cos(r) };
}

/** The lesson pictures: the character from the side, facing right, on longer legs so the knees can be read. */
function skill(j: Joints, pose: PoseName, t: number): Joints {
  'worklet';
  const u = t % 2.4;
  j.side = 1; j.fx = 19; j.fy = -4; j.open = 1; j.tilt = 2; j.ahx = 15; j.bhx = -13; j.ax = 7; j.bx = -5; j.mw = 11; j.mo = 15;
  let near = 0, down = 0;
  if (pose === 'swing' || pose === 'swing-small') {
    const big = pose === 'swing', go = track(u, [0, -1, 0, 0.35, -1.04, 0, 0.8, 1, 1, 1.15, 1.04, 0, 1.9, -1, 1]);
    near = go * (big ? 108 : 24); down = big ? 0.55 - 0.4 * Math.max(0, go) : 0.12;
    j.tilt = big ? 5 - 9 * go : 2; j.t1 = big ? -12 * go : 0; j.t2 = 1.3 * j.t1;
  } else if (pose === 'dip' || pose === 'dip-small') {
    const big = pose === 'dip', go = track(u, [0, 1, 0, 0.5, 1, 0, 0.95, 0, 1, 1.35, 0, 0, 1.85, 1, 1]);
    down = go * (big ? 1 : 0.24); near = -(big ? 62 : 18) * go; j.tilt = 2 + (big ? 7 : 1) * go; j.mo = 15 - 6 * go;
  } else if (pose === 'straight' || pose === 'bent') {
    const ok = pose === 'straight', go = track(u, [0, 1, 0, 0.9, 1, 0, 1.25, 0, 1, 1.5, 0, 0, 1.62, 1, 3]);
    down = (1 - go) * 0.95 + go * (ok ? -0.62 : 0.42); near = -50 + go * (ok ? 196 : 150); j.tilt = 6;
    // Up on the toes.
    j.ar = j.br = 34 * go; j.ay = j.by = -7 * go; j.ax = 7 + 3 * go; j.bx = -5 + 3 * go;
      } else if (pose === 'soft' || pose === 'stiff') {
    const ok = pose === 'soft', go = track(u, [0, 1, 0, 1.3, 1, 0, 1.7, 0, 1, 1.72, 0, 0, 1.9, 1, 3]);
    const hit = track(u, [1.88, 0, 0, 1.98, 1, 2, 2.3, 0, 1]);
    down = ok ? 0.92 * go + 0.14 * hit : 0.02; near = ok ? 30 + 52 * go : 58 + 8 * go; j.tilt = ok ? 8 : -3; j.tall = 1 - (ok ? 0.03 : 0.1) * hit;
    // The same face for both: these are two answers to one question.
    if (!ok) { j.x = 3 * hit * wave(u, 0.07); }
  } else if (pose === 'forward' || pose === 'up') {
    // A whole jump: dip, push, fly, land on bent knees. The one forward ends with two small hops back to the start.
    const long = pose === 'forward', off = 0.8, land = 1.36, v = t % (long ? 3.4 : 2.6), h = hop(v, off, land, 0.05), fly = v > off && v < land ? (v - off) / (land - off) : 0;
    const tuck = Math.sin(PI * fly), toes = track(v, [0.66, 0, 0, off, 34, 3, land - 0.2, long ? -24 : 38, 1, land, long ? -14 : 12, 0, land + 0.07, 0, 2]);
    down = track(v, [0.2, 0, 0, 0.56, 0.95, 1, 0.66, 0.98, 0, off, -0.3, 3, land, 0.1, 0, land + 0.15, 0.95, 2, land + 0.32, 0.95, 0, land + 0.75, 0, 1]);
    near = track(v, [0.2, 0, 0, 0.56, -60, 1, 0.66, -62, 0, off + 0.05, long ? 88 : 156, 2, land, long ? 84 : 140, 0, land + 0.2, 60, 1, land + 0.32, 58, 0, land + 0.75, 0, 1]);
    j.tilt = track(v, [0.2, 2, 0, 0.56, 9, 1, off, long ? 14 : 0, 1, land, long ? 4 : 0, 1, land + 0.2, 8, 1, land + 0.75, 2, 1]);
    const back1 = track(v, [2.5, 0, 0, 2.76, 1, 0]), back2 = track(v, [2.84, 0, 0, 3.1, 1, 0]), small = 4 * (back1 * (1 - back1) + back2 * (1 - back2)), back = 108 * (back1 + back2) / 2;
    const foot = long ? track(v, [off, -50, 0, off + 0.14, -46, 0, land - 0.08, 64, 1, land, 58, 0]) - back : 0;
    j.x = long ? track(v, [0.6, -50, 0, off, -26, 3, land, 28, 0, land + 0.4, 58, 1]) - back : 0;
    j.y = -(long ? 20 : 34) * h.up - 13 * small; j.t1 = h.tail + 14 * small; j.t2 = 1.25 * j.t1;
    j.ay = -(long ? 46 : 34) * h.up - 13 * small - 0.2 * Math.max(0, toes); j.by = j.ay + (long ? 9 : 0) * tuck;
    j.ax = 7 + foot; j.bx = -5 + foot - (long ? 22 : 0) * tuck; j.ar = toes; j.br = toes;
    j.akx = j.bkx = (long ? 16 : 0) * tuck; j.aky = j.bky = (long ? -16 : 0) * tuck;
    j.eyes = v > off + 0.1 && v < land + 0.05 ? 1 : 0; j.mo = 15 + 7 * tuck;
  } else if (pose === 'squat') {
    const go = track(u, [0, 1, 0, 0.6, 1, 0, 1.1, 0, 1, 1.4, 0, 0, 1.95, 1, 1]);
    down = 1.12 * go; near = 84 * go; j.tilt = 6 * go;
  } else {
    const go = track(u, [0, 1, 0, 0.4, 1, 0, 0.95, 0, 1, 1.35, 0, 0, 1.95, 1, 1]);
    j.y = -46 + 26 * go; j.tilt = 16; j.fy = 4; j.ax = -72; j.bx = -104; j.ay = j.by = -6; j.ar = j.br = 52; j.ahx = 0; j.bhx = -30;
    j.lf = 1; j.lsx = 40; j.lsy = 16; j.lx = 128; j.ly = 160 - j.y; j.lr = 180; j.lex = -22 * go; j.ley = -8 * go;
    j.rsx = 20; j.rsy = 16; j.rx = 66; j.ry = 157 - j.y; j.rr = 180; j.rex = 0; j.rey = 0; j.mk = 3; j.mo = 8;
    return j;
  }
  // down: 0 stands, 1 is a deep dip, below 0 is stretched. The knees go forward as the hips go back.
  const deep = Math.max(0, down);
  j.y += -62 + 34 * down; j.x -= 14 * deep; j.akx += 66 * deep; j.bkx += 66 * deep; j.aky -= 12 * deep; j.bky -= 12 * deep;
  const h = reach(near), far = reach(near * 0.94 + 8);
  j.lf = 1; j.lsx = 31; j.lsy = 28; j.lx = h.x; j.ly = h.y; j.lr = 180 - near; j.lex = near < 0 ? 7 : -7; j.ley = 5;
  j.rsx = 40; j.rsy = 10; j.rx = 220 - far.x - 8; j.ry = far.y - 8; j.rr = 180 + near; j.rex = 0; j.rey = 6;
  if (near > 112) {
    // Overhead both hands show, one on each side of the ball.
    const over = Math.min(1, (near - 112) / 30), at = (a: number, b: number) => a + (b - a) * over;
    j.lf = over > 0.35 ? 0 : 1; j.lsx = at(31, 0); j.lsy = at(28, 0); j.lx = at(j.lx, 36); j.ly = at(j.ly, 84); j.lr = at(j.lr, -8); j.ley = at(5, 14);
    j.rsx = at(40, 0); j.rsy = at(10, 0); j.rx = at(j.rx, 34); j.ry = at(j.ry, 84); j.rr = at(j.rr, 352); j.rey = at(6, 14);
  }
  return j;
}

/** The joints at t seconds into a pose. Every pose runs in a loop. */
export function posed(pose: PoseName, t: number): Joints {
  'worklet';
  const j = rest();
  const breath = wave(t, 2.8);
  j.tall = 1 + 0.014 * breath;
  j.ly += breath * 1.2; j.ry += breath * 1.2;
  j.t1 = 3 * wave(t - 0.2, 2.8); j.t2 = 4 * wave(t - 0.45, 2.8);
  j.open = blinking(t);

  if (pose === 'idle') {
    const u = t % 9;
    // A wave to begin with, then breathing and looking about.
    const hi = track(u, [0, 1, 0, 2.1, 1, 0, 2.45, 0, 1, 8.5, 0, 0, 8.62, -0.12, 1, 8.95, 1, 4]);
    j.rx = 40 + 1 * hi; j.ry += (90 - 127) * hi; j.rr = 180 + 180 * hi + hi * 13 * wave(u, 0.62); j.rex += 9 * hi; j.rey += 23 * hi;
    j.tickR = u < 2.1 ? track(u, [0, 1, 0, 0.62, 1, 0, 0.93, 0.7, 1, 1.24, 1, 1, 1.9, 1, 0, 2.05, 0, 3]) : u > 8.8 ? track(u, [8.8, 0, 0, 9, 1, 4]) : 0;
    j.fx = track(u, [2.9, 0, 0, 3.2, -11, 1, 4.4, -11, 0, 4.75, 12, 1, 6, 12, 0, 6.3, 0, 1]);
    j.fy = track(u, [2.9, 0, 0, 3.2, 1, 1, 4.4, 1, 0, 4.6, -3, 1, 6, -2, 0, 6.3, 0, 1]);
    j.tilt = -5 + track(u, [2.9, 0, 0, 3.3, -3, 1, 4.4, -3, 0, 4.85, 8, 1, 6, 8, 0, 6.4, 0, 1]);
    // A blink covers each turn of the head.
    j.open = Math.min(j.open, track(u, [4.5, 1, 0, 4.58, 0, 0, 4.67, 1, 0]));
    // Rocks up onto the toes and back.
    const toe = track(u, [6.8, 0, 0, 7.05, 1, 1, 7.3, 0, 1, 7.42, 0, 0, 7.66, 1, 1, 7.95, 0, 1]);
    j.y = -5 * toe; j.tall += 0.03 * toe - 0.03 * track(u, [7.2, 0, 0, 7.36, 1, 1, 7.5, 0, 1, 7.85, 0, 0, 8, 1, 1, 8.25, 0, 1]);
  } else if (pose === 'jump') {
    const u = t % 2.7, off = 0.62, land = 1.32, h = hop(u, off, land, 0.18), air = u > off && u < land;
    j.y = -74 * h.up; j.tall = h.tall; j.tilt = -5 * (1 - h.dip); j.t1 = h.tail; j.t2 = h.tail * 1.25;
    const arms = track(u, [0, 0, 0, off - 0.14, -0.35, 1, off - 0.06, -0.4, 0, off + 0.1, 1, 2, land - 0.1, 1, 0, land + 0.14, -0.15, 1, land + 0.45, 0, 1]);
    const up = Math.max(0, arms), back = Math.max(0, -arms);
    j.lx = j.rx = 40 - 6 * up - 12 * back; j.ly = j.ry = 127 - 46 * up + 4 * back + 16 * h.dip; j.lr = j.rr = 180 + 172 * up + 50 * back;
    j.lex = j.rex = -15 + 6 * up; j.ley = j.rey = -9 + 24 * up - 6 * back;
    // The feet leave last, hang, tuck at the top and reach for the ground.
    const f = (u - off - 0.03) / (land - off - 0.03), feet = f > 0 && f < 1 ? 4 * f * (1 - f) : 0;
    const tuck = f > 0 && f < 1 ? Math.sin(f * PI) : 0;
    j.ay = j.by = -74 * feet - 3 * tuck; j.ax = -7 * tuck; j.bx = 7 * tuck; j.ar = -24 * tuck; j.br = 24 * tuck;
    j.akx = -9 * h.dip; j.bkx = 9 * h.dip;
    j.fy = -5 * h.dip - 3 * tuck; j.eyes = air && f > 0.12 ? 1 : 0; j.open = air || h.dip > 0.2 ? 1 : j.open;
    j.mo = 23 + 4 * tuck - 13 * h.dip; j.mw = 14.5 - 3 * h.dip;
    j.ticks = track(u, [off + 0.12, 0, 0, off + 0.3, 1, 4, land - 0.15, 1, 0, land, 0, 3]);
  } else if (pose === 'cheer') {
    const round = t % 3, n = round < 2.1 ? Math.floor(round / 0.7) : 3, u = round < 2.1 ? round % 0.7 : 0.7, sway = n % 2 === 0 ? 1 : -1;
    const h = hop(u + 0.02, 0.2, 0.62, 0.15), still = n === 3 ? round - 2.1 : 0;
    const squash = track(still, [0, 0, 0, 0.08, 0.14, 2, 0.24, -0.05, 1, 0.4, 0, 1]);
    j.y = -30 * h.up; j.tall = n === 3 ? 1 - squash : h.tall; j.tilt = n === 3 ? -8 + 4 * wave(still, 0.45) : 8 * sway * Math.min(1, h.up * 2);
    j.t1 = n === 3 ? 12 * wave(still, 0.45) : h.tail; j.t2 = j.t1 * 1.3;
    const pump = n === 3 ? 8 * wave(still, 0.3) : 0;
    j.lx = 38; j.rx = 38; j.ly = 88 - 10 * h.up + pump; j.ry = 88 - 10 * h.up - pump; j.lr = 14 * wave(t, 0.35); j.rr = -14 * wave(t, 0.35);
    j.lex = j.rex = -7; j.ley = j.rey = 14;
    j.ay = -30 * h.up; j.by = -30 * h.up; j.ar = -16 * h.up; j.br = 16 * h.up; j.ax = -4 * h.up; j.bx = 4 * h.up;
    j.eyes = 1; j.open = 1; j.mo = 24 + 3 * h.up;
    j.ticks = n === 3 ? track(still, [0, 0.8, 0, 0.12, 1.1, 2, 0.3, 1, 1, 0.8, 1, 0, 0.9, 0.8, 1]) : 0.8 + 0.25 * h.up;
  } else if (pose === 'sad') {
    const u = t % 6.4;
    // A sigh, eyes down. Then up at you, a small smile and an open hand: again?
    const kind = track(u, [0, 0, 0, 2.6, 0, 0, 3.1, 1, 1, 5.7, 1, 0, 6.2, 0, 1]);
    const sigh = track(u, [0, 0, 0, 0.7, 1, 1, 0.95, 1, 0, 1.7, -1, 1, 2.6, -0.8, 1, 3.1, 0, 1]);
    j.tall = 0.965 + 0.035 * sigh + 0.012 * kind * wave(u, 2.8); j.tilt = 5 - 8 * kind;
    j.fx = -5 + 6 * kind; j.fy = 7 - 7 * kind; j.lidL = j.lidR = 0.24 - 0.08 * kind; j.lidA = 25;
    j.mw = 9 + 2 * kind; j.mo = 0; j.mk = -8 + 19 * kind;
    j.t1 = -30 + 14 * kind - 3 * sigh; j.t2 = -20 + 10 * kind;
    j.lx = 44; j.ly = 133 - 3 * sigh;
    const ask = track(u, [2.9, 0, 0, 3.05, -0.1, 1, 3.45, 1, 4, 5.5, 1, 0, 5.95, 0, 1]), nudge = u > 3.6 && u < 5.3 ? wave(u - 3.6, 0.85) : 0;
    j.rx = 44 - 16 * ask; j.ry = 133 - 3 * sigh - 21 * ask - 2.5 * nudge; j.rr = 180 + 84 * ask + 12 * nudge; j.rex = -15 + 8 * ask; j.rey = -9 + 22 * ask;
  } else if (pose === 'tired') {
    const pant = wave(t, 0.82);
    j.tilt = 9 + pant; j.tall = 0.975 + 0.035 * pant; j.eyes = 2; j.open = 1; j.mw = 7; j.mk = -13 - 2 * pant; j.mo = 21 + 3 * pant;
    j.ly += 3 * pant; j.ry += 3 * pant; j.t1 = -14 - 4 * pant; j.t2 = -8 - 4 * pant; j.drops = 1; j.dt = (t / 1.64) % 1;
  } else if (pose === 'think') {
    const u = t % 5.2;
    j.tilt = -7 + 2 * wave(t, 5.2); j.fx = track(u, [0, 9, 0, 2.3, 9, 0, 2.6, -8, 1, 4.8, -8, 0, 5.1, 9, 1]); j.fy = -5;
    j.open = Math.min(j.open, track(u, [2.38, 1, 0, 2.46, 0, 0, 2.56, 1, 0]));
    j.lidL = 0.34; j.lidA = -4; j.mw = 8; j.mk = 3; j.mo = 0; j.mx = 4 + 0.35 * j.fx;
    const tap = track(u % 1.3, [0, 0, 0, 0.12, 1, 1, 0.24, 0, 1, 0.36, 1, 1, 0.48, 0, 1]);
    // A finger taps the side of the head.
    j.rf = 1; j.rk = 1; j.rx = -3 + 4 * tap; j.ry = 104; j.rr = 66 + 5 * tap; j.rex = -4; j.rey = 30; j.rsx = -7; j.rsy = 16;
    j.lx = 47; j.ly = 122; j.lr = 128; j.lex = -26; j.ley = -2;
    j.dots = 1; j.dt = u % 2.6;
    const foot = track(u % 1.3, [0.6, 0, 0, 0.72, 1, 2, 0.86, 0, 3]); j.ar = -11 * foot;
  } else if (pose === 'watch') {
    const u = t % 4.4, go = track(u, [0, -1, 0, 0.5, -1, 0, 1.9, 1, 1, 2.6, 1, 0, 4, -1, 1]);
    j.tilt = 4 + 4 * go; j.x = 5 * go; j.fx = 8 * go; j.fy = 3 + 2 * wave(u, 1.1); j.mw = 8; j.mk = 5; j.mo = 6;
    j.rf = 1; j.rk = 2; j.glass = 1; j.rx = 56 - 9 * go; j.ry = 152 + 2 * wave(u, 1.1); j.rr = 17 - 4 * go; j.rex = -20; j.rey = 14;
    j.lidL = 0.36; j.lidA = -3; j.t1 = 8 * go; j.t2 = 10 * go;
  } else if (pose === 'point') {
    const u = t % 2.4;
    const go = track(u, [0, 1, 0, 1.3, 1, 0, 1.55, 0.35, 1, 1.72, 1.16, 2, 1.9, 1, 1]), jab = 1 - go;
    j.tilt = 3 + 6 * go; j.x = 3 * go; j.fx = 11 * go; j.fy = -1;
    j.rk = 1; j.rx = 44 - 14 * go; j.ry = 108 + 3 * jab; j.rr = -84; j.rex = 0; j.rey = 9 * jab + 3;
    j.lx = 47; j.ly = 122; j.lr = 128; j.lex = -26; j.ley = -2; j.lf = 0;
    j.tall += 0.05 * (go - 1); j.t1 = 14 * jab; j.t2 = 20 * jab; j.br = 0;
    j.ticks = 0;
  } else if (pose === 'sleep') {
    const s = wave(t, 4.2);
    j.tall = 0.9 + 0.032 * s; j.y = 9; j.tilt = 9 + 1.5 * s; j.fy = 6; j.fx = 3; j.eyes = 3; j.open = 1;
    j.mw = 5 + s; j.mk = -7 - 2 * s; j.mo = 12 + 4 * s;
    j.ly = j.ry = 135 + s; j.lx = 45; j.rx = 45; j.t1 = -34 - 3 * s; j.t2 = -24 - 3 * s;
    j.ax = -10; j.bx = 10; j.ay = j.by = -3; j.ar = 24; j.br = -24; j.zed = 1; j.zt = (t / 4.2) % 1;
  } else if (pose === 'coach') {
    const u = t % 5.6;
    // Reads the board, then you, and nods.
    const read = track(u, [0, 0, 0, 1.7, 0, 0, 2, 1, 1, 4.1, 1, 0, 4.4, 0, 1]);
    const nod = track(u, [4.5, 0, 0, 4.64, 1, 1, 4.8, 0, 1, 4.96, 1, 1, 5.14, 0, 1]);
    j.tilt = 4 + 3 * read; j.fx = 12 * read; j.fy = -2 * read + 5 * nod; j.tall -= 0.03 * nod;
    j.open = Math.min(j.open, track(u, [1.78, 1, 0, 1.86, 0, 0, 1.95, 1, 0]));
    j.mw = 13; j.mk = 15 - 6 * read; j.mo = 0;
    j.board = 1; j.rk = 0; j.rx = 40; j.ry = 90 - 3 * read; j.rr = -3 * read; j.rex = -6; j.rey = 14;
    // The other hand rests on the hip and taps along while reading.
    j.lx = 47; j.ly = 122 + 1.5 * read * wave(u, 0.5); j.lr = 128; j.lex = -26; j.ley = -2;
  } else if (pose === 'airpods') {
    const beat = wave(t, 1.04), b2 = Math.abs(wave(t, 1.04));
    j.pods = 1; j.eyes = 1; j.open = 1; j.tilt = 8 * beat; j.x = 5 * beat; j.y = -3 * b2; j.tall = 0.985 + 0.03 * b2;
    j.mw = 13; j.mk = 14; j.mo = 0; j.t1 = -10 * wave(t - 0.12, 1.04); j.t2 = -14 * wave(t - 0.2, 1.04);
    j.lx = 33; j.ly = 134 - 9 * beat; j.lr = 214 + 18 * beat; j.lex = -10; j.ley = -8;
    j.rx = 33; j.ry = 134 + 9 * beat; j.rr = 214 - 18 * beat; j.rex = -10; j.rey = -8;
    j.ar = -10 * Math.max(0, beat); j.br = 10 * Math.max(0, -beat);
    j.ticks = 0;
  } else if (pose === 'film') {
    const u = t % 4.6, pan = track(u, [0, -1, 0, 0.8, -1, 0, 1.9, 1, 1, 3, 1, 0, 4.2, -1, 1]);
    j.tilt = 2 + 4 * pan; j.x = 6 * pan; j.tall = 0.965 + 0.01 * breath; j.y = 2; j.fx = 5 * pan; j.fy = -3;
    j.mw = 10; j.mk = 11; j.mo = 0; j.mx = -13;
    // The phone stands before one eye, as a cameraman holds it. The other hand carries it from below.
    j.phone = 1; j.rf = 1; j.rk = 2; j.rx = 38 - 3 * pan; j.ry = 126; j.rr = 10; j.rex = -10; j.rey = 16;
    j.lf = 1; j.lk = 0; j.lx = 118 + 3 * pan; j.ly = 163; j.lr = 42; j.lex = -22; j.ley = 20; j.lsx = 4; j.lsy = 22;
    j.t1 = 8 * pan; j.t2 = 11 * pan;
  } else if (pose.startsWith('on-')) {
    // An AirPod slips into its place, a gleam, and out again.
    const u = t % 3.4;
    j.into = track(u, [0, 1, 0, 2.5, 1, 0, 2.62, 1.12, 1, 2.8, 0, 3, 2.95, 0, 0, 3.3, 1.1, 2, 3.4, 1, 1]);
    j.gleam = track(u, [0, 0.4, 0, 0.16, 1, 4, 1.7, 1, 0, 1.85, 0, 3]);
    j.tilt = 0; j.mo = 14; j.mw = 12; j.lx = 34; j.ly = 122; j.lr = 200;
    if (pose === 'on-ears') { j.spot = 1; j.fy = 1; j.lx = j.rx = 36; j.ly = j.ry = 130; j.eyes = u < 1.9 ? 1 : 0; j.open = u > 1.9 ? Math.min(j.open, (u - 1.9) / 0.1) : 1; }
    else if (pose === 'on-waist' || pose === 'on-pocket') {
      j.spot = pose === 'on-waist' ? 2 : 5; j.y = -36; j.fx = -7; j.fy = -9; j.ax = -8; j.bx = 6;
      j.rx = 26; j.ry = 118; j.rr = 212; j.rex = -8;
    } else if (pose === 'on-ankle') { j.spot = 3; j.y = -58; j.fx = 6; j.fy = 2; j.ax = -8; j.bx = 4; j.lx = j.rx = 26; j.ly = j.ry = 92; j.lr = j.rr = 300; j.lex = j.rex = -4; j.ley = j.rey = 12; }
    else { j.spot = 4; j.fx = 13; j.fy = 2; j.rx = 24; j.ry = 104; j.rr = -4; j.rex = -14; j.rey = 24; }
  } else {
    return skill(j, pose, t);
  }
  return j;
}

const INSTANT = ['spot', 'eyes', 'lf', 'lk', 'rf', 'rk', 'side', 'dt', 'zt'] as const;

/** From one set of joints to another. Eyes, gloves and layers swap halfway, behind a blink. */
export function between(a: Joints, b: Joints, u: number): Joints {
  'worklet';
  if (u >= 1) return b;
  const out = { ...b }, s = ease(1, u);
  // Hands turn the short way round.
  const near = (v: number, to: number) => { return v + 360 * Math.round((to - v) / 360); };
  a = { ...a, lr: near(a.lr, b.lr), rr: near(a.rr, b.rr) };
  for (const k in out) {
    const key = k as keyof Joints;
    out[key] = a[key] + (b[key] - a[key]) * s;
  }
  const late = u < 0.5 ? a : b;
  for (const k of INSTANT) out[k] = late[k];
  if (a.eyes !== b.eyes) out.open = Math.min(out.open, Math.abs(u - 0.5) / 0.3);
  return out;
}

function mul(a: M, b: M): M {
  'worklet';
  return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
}
/** Turn by deg and stretch about (px, py), then move by (dx, dy). */
function around(px: number, py: number, deg: number, sx: number, sy: number, dx: number, dy: number): M {
  'worklet';
  const r = (deg * PI) / 180, co = Math.cos(r), si = Math.sin(r);
  const a = co * sx, b = si * sx, c = -si * sy, d = co * sy;
  return [a, b, c, d, px + dx - a * px - c * py, py + dy - b * px - d * py];
}
function atX(m: M, x: number, y: number): number { 'worklet'; return m[0] * x + m[2] * y + m[4]; }
function atY(m: M, x: number, y: number): number { 'worklet'; return m[1] * x + m[3] * y + m[5]; }
function n(v: number): number { 'worklet'; return Math.round(v * 10) / 10; }

/** Where every part goes: m are matrices, d are paths, o are 0 or 1 to show or hide. */
export interface Placed { m: Record<string, M>; d: Record<string, string>; o: Record<string, number> }

/** A hidden part waits far outside the picture, so only matrices and paths ever change. */
export const AWAY: M = [1, 0, 0, 1, -9000, 0];

/** The moment that shows a pose best when nothing may move. */
export const STILL: Record<PoseName, number> = {
  idle: 0.3, jump: 0.97, cheer: 0.4, sad: 4.2, tired: 0.3, think: 1.5, watch: 2.2, point: 0.5, sleep: 1, coach: 3, airpods: 0.26, film: 2.4,
  swing: 0, 'swing-small': 0, dip: 0, 'dip-small': 0, straight: 0, bent: 0, soft: 0, stiff: 0, forward: 1.2, up: 1.08, squat: 0, pushup: 0.7,
  'on-ears': 0.8, 'on-waist': 0.8, 'on-ankle': 0.8, 'on-wrist': 0.8, 'on-pocket': 0.8,
};

/** A tap: a quick press down and a spring back, on top of whatever the pose does. u is seconds since the tap. */
export function poked(j: Joints, u: number): Joints {
  'worklet';
  if (u > 0.6) return j;
  const k = track(u, [0, 0, 0, 0.08, -0.17, 2, 0.22, 0.1, 1, 0.36, -0.045, 1, 0.48, 0.015, 1, 0.6, 0, 1]);
  return { ...j, tall: j.tall + k, t1: j.t1 - 90 * k, t2: j.t2 - 120 * k };
}

export function rig(j: Joints): Placed {
  'worklet';
  const wide = 1 / Math.pow(j.tall, 0.85);
  // Squash about the bottom of the ball, tilt about its middle.
  const body = mul(around(110, 161, 0, wide, j.tall, j.x, j.y), around(110, 100, j.tilt, 1, 1, 0, 0));
  const squash = around(110, 161, 0, wide, j.tall, j.x, j.y);
  const m: Record<string, M> = { body }, d: Record<string, string> = {}, o: Record<string, number> = {};

  const height = Math.max(0, -Math.max(j.ay, j.by));
  const s = Math.max(0.45, 1 - height / 170) * (0.6 + 0.4 * wide);
  m.shadow = around(110, 185, 0, s, s, j.x * 0.6 + (j.ax + j.bx) / 2, 0);

  // Legs: from the ball to the ankle, with the knee pushed out.
  const legs: [string, string, number, number, number, number, number, number, number][] = [
    ['legA', 'footA', 88, j.ahx, j.ax, j.ay, j.ar, j.akx, j.aky], ['legB', 'footB', 131, j.bhx, j.bx, j.by, j.br, j.bkx, j.bky]];
  for (const [leg, foot, x, hx, fx, fy, fr, kx, ky] of legs) {
    const hipX = atX(squash, x + hx, 148), hipY = atY(squash, x + hx, 148), ax = x + fx, ay = 168 + fy;
    d[leg] = `M${n(hipX)} ${n(hipY)}Q${n((hipX + ax) / 2 + kx)} ${n((hipY + ay) / 2 + ky)} ${n(ax)} ${n(ay)}`;
    m[foot] = around(x, 178, fr, 1, 1, fx, fy);
  }
  o.shoeL = j.side ? 0 : 1; o.shoeS = j.side ? 1 : 0;

  // Arms. The right one is worked out as a left one and mirrored.
  for (let k = 0; k < 2; k++) {
    const right = k === 1, sign = right ? -1 : 1, X = (v: number) => { return right ? 220 - v : v; };
    const hx = X(right ? j.rx : j.lx) + j.x, hy = (right ? j.ry : j.ly) + j.y, turn = right ? j.rr : j.lr;
    const sx0 = X(69 + (right ? j.rsx : j.lsx)), sy0 = 110 + (right ? j.rsy : j.lsy);
    const sx = atX(body, sx0, sy0), sy = atY(body, sx0, sy0);
    const ex = (sx + hx) / 2 + sign * (right ? j.rex : j.lex), ey = (sy + hy) / 2 + (right ? j.rey : j.ley);
    const path = `M${n(sx)} ${n(sy)}Q${n(ex)} ${n(ey)} ${n(hx)} ${n(hy)}`;
    const r = (turn * PI) / 180, co = Math.cos(r), si = Math.sin(r);
    // Mirror, turn about the wrist (40, 88), and carry to the hand.
    const a = sign * co, b = si, c = -sign * si, e = co;
    const glove: M = [a, b, c, e, hx - a * 40 - c * 88, hy - b * 40 - e * 88];
    if (right) m.held = [co, -si, si, co, hx, hy];
    const front = right ? j.rf : j.lf, kind = right ? j.rk : j.lk, id = right ? 'R' : 'L';
    d['armB' + id] = path; d['armF' + id] = path; m['handB' + id] = glove; m['handF' + id] = glove;
    o['armB' + id] = front ? 0 : 1; o['armF' + id] = front ? 1 : 0;
    o['mitt' + id] = kind === 0 ? 1 : 0; o['pointer' + id] = kind === 1 ? 1 : 0; o['grip' + id] = kind === 2 ? 1 : 0;
  }

  // The ends of the headband swing from the knot.
  m.tail1 = around(52, 66, j.t1, 1, 1, 0, 0); m.tail2 = around(52, 74, j.t2, 1, 1, 0, 0);

  // The face slides over the ball; the eye on the far side gets narrower.
  const turnL = Math.max(0, -j.fx) / 60, turnR = Math.max(0, j.fx) / 60;
  // Eyes keep most of their shape while the ball squashes.
  const keepX = Math.pow(wide, -0.75), keepY = Math.pow(j.tall, -0.75);
  m.eyeL = around(88, 95, 0, (1 - turnL) * keepX, Math.max(0.06, j.open) * keepY, j.fx, j.fy);
  m.eyeR = around(139, 95, 0, (1 - turnR) * keepX, Math.max(0.06, j.open) * keepY, j.fx, j.fy);
  o.eyeOpenL = j.eyes === 0 ? 1 : 0; o.eyeOpenR = o.eyeOpenL;
  o.eyeHappy = j.eyes === 1 ? 1 : 0; o.eyeTight = j.eyes === 2 ? 1 : 0; o.eyeSleep = j.eyes === 3 ? 1 : 0;
  const lid = (v: number, side: number, px: number): M => { return around(px, 95, side * j.lidA, 1, 1, j.fx, j.fy - 16 + 24 * v); };
  m.lidL = lid(j.lidL, -1, 88); m.lidR = lid(j.lidR, 1, 139); o.lidL = j.lidL > 0.02 ? 1 : 0; o.lidR = j.lidR > 0.02 ? 1 : 0;
  m.cheekL = around(73, 112, 0, 1 - turnL * 1.6, 1, j.fx * 0.7, j.fy * 0.8);
  m.cheekR = around(154, 112, 0, Math.max(0.05, 1 - turnR * 1.6), 1, j.fx * 0.7, j.fy * 0.8);

  const cx = 113.5 + j.fx + j.mx, my = 113 + j.fy, l = cx - j.mw, rr = cx + j.mw, low = my + j.mk * 0.667 + j.mo;
  d.mouth = `M${n(l)} ${n(my)}Q${n(cx)} ${n(my + j.mk)} ${n(rr)} ${n(my)}C${n(rr - 1)} ${n(low)} ${n(l + 1)} ${n(low)} ${n(l)} ${n(my)}Z`;
  const big = Math.max(0, Math.min(1.1, (j.mo - 10) / 13)) * Math.min(1, j.mw / 14.5) * (j.mw < 10 ? 0 : 1);
  m.tongue = around(114, 131, 0, big, big, cx - 113.5, j.fy + (j.mo - 23) * 0.7); o.tongue = big > 0.5 ? 1 : 0;

  // Extras.
  m.ticks = around(110, 60, 0, 0.75 + 0.25 * j.ticks, 0.75 + 0.25 * j.ticks, j.x, j.y); o.ticks = j.ticks > 0.15 ? 1 : 0;
  m.tickR = around(190, 34, 0, 0.6 + 0.4 * j.tickR, 0.6 + 0.4 * j.tickR, j.x, j.y); o.tickR = j.tickR > 0.15 ? 1 : 0;
  o.board = j.board > 0.5 ? 1 : 0; o.phone = j.phone > 0.5 ? 1 : 0; o.glass = j.glass > 0.5 ? 1 : 0;
  m.bigEye = around(0, -57, 0, 1, Math.max(0.08, j.open), j.fx * 0.35, j.fy * 0.5);
  o.drops = j.drops > 0.5 ? 1 : 0;
  const fall = j.dt;
  m.drop1 = around(170, 61, 0, Math.min(1, fall * 5), Math.min(1, fall * 5), 5 * fall, -8 + 34 * fall * fall);
  const f2 = (fall + 0.5) % 1;
  m.drop2 = around(187, 46, 0, Math.min(1, f2 * 5), Math.min(1, f2 * 5), 9 * f2, -6 + 30 * f2 * f2);
  o.drop1 = fall < 0.86 ? 1 : 0; o.drop2 = f2 < 0.86 ? 1 : 0;
  for (let k = 0; k < 3; k++) {
    const u = (j.zt + k / 3) % 1, size = 0.45 + 0.75 * u, pop = Math.min(1, u * 8) * Math.min(1, (1 - u) * 9);
    m['zed' + k] = around(0, 0, -10 + 8 * Math.sin(u * 7 + k), size * pop, size * pop, 172 + 22 * u + 7 * Math.sin(u * 6.3), 62 - 64 * u);
    o['zed' + k] = j.zed > 0.5 && pop > 0.03 ? 1 : 0;
    const v = track(j.dt, [0.25 + k * 0.32, 0, 0, 0.5 + k * 0.32, 1, 4, 2.1, 1, 0, 2.3 + k * 0.05, 0, 3]), at = [[176, 48, 1], [189, 30, 1.35], [205, 6, 1.9]][k]!;
    m['dot' + k] = around(0, 0, 0, at[2]! * v, at[2]! * v, at[0]!, at[1]!); o['dot' + k] = j.dots > 0.5 && v > 0.03 ? 1 : 0;
  }

  const out = 1 - j.into;
  m.podL = around(50, 97, 0, 1, 1, -30 * out, 4 * out); m.podR = around(171, 97, 0, 1, 1, 30 * out, 4 * out);
  m.slip = around(0, 0, 10 * out, 1, 1, 6 * out, -40 * out);
  const shine = 0.55 + 0.45 * j.gleam;
  m.gleam = around(0, 0, 0, shine, shine, 0, 0); o.gleam = j.gleam > 0.1 ? 1 : 0;
  o.atEars = j.pods > 0.5 || j.spot === 1 ? 1 : 0; o.shorts = j.spot === 2 || j.spot === 5 ? 1 : 0;
  o.atWaist = j.spot === 2 ? 1 : 0; o.atPocket = j.spot === 5 ? 1 : 0; o.sock = j.spot === 3 ? 1 : 0; o.band = j.spot === 4 ? 1 : 0;
  if (j.pods > 0.5) { m.podL = around(0, 0, 0, 1, 1, 0, 0); m.podR = m.podL; }
  return { m, d, o };
}
