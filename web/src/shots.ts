// Which moments of a movement Astra gets to see, and how the pictures lie on a sheet. For the server and for the page.

/** Milliseconds from the first picture of the film. */
export interface MoveTimes { start?: number; bottom?: number; takeoff?: number; top?: number; land?: number; end?: number }
export interface Shot { t: number; what: string }

/** Which moments to show, in ms from the first frame. Without good times, evenly spread. A film that ends early shows what it has. */
export function plan({ bottom: dip = -1, takeoff = -1, top = -1, land = -1 }: MoveTimes, lengthMs: number): { measured: boolean; shots: Shot[] } {
  const last = lengthMs - 1;
  if (!(0 < takeoff && takeoff < top && top < land && top <= last)) return even(lengthMs);
  const bottom = dip >= 0 && dip < takeoff ? dip : Math.max(0, takeoff - 300);
  const mix = (a: number, b: number, k: number) => a + (b - a) * k;
  const shots = ([
    [bottom - 350, 'before the dip'], [bottom - 150, 'going down'], [bottom, 'bottom of the dip'],
    [mix(bottom, takeoff, 0.4), 'pushing up'], [mix(bottom, takeoff, 0.75), 'pushing up'], [takeoff, 'leaving the ground'],
    [mix(takeoff, top, 0.5), 'rising'], [top, 'top'], [mix(top, land, 0.4), 'coming down'], [mix(top, land, 0.75), 'just before landing'],
    [land, 'landing'], [land + 130, 'after landing'], [land + 300, 'after landing'], [land + 600, 'after landing'],
  ] as [number, string][]).filter(([t]) => t <= last + 40).map(([t, what]) => ({ t: Math.round(Math.min(Math.max(t, 0), last)), what }));
  return { measured: true, shots };
}

const even = (lengthMs: number) => ({ measured: false, shots: Array.from({ length: 14 }, (_, i) => ({ t: Math.round((i + 0.5) * lengthMs / 14), what: '' })) });

/** The same for a movement that stays on the floor: each named moment, and a little before and after. */
export function around(named: Shot[], lengthMs: number): { measured: boolean; shots: Shot[] } {
  const last = lengthMs - 1, inside = named.filter((s) => s.t >= 0 && s.t <= last);
  if (inside.length < 2 || inside.some((s, i) => i > 0 && s.t <= inside[i - 1].t)) return even(lengthMs);
  return { measured: true, shots: [{ t: Math.max(0, inside[0].t - 250), what: 'before' }, ...inside, { t: Math.min(last, inside.at(-1)!.t + 400), what: 'after' }] };
}

/** Measured on ten films: 36 small pictures show Astra more than 14 big ones, and take no longer. */
export const MANY = 36, ACROSS = 4, DOWN = 3, SIZE = 384;
/** Fills the widest gaps, until Astra can follow the body as in a film. A camera with fewer pictures gives fewer. */
export function closer({ measured, shots }: { measured: boolean; shots: Shot[] }): { measured: boolean; shots: Shot[] } {
  const all = [...shots];
  while (all.length < MANY) {
    let w = 1;
    for (let i = 2; i < all.length; i++) if (all[i].t - all[i - 1].t > all[w].t - all[w - 1].t) w = i;
    all.splice(w, 0, { t: Math.round((all[w - 1].t + all[w].t) / 2), what: '' });
  }
  return { measured, shots: all };
}

/** White between two pictures on a sheet, and around them. */
export const GAP = 8;

/** The part of the picture where something moves, with room around it. The whole picture when the camera moves too. */
export function movingBox(gray: Uint8Array, w: number, h: number, frames: number) {
  const lo = new Uint8Array(w * h).fill(255);
  const hi = new Uint8Array(w * h);
  for (let f = 0; f < frames; f++) for (let i = 0, o = f * w * h; i < w * h; i++) { const v = gray[o + i]; if (v < lo[i]) lo[i] = v; if (v > hi[i]) hi[i] = v; }
  const cols = new Uint16Array(w);
  const rows = new Uint16Array(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (hi[y * w + x] - lo[y * w + x] > 40) { cols[x]++; rows[y]++; }
  const ends = (a: Uint16Array) => { const on = [...a.keys()].filter((i) => a[i] >= 3); return on.length ? [on[0], on.at(-1)! + 1] : null; };
  const x = ends(cols);
  const y = ends(rows);
  if (!x || !y) return { x: 0, y: 0, w: 1, h: 1 };
  const px = 0.06 * w;
  const py = 0.08 * h;
  const x0 = Math.max(0, x[0] - px) / w;
  const y0 = Math.max(0, y[0] - py) / h;
  return { x: x0, y: y0, w: Math.min(1, (x[1] + px) / w) - x0, h: Math.min(1, (y[1] + py) / h) - y0 };
}
