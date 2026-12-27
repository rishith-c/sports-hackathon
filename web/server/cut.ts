// Cuts the film of one jump into the pictures that matter, as two sheets. Codex shows Astra only 3 to 5 pictures a second
// of a film, and a jump is in the air for about half a second, so we choose the pictures.
import { join } from 'node:path';
import { run } from './run';

/** Milliseconds from the first picture of the film. */
export interface JumpTimes { bottom?: number; takeoff?: number; top?: number; land?: number }
export interface Picture { n: number; t: number; what: string }
export interface CutFilm {
  sheets: { file: string; pictures: Picture[] }[];
  pictures: Picture[];
  /** False when the times were missing or impossible: then the pictures are spread evenly over the film. */
  measured: boolean;
}

/** Which moments to show, in ms from the first frame. Without good times, evenly spread. A film that ends early shows what it has. */
export function plan({ bottom: dip = -1, takeoff = -1, top = -1, land = -1 }: JumpTimes, lengthMs: number): { measured: boolean; shots: { t: number; what: string }[] } {
  const last = lengthMs - 1;
  if (!(0 < takeoff && takeoff < top && top < land && top <= last)) {
    const n = 14;
    return { measured: false, shots: Array.from({ length: n }, (_, i) => ({ t: Math.round((i + 0.5) * lengthMs / n), what: '' })) };
  }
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

/** Reads clip.mp4 in `dir`, writes the sheets there and says what is on each. */
export async function cutFilm(dir: string, times: JumpTimes, signal: AbortSignal): Promise<CutFilm> {
  const clip = join(dir, 'clip.mp4');
  const probe: { packets?: { pts_time: string }[]; streams?: { side_data_list?: { rotation?: number }[] }[] } = JSON.parse(String(await run('ffprobe', [...IN, '-select_streams', 'v:0', '-show_entries', 'packet=pts_time:stream_side_data=rotation', '-of', 'json', clip], { signal })));
  const pts = (probe.packets ?? []).map((p) => parseFloat(p.pts_time) * 1000).filter(Number.isFinite).sort((a, b) => a - b);
  const at = pts.map((t) => t - pts[0]);
  if (at.length < 5) throw new Error('no film');
  const { measured, shots } = plan(times, at.at(-1)! + 1);
  const used = new Set<number>();
  const pictures: Picture[] = [];
  for (const s of shots) {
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

  // Two sheets, each picture up to 512 points on its long side.
  const half = Math.ceil(pictures.length / 2);
  await run('ffmpeg', [...all, '-vf',
    `crop=iw*${box.w.toFixed(4)}:ih*${box.h.toFixed(4)}:iw*${box.x.toFixed(4)}:ih*${box.y.toFixed(4)},scale=512:512:force_original_aspect_ratio=decrease,tile=4x2:nb_frames=${half}:padding=8:color=white`,
    '-q:v', '3', join(dir, 'sheet%d.jpg')], { signal });
  const sheets = [pictures.slice(0, half), pictures.slice(half)].map((g, k) => ({ file: join(dir, `sheet${k + 1}.jpg`), pictures: g }));
  return { sheets, pictures, measured };
}
