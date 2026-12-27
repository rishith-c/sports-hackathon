// Cuts a jump film into the pictures that matter, as a few sheets. Codex gives Astra only 3 or 4 pictures
// a second of a video file, and a jump is in the air for about half a second, so we choose the pictures.
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const running = new Set();
/** For when the server itself stops. */
export const stopAll = () => { for (const kill of running) kill(); };

/** Runs a program and gives back what it wrote. Kills it, and everything it started, when the signal fires. */
export function run(cmd, args, { cwd, input, signal, env, max = 64e6 } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    // Its own process group, because codex is a script that starts the real program.
    const p = spawn(cmd, args, { cwd, env, detached: true, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    const out = [];
    let size = 0;
    let err = '';
    const kill = () => { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* already gone */ } };
    running.add(kill);
    const over = () => { running.delete(kill); signal?.removeEventListener('abort', kill); };
    signal?.addEventListener('abort', kill, { once: true });
    p.stdout.on('data', (b) => { size += b.length; if (size > max) kill(); else out.push(b); });
    p.stderr.on('data', (b) => { if (err.length < 4000) err += b; });
    p.on('error', (e) => { over(); reject(e); });
    p.on('close', (code) => {
      over();
      if (signal?.aborted) reject(signal.reason);
      else if (code !== 0) reject(Object.assign(new Error(`${cmd} stopped with ${code}`), { stderr: err }));
      else resolve(Buffer.concat(out));
    });
    if (input !== undefined) { p.stdin.on('error', () => {}); p.stdin.end(input); }
  });
}

/** Which moments to show, in ms from the first frame. Without good times from the phone, evenly spread. */
export function plan(times, lengthMs) {
  const { takeoff, top, land } = times ?? {};
  const last = lengthMs - 1;
  const good = [takeoff, top, land].every(Number.isFinite) && 0 < takeoff && takeoff < top && top < land && land <= last;
  if (!good) {
    const n = 14;
    return { measured: false, shots: Array.from({ length: n }, (_, i) => ({ t: Math.round((i + 0.5) * lengthMs / n), what: '' })) };
  }
  const bottom = times.bottom >= 0 && times.bottom < takeoff ? times.bottom : Math.max(0, takeoff - 300);
  const mix = (a, b, k) => a + (b - a) * k;
  const shots = [
    [bottom - 350, 'before the dip'], [bottom - 150, 'going down'], [bottom, 'bottom of the dip'],
    [mix(bottom, takeoff, 0.4), 'pushing up'], [mix(bottom, takeoff, 0.75), 'pushing up'], [takeoff, 'leaving the ground'],
    [mix(takeoff, top, 0.5), 'rising'], [top, 'top'], [mix(top, land, 0.4), 'coming down'], [mix(top, land, 0.75), 'just before landing'],
    [land, 'landing'], [land + 130, 'after landing'], [land + 300, 'after landing'], [land + 600, 'after landing'],
  ].map(([t, what]) => ({ t: Math.round(Math.min(Math.max(t, 0), last)), what }));
  return { measured: true, shots };
}

/** The part of the picture where something moves, with room around it. The whole picture when the camera moves too. */
export function movingBox(gray, w, h, frames) {
  const lo = new Uint8Array(w * h).fill(255);
  const hi = new Uint8Array(w * h);
  for (const f of frames) for (let i = 0, o = f * w * h; i < w * h; i++) { const v = gray[o + i]; if (v < lo[i]) lo[i] = v; if (v > hi[i]) hi[i] = v; }
  const cols = new Uint16Array(w);
  const rows = new Uint16Array(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (hi[y * w + x] - lo[y * w + x] > 40) { cols[x]++; rows[y]++; }
  const ends = (a) => { const on = [...a.keys()].filter((i) => a[i] >= 3); return on.length ? [on[0], on.at(-1) + 1] : null; };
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
/** A phone film can lie on its side, with a note that says how to turn it. */
const TURN = { 90: ',transpose=cclock', '-90': ',transpose=clock', 270: ',transpose=clock', '-270': ',transpose=cclock', 180: ',hflip,vflip', '-180': ',hflip,vflip' };

/** Reads clip.mp4 in `dir`, writes the sheets there and says what is on each. */
export async function cutFilm(dir, times, signal) {
  const clip = join(dir, 'clip.mp4');
  const probe = JSON.parse(await run('ffprobe', [...IN, '-select_streams', 'v:0', '-show_entries', 'packet=pts_time:stream_side_data=rotation', '-of', 'json', clip], { signal }));
  const pts = (probe.packets ?? []).map((p) => parseFloat(p.pts_time) * 1000).filter(Number.isFinite).sort((a, b) => a - b);
  const at = pts.map((t) => t - pts[0]);
  if (at.length < 5) throw new Error('no film');
  const { measured, shots } = plan(times, at.at(-1) + 1);
  const used = new Set();
  const pictures = [];
  for (const s of shots) {
    let n = 0;
    for (let i = 1; i < at.length; i++) if (Math.abs(at[i] - s.t) < Math.abs(at[n] - s.t)) n = i;
    if (!used.has(n)) { used.add(n); pictures.push({ n, t: Math.round(at[n]), what: s.what }); }
  }
  pictures.sort((a, b) => a.n - b.n);

  // A phone films at up to 240 pictures a second, so the film is read once, and only as far as the last picture we want.
  // Turning comes after choosing, because turning every picture takes longer than reading it.
  const turn = TURN[probe.streams?.[0]?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation] ?? '';
  await run('ffmpeg', [...IN, '-noautorotate', '-i', clip, '-map', '0:v:0', '-fps_mode', 'passthrough',
    '-vf', `select='${pictures.map((p) => `eq(n\\,${p.n})`).join('+')}'${turn}`,
    '-frames:v', String(pictures.length), '-q:v', '2', join(dir, 'p%02d.jpg')], { signal });
  const all = ['-v', 'error', '-start_number', '1', '-i', join(dir, 'p%02d.jpg')];
  const small = await run('ffmpeg', [...all, '-vf', `scale=${SMALL}:${SMALL},format=gray`, '-f', 'rawvideo', '-'], { signal });
  const box = movingBox(small, SMALL, SMALL, pictures.map((_, i) => i));

  // Two sheets, each picture up to 512 points on its long side.
  const half = Math.ceil(pictures.length / 2);
  await run('ffmpeg', [...all, '-vf',
    `crop=iw*${box.w.toFixed(4)}:ih*${box.h.toFixed(4)}:iw*${box.x.toFixed(4)}:ih*${box.y.toFixed(4)},scale=512:512:force_original_aspect_ratio=decrease,tile=4x2:nb_frames=${half}:padding=8:color=white`,
    '-q:v', '3', join(dir, 'sheet%d.jpg')], { signal });
  const sheets = [pictures.slice(0, half), pictures.slice(half)].map((g, k) => ({ file: join(dir, `sheet${k + 1}.jpg`), pictures: g }));
  return { sheets, pictures, measured };
}
