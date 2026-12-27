/** Where the plates lie in the gym, and where the camera stands to see them all. Plain numbers, so it can be tested. */

export type Spot = { x: number; z: number };
export type Free = { left: number; right: number; top: number; bottom: number };
/** The parts of a Shot: at, yaw, rise and tall. */
export type Eye = [x: number, y: number, z: number, yaw: number, rise: number, tall: number];

/** Radius of a plate and of the test's, how high the glass lies, from one plate to the next, and the athlete's height. */
export const R = 0.44, BIG = 0.58, TOP = 0.05, STEP = 1.35, TALL = 1.8;
export const radius = (i: number, n: number) => (i === n - 1 ? BIG : R);

/** The curve in the gym. x runs toward the camera's wall, so the trail starts near and swings away to the lamps. */
export const CURVE = { x0: 2.41, z0: -0.81, long: 4.59, amp: 2.52, turns: 1.08, phase: 0.02 };
const curve = (u: number, c: typeof CURVE): Spot => ({ x: c.x0 - c.long * u, z: c.z0 + c.amp * Math.sin(2 * Math.PI * (c.turns * u + c.phase)) });

/** A point of the line between the plates. s counts plates: 1.5 is half way from the second to the third. */
export type Mark = Spot & { s: number };

/** The middles of n plates, the same distance apart, and the line that joins them. */
export function layout(n: number, c = CURVE): { spots: Spot[]; marks: Mark[] } {
  const spots = [curve(0, c)], marks: Mark[] = [{ ...spots[0], s: 0 }];
  let u = 0;
  while (spots.length < n) {
    const last = spots[spots.length - 1], from = u, far = STEP + (spots.length === n - 1 ? BIG - R : 0);
    let p = last;
    while (Math.hypot(p.x - last.x, p.z - last.z) < far) p = curve(u += 0.0005, c);
    for (let k = 1; k <= 24; k++) marks.push({ ...curve(from + ((u - from) * k) / 24, c), s: spots.length - 1 + k / 24 });
    spots.push(p);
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

/** How bad a picture is. Best is: every plate in the free part, none behind another or behind the athlete, and he is big. */
export function cost(e: Eye, spots: Spot[], on: number, w: number, h: number, free: Free) {
  const { plates, feet, head, eye, fov } = picture(e, spots, on, w, h);
  const l = free.left + 24, r = w - free.right - 24, t = free.top + 26, b = h - free.bottom - 48;
  const over = (v: number) => (v > 0 ? v + 8 : 0);
  const high = feet.y - head.y, half = 0.3 * feet.s;
  let bad = over(t - head.y) + over(0.45 * h - high) * 2 + Math.max(0, high - 0.6 * h);
  plates.forEach((p, i) => {
    bad += over(l - p.x + p.rx) + over(p.x + p.rx - r) + over(t - p.y + p.ry) + over(p.y + p.ry - b);
    // How much of this plate he covers.
    const hide = Math.min(half + p.rx - Math.abs(p.x - feet.x), 2 * p.rx);
    if (i !== on && p.y < feet.y && hide > 0 && p.y > head.y - p.ry) bad += hide * 0.8;
    for (let j = 0; j < i; j++) { const o = plates[j], q = Math.hypot((p.x - o.x) / (p.rx + o.rx), (p.y - o.y) / (p.ry + o.ry)); if (q < 1.15) bad += (1.15 - q) * 120; }
  });
  if (eye.y > 5 || Math.abs(eye.z) > 6.8 || eye.x > 7.85) bad += 400;
  return bad + Math.max(0, fov - 44) * 6 + Math.abs(e[3] - 1.25) * 40 + Math.abs(e[4] - 0.36) * 60;
}

/** Finds the camera for the athlete on plate `on`: a walk downhill from a few starts, always with the same answer. */
export function solve(spots: Spot[], on: number, w: number, h: number, free: Free): { eye: Eye; bad: number } {
  let best: Eye = [0, 0, 0, 0, 0, 0], low = Infinity;
  const mid = { x: 0, z: 0 };
  for (const p of spots) { mid.x += p.x / spots.length; mid.z += p.z / spots.length; }
  for (const yaw of [1, 1.25, 1.5]) for (const back of [0.4, 0.9]) {
    let e: Eye = [mid.x + (spots[on].x - mid.x) * back, 0.8, mid.z + 1, yaw, 0.36, 4.4], c = cost(e, spots, on, w, h, free);
    const step = [0.5, 0.3, 0.5, 0.15, 0.08, 0.5];
    for (let round = 0; round < 60; round++) {
      let won = false;
      for (let k = 0; k < 6; k++) for (const s of [1, -1]) {
        const q = [...e] as Eye; q[k] += step[k] * s;
        if (q[5] < 1.5 || q[4] < 0.12 || q[4] > 0.62 || q[1] < -1 || q[1] > 2) continue;
        const v = cost(q, spots, on, w, h, free);
        if (v < c) { e = q; c = v; won = true; }
      }
      if (!won) for (let k = 0; k < 6; k++) step[k] *= 0.6;
    }
    if (c < low) { low = c; best = e; }
  }
  return { eye: best, bad: low };
}
