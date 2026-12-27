// Cuts the film of one try into the pictures that matter, on a few sheets. The ChatGPT sign-in takes pictures and no film.
import { join } from 'node:path';
import { run } from './run';

/** Milliseconds from the first picture of the film. */
export interface MoveTimes { start?: number; bottom?: number; takeoff?: number; top?: number; land?: number; end?: number }
export interface Shot { t: number; what: string }
export interface Picture { n: number; t: number; what: string }
export interface CutFilm {
  sheets: { file: string; pictures: Picture[] }[];
  pictures: Picture[];
  /** False when the times were missing or impossible: then the pictures are spread evenly over the film. */
  measured: boolean;
}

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
  return { measured: true, shots: [{ t: Math.max(0, inside[0].t - 250), what: 'before' }, ...inside, { t: Math.min(last, inside.at(-1)!.t + 250), what: 'after' }] };
}

/** Measured on ten films: 36 small pictures show Astra more than 14 big ones, and take no longer. */
const MANY = 36, ACROSS = 4, DOWN = 3, SIZE = 384;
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

const SMALL = 160;
/** Only plain movie files: no playlists, no network. */
const IN = ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-f', 'mov'];
/** A film from a phone can lie on its side, with a note that says how to turn it. */
const TURN: Record<string, string> = { 90: ',transpose=cclock', '-90': ',transpose=clock', 270: ',transpose=clock', '-270': ',transpose=cclock', 180: ',hflip,vflip', '-180': ',hflip,vflip' };

/** Reads clip.mp4 in `dir`, writes the sheets there and says what is on each. `choose` gets the length of the film. */
export async function cutFilm(dir: string, choose: (lengthMs: number) => { measured: boolean; shots: Shot[] }, signal: AbortSignal): Promise<CutFilm> {
  const clip = join(dir, 'clip.mp4');
  const probe: { packets?: { pts_time: string }[]; streams?: { side_data_list?: { rotation?: number }[] }[] } = JSON.parse(String(await run('ffprobe', [...IN, '-select_streams', 'v:0', '-show_entries', 'packet=pts_time:stream_side_data=rotation', '-of', 'json', clip], { signal })));
  const pts = (probe.packets ?? []).map((p) => parseFloat(p.pts_time) * 1000).filter(Number.isFinite).sort((a, b) => a - b);
  const at = pts.map((t) => t - pts[0]);
  if (at.length < 5) throw new Error('no film');
  const { measured, shots } = choose(at.at(-1)! + 1);
  const used = new Set<number>();
  const pictures: Picture[] = [];
  // The named moments choose first.
  for (const s of [...shots].sort((a, b) => +!a.what - +!b.what)) {
    let n = 0;
    for (let i = 1; i < at.length; i++) if (Math.abs(at[i] - s.t) < Math.abs(at[n] - s.t)) n = i;
    if (!used.has(n)) { used.add(n); pictures.push({ n, t: Math.round(at[n]), what: s.what }); }
  }
  pictures.sort((a, b) => a.n - b.n);

  // A film can have up to 240 pictures a second, so it is read once, and only as far as the last picture we want.
  // Turning comes after choosing, because turning every picture takes longer than reading it.
  const turn = TURN[probe.streams?.[0]?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? ''] ?? '';
  await run('ffmpeg', [...IN, '-noautorotate', '-i', clip, '-map', '0:v:0', '-fps_mode', 'passthrough',
    '-vf', `select='${pictures.map((p) => `eq(n\\,${p.n})`).join('+')}'${turn}`,
    '-frames:v', String(pictures.length), '-q:v', '2', join(dir, 'p%02d.jpg')], { signal });
  const all = ['-v', 'error', '-start_number', '1', '-i', join(dir, 'p%02d.jpg')];
  const small = await run('ffmpeg', [...all, '-vf', `scale=${SMALL}:${SMALL},format=gray`, '-f', 'rawvideo', '-'], { signal });
  const box = movingBox(small, SMALL, SMALL, pictures.length);

  const each = ACROSS * DOWN;
  await run('ffmpeg', [...all, '-vf',
    `crop=iw*${box.w.toFixed(4)}:ih*${box.h.toFixed(4)}:iw*${box.x.toFixed(4)}:ih*${box.y.toFixed(4)},scale=${SIZE}:${SIZE}:force_original_aspect_ratio=decrease,tile=${ACROSS}x${DOWN}:padding=8:color=white`,
    '-q:v', '3', join(dir, 'sheet%d.jpg')], { signal });
  const sheets = Array.from({ length: Math.ceil(pictures.length / each) }, (_, k) => ({ file: join(dir, `sheet${k + 1}.jpg`), pictures: pictures.slice(k * each, (k + 1) * each) }));
  return { sheets, pictures, measured };
}
