/** Where the plates lie in the gym, and where the camera stands to see them all. Plain numbers, so it can be tested. */

export type Spot = { x: number; z: number };
export type Free = { left: number; right: number; top: number; bottom: number };
/** The parts of a Shot: at, yaw, rise and tall. */
export type Eye = [x: number, y: number, z: number, yaw: number, rise: number, tall: number];

/** Radius of a plate and of the test's, how high the glass lies, from one plate to the next, and the athlete's height. */
export const R = 0.44, BIG = 0.58, TOP = 0.05, STEP = 1.36, TALL = 1.8;
export const radius = (i: number, n: number) => (i === n - 1 ? BIG : R);

/** The curve in the gym. x runs toward the camera's wall, so the trail starts near and swings away to the lamps. */
export const CURVE = { x0: 3.89, z0: 0.78, long: 4.45, amp: 2.15, turns: 1.251, phase: 0.014, lean: -0.21 };
const curve = (u: number, c: typeof CURVE): Spot => ({ x: c.x0 - c.long * u, z: c.z0 + c.lean * u + c.amp * Math.sin(2 * Math.PI * (c.turns * u + c.phase)) });

/** A point of the line between the plates. s counts plates: 1.5 is half way from the second to the third. */
export type Mark = Spot & { s: number };

/** The middles of n plates, the same distance apart, and a smooth line through them. */
export function layout(n: number, c = CURVE, step = STEP): { spots: Spot[]; marks: Mark[] } {
  const spots = [curve(0, c)], marks: Mark[] = [];
  let u = 0;
  while (spots.length < n) {
    const last = spots[spots.length - 1], far = step + (spots.length === n - 1 ? BIG - R : 0);
    let p = last;
    while (Math.hypot(p.x - last.x, p.z - last.z) < far) p = curve(u += 0.0005, c);
    spots.push(p);
  }
  const at = (i: number) => spots[Math.min(n - 1, Math.max(0, i))];
  for (let i = 0; i < n - 1; i++) for (let k = i ? 1 : 0; k <= 24; k++) {
    const t = k / 24, bend = (g: (p: Spot) => number) => { const [a, b, d, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)].map(g); return b + (t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a)))) / 2; };
    marks.push({ x: bend((p) => p.x), z: bend((p) => p.z), s: i + t });
  }
  return { spots, marks };
}

const TAN = Math.tan(Math.PI / 12), WALL = { x: 7.8, z: 7 };

/** The same sums as CourtStage does for a Shot: gives a point in the gym its place in the picture, in pixels, and s, the pixels in a metre there. */
export function lens([x, y, z, yaw, rise, tall]: Eye, w: number, h: number) {
  const far = tall / 2 / TAN, d = Math.min(far, (WALL.x - x) / Math.max(0.01, Math.sin(yaw)), WALL.z / Math.max(0.01, Math.cos(yaw)));
  const flat = Math.cos(rise) * d, cx = x + Math.sin(yaw) * flat, cy = Math.max(0.16, y + Math.sin(rise) * d), cz = z + Math.cos(yaw) * flat, k = (h / 2) * (d / far) / TAN;
  let fx = x - cx, fy = y - cy, fz = z - cz;
  const l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
  const g = Math.hypot(fx, fz), rx = -fz / g, rz = fx / g, ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
  const see = (px: number, py: number, pz: number) => {
    const a = px - cx, b = py - cy, c = pz - cz, s = k / Math.max(0.05, a * fx + b * fy + c * fz);
    return { x: w / 2 + (a * rx + c * rz) * s, y: h / 2 - (a * ux + b * uy + c * uz) * s, s };
  };
  return { see, eye: { x: cx, y: cy, z: cz }, fov: (Math.atan((TAN * far) / d) * 360) / Math.PI };
}

/** What the picture looks like: every plate as an oval, and the athlete's feet and head. */
export function picture(e: Eye, spots: Spot[], on: number, w: number, h: number) {
  const { see, eye, fov } = lens(e, w, h), n = spots.length;
  const plates = spots.map((p, i) => { const c = see(p.x, TOP, p.z), rx = radius(i, n) * c.s; return { ...c, rx, ry: (rx * (eye.y - TOP)) / Math.hypot(eye.x - p.x, eye.y - TOP, eye.z - p.z) }; });
  return { plates, feet: plates[on], head: see(spots[on].x, TOP + TALL, spots[on].z), eye, fov };
}

/** How large a name is written, 1 beside the athlete, and half the room it may need, in pixels. */
export const size = (s: number) => Math.min(1.08, Math.max(0.74, 0.5 + s / 420));
export const NAME = { half: [112, 84, 96], high: 44 }; // half a name's width with its stars, alone, with its lock

type Seen = ReturnType<typeof picture>;
/** How much two boxes lie over each other, each a middle, a top and half a width: the smaller of the two overlaps. */
const clash = (ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number) => Math.max(0, Math.min(aw + bw - Math.abs(ax - bx), Math.min(ay + ah, by + bh) - Math.max(ay, by)));
/** How deep a box lies over the oval of a plate, in pixels. */
const covers = (x: number, y: number, half: number, high: number, o: Seen['plates'][number]) => Math.max(0, 1.13 - Math.hypot(Math.max(0, Math.abs(x - o.x) - half) / o.rx, Math.max(0, y - o.y, o.y - y - high) / o.ry)) * o.ry;

/**
 * Where each name sits, seen from the camera and counted in plates: `at` to the side, `down` toward the camera. It hugs the front of its own plate,
 * a little to one side when that keeps it clear of the athlete, other plates and other names.
 */
