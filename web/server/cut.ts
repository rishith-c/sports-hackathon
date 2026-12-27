// Cuts the film of one try into the pictures that matter, on a few sheets. The ChatGPT sign-in takes pictures and no film.
import { join } from 'node:path';
import { ACROSS, DOWN, GAP, movingBox, SIZE, type Shot } from '../src/shots';
import { run } from './run';

export { around, closer, movingBox, plan, type MoveTimes, type Shot } from '../src/shots';

export interface Picture { n: number; t: number; what: string }
export interface CutFilm {
  sheets: { file: string; pictures: Picture[] }[];
  pictures: Picture[];
  /** False when the times were missing or impossible: then the pictures are spread evenly over the film. */
  measured: boolean;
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
    `crop=iw*${box.w.toFixed(4)}:ih*${box.h.toFixed(4)}:iw*${box.x.toFixed(4)}:ih*${box.y.toFixed(4)},scale=${SIZE}:${SIZE}:force_original_aspect_ratio=decrease,tile=${ACROSS}x${DOWN}:padding=${GAP}:color=white`,
    '-q:v', '3', join(dir, 'sheet%d.jpg')], { signal });
  const sheets = Array.from({ length: Math.ceil(pictures.length / each) }, (_, k) => ({ file: join(dir, `sheet${k + 1}.jpg`), pictures: pictures.slice(k * each, (k + 1) * each) }));
  return { sheets, pictures, measured };
}