export function names({ plates, feet, head }: Seen, on: number, l: number, r: number, fine = false) {
  type Name = { x: number; y: number; half: number; high: number; at: number; down: number; bad: number };
  const set: Name[] = [], steps = fine ? 8 : 3;
  // On the screen three times, so the first names can make room for the last ones.
  for (let turn = 0; turn < (fine ? 3 : 1); turn++) for (const [i, p] of plates.entries()) {
    const k = size(p.s), half = NAME.half[i < on ? 0 : i === on ? 1 : 2] * k, high = NAME.high * k;
    let best: Name | null = null;
    for (let q = -steps; q <= steps; q++) {
      const a = (q / steps) * 1.35, side = Math.sin(a), at = (side * (p.rx + half * side * side * 0.8)) / p.rx, down = Math.cos(a) - (high / 2 / p.ry) * side * side;
      const x = p.x + at * p.rx, y = p.y + p.ry * down + 5;
      let bad = 9 * a * a + Math.max(0, l - x + half) + Math.max(0, x + half - r) + covers(x, y, half, high, p) * 0.3;
      if (i !== on) bad += clash(x, y, half, high, feet.x, head.y, 0.27 * feet.s, feet.y - head.y) * 2;
      plates.forEach((o, j) => { if (j !== i) bad += covers(x, y, half, high, o) * 2 + (Math.abs(x - o.x) < o.rx * 0.9 && y > o.y && y < o.y + o.ry + high ? 40 : 0); }); // in front of another plate it would seem to be that one's name
      set.forEach((o, j) => { const c = j === i ? 0 : clash(x, y, half, high, o.x, o.y, o.half, o.high); if (c) bad += 14 + c * 3; });
      if (!best || bad < best.bad) best = { x, y, half, high, at, down, bad };
    }
    set[i] = best!;
  }
  return set;
}

/** How bad a picture is. Best is: every plate and name in the free part, none behind another or behind the athlete, and he is big. Stops early once it is worse than `limit`. */
export function cost(e: Eye, spots: Spot[], on: number, w: number, h: number, free: Free, limit = Infinity) {
  const p0 = picture(e, spots, on, w, h), { plates, feet, head, eye, fov } = p0;
  const l = free.left + 16, r = w - free.right - 8, t = free.top + 10, b = h - free.bottom - 8;
  const over = (v: number) => (v > 0 ? v + 8 : 0);
  const high = feet.y - head.y, half = 0.27 * feet.s;
  // With a lot of words under him there is less room, and then he is smaller: his head must stay in the picture.
  const least = Math.min(0.48 * h, 0.8 * (b - t));
  let bad = over(t - head.y) * 3 + over(Math.max(feet.x, head.x + 0.05 * feet.s) + half - r) * 2 + over(least - high) * 2 + Math.max(0, high - 0.58 * h);
  plates.forEach((p, i) => {
    bad += over(l - p.x + p.rx) + over(p.x + p.rx - r) + over(t - p.y + p.ry);
    if (i !== on && p.y < feet.y && p.y + p.ry > head.y) bad += Math.max(0, Math.min(half + p.rx - Math.abs(p.x - feet.x), 2 * p.rx)) * 1.1; // he hides this much of it
    for (let j = 0; j < i; j++) { const o = plates[j], q = Math.hypot((p.x - o.x) / (p.rx + o.rx), (p.y - o.y) / (p.ry + o.ry)); if (q < 1.15) bad += (1.15 - q) * 120; }
  });
  if (eye.y > 5 || Math.abs(eye.z) > 6.8 || eye.x > 7.85) bad += 400;
  bad += Math.max(0, fov - 48) * 6 + Math.abs(e[3] - 1.1) * 25 + Math.max(0, e[3] - 1.25) * 260 + Math.abs(e[4] - 0.38) * 50;
  if (bad < limit) for (const n of names(p0, on, l, r)) bad += n.bad * 0.8 + over(n.y + n.high - b);
  return bad;
}

/** Finds the camera for the athlete on plate `on`: a walk downhill from a few starts, always with the same answer. */
export function solve(spots: Spot[], on: number, w: number, h: number, free: Free): { eye: Eye; bad: number } {
  let best: Eye = [0, 0, 0, 0, 0, 0], low = Infinity;
  const mid = { x: 0, z: 0 };
  for (const p of spots) { mid.x += p.x / spots.length; mid.z += p.z / spots.length; }
  for (const yaw of [0.6, 0.9, 1.2]) for (const back of [0.4, 0.9]) {
    let e: Eye = [mid.x + (spots[on].x - mid.x) * back, 0.8, mid.z + 1, yaw, 0.36, 4.4], c = cost(e, spots, on, w, h, free);
    const step = [0.5, 0.3, 0.5, 0.15, 0.08, 0.5];
    for (let round = 0; round < 60; round++) {
      let won = false;
      for (let k = 0; k < 6; k++) for (const s of [1, -1]) {
        const q = [...e] as Eye; q[k] += step[k] * s;
        if (q[5] < 1.5 || q[4] < 0.12 || q[4] > 0.62 || q[1] < -1 || q[1] > 2) continue;
        const v = cost(q, spots, on, w, h, free, c);
        if (v < c) { e = q; c = v; won = true; }
      }
      if (round > 11 && c > low * 1.6 + 60) break; // another start is far ahead
      if (!won) { if (step[0] < 0.004) break; for (let k = 0; k < 6; k++) step[k] *= 0.6; }
    }
    if (c < low) { low = c; best = e; }
  }
  return { eye: best, bad: low };
}
