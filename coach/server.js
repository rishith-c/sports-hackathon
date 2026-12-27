// The coach: a small server on this Mac. A phone sends one jump film, Astra looks at it, the phone gets a CoachNote back.
// Nothing is kept. The film, its pictures and the answer are gone as soon as the answer is sent.
import { createServer } from 'node:http';
import { randomInt, timingSafeEqual } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readdirSync, rmSync } from 'node:fs';
import { hostname, networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { askAstra, astraState, check } from './astra.js';
import { cutFilm, stopAll } from './film.js';

export const PORT = 8791;
const MAX_FILM = 20 * 1024 * 1024;
/** Clips waiting behind the one Astra is looking at. */
const MAX_WAITING = 3;
/** From the moment a film is here, waiting in line included. An iPhone gives up after 60 s without a word. */
const MAX_MS = 50_000;
/** Wrong codes from one phone before it has to wait a minute. */
const MAX_WRONG = 5;
const TEMP = 'somatic-coach-';

const REASONS = {
  'wrong-code': [401, 'That code does not match the one on the Mac.'],
  'too-many': [429, 'Too many wrong codes. Wait a minute, then try again.'],
  'bad-request': [400, 'The Mac did not understand this clip.'],
  'too-big': [413, 'This film is too big to send. Film a shorter one.'],
  busy: [503, 'Astra has a line of clips waiting. Try again in a minute.'],
  'too-slow': [504, 'Astra took too long this time. Try again.'],
  'astra-off': [503, 'Astra is not signed in on the Mac.'],
  failed: [502, 'Astra could not answer this time. Try again.'],
};
class No extends Error { constructor(why) { super(why); this.why = why; } }

const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Reads the header that says what the film is. Only what we know, nothing else. */
export function readJob(header) {
  if (typeof header !== 'string' || header.length > 6000) throw new No('bad-request');
  let j;
  try { j = JSON.parse(header); } catch { throw new No('bad-request'); }
  if (!j || typeof j !== 'object' || (j.exercise !== 'broadjump' && j.exercise !== 'highjump')) throw new No('bad-request');
  const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, finite(o?.[k])]).filter(([, v]) => v !== null));
  return {
    exercise: j.exercise,
    // Angle brackets go, so the goal cannot close its own marks in the prompt.
    goal: String(j.goal ?? '').replace(/[\u0000-\u001f\u007f<>]+/g, ' ').trim().slice(0, 200) || 'jump better',
    times: pick(j.times, ['bottom', 'takeoff', 'top', 'land']),
    numbers: pick(j.numbers, ['heightCm', 'distanceCm', 'flightMs', 'lowAngle', 'extendAngle', 'armSwing', 'takeoffAngle', 'landAngle', 'downMs', 'upMs', 'impact']),
  };
}

function readFilm(req) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > MAX_FILM) return reject(new No('too-big'));
    const parts = [];
    let size = 0;
    req.on('data', (b) => { size += b.length; if (size > MAX_FILM) { parts.length = 0; reject(new No('too-big')); } else parts.push(b); });
    req.on('end', () => {
      const film = Buffer.concat(parts);
      if (film.length < 1000 || film.toString('latin1', 4, 8) !== 'ftyp') reject(new No('bad-request')); else resolve(film);
    });
    req.on('error', reject);
    req.on('close', () => reject(new Error('gone')));
  });
}

/** Real work for one clip, in its own empty folder. */
async function coach(film, job, signal) {
  const dir = await mkdtemp(join(tmpdir(), TEMP));
  try {
    await writeFile(join(dir, 'clip.mp4'), film);
    const cut = await cutFilm(dir, job.times, signal).catch((e) => { throw signal.aborted ? e : new No('bad-request'); });
    for (let left = 2; ; left--) {
      // A second try only when Astra's words broke a rule, never when the time is up.
      try { return check(await askAstra(dir, job, cut, { signal }), cut); } catch (e) { if (left === 1 || signal.aborted || e.stderr !== undefined) throw e; }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function makeServer({ code, work = coach, state = astraState, log = console.log }) {
  const wrong = new Map();
  let line = Promise.resolve();
  let inLine = 0;
  let known = { at: 0, is: Promise.resolve('ready') };
  const astra = () => { if (Date.now() - known.at > 15_000) known = { at: Date.now(), is: state() }; return known.is; };

  const allow = (req) => {
    const who = req.socket.remoteAddress ?? '';
    const w = wrong.get(who);
    if (w && w.until > Date.now()) throw new No('too-many');
    const sent = Buffer.from(String(req.headers['x-code'] ?? ''));
    const real = Buffer.from(code);
    if (sent.length === real.length && timingSafeEqual(sent, real)) { wrong.delete(who); return; }
    const n = (w?.n ?? 0) + 1;
    wrong.set(who, n >= MAX_WRONG ? { n: 0, until: Date.now() + 60_000 } : { n, until: 0 });
    throw new No('wrong-code');
  };

  return createServer({ requestTimeout: 60_000 }, async (req, res) => {
    const send = (status, body) => { if (!res.destroyed) res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', connection: 'close' }).end(JSON.stringify(body)); };
    const started = Date.now();
    try {
      if (req.method === 'GET' && req.url === '/health') {
        // With a code it also says if the code is right, so the phone can pair before it has a film.
        if (req.headers['x-code'] !== undefined) allow(req);
        const is = await astra();
        return send(200, { app: 'somatic-coach', ready: is === 'ready', astra: is, waiting: inLine });
      }
      if (req.method !== 'POST' || req.url !== '/clip') return send(404, { why: 'bad-request', text: REASONS['bad-request'][1] });
      allow(req);
      const job = readJob(req.headers['x-jump']);
      if (inLine > MAX_WAITING) throw new No('busy');
      inLine++;
      const gone = new AbortController();
      res.on('close', () => { if (!res.writableEnded) gone.abort(new Error('gone')); });
      try {
        const [film] = await Promise.all([readFilm(req), astra().then((is) => { if (is !== 'ready') throw new No('astra-off'); })]);
        const late = AbortSignal.timeout(MAX_MS);
        const mine = line.then(async () => {
          gone.signal.throwIfAborted();
          if (late.aborted) throw new No('too-slow');
          try { return await work(film, job, AbortSignal.any([gone.signal, late])); } catch (e) { throw late.aborted ? new No('too-slow') : e; }
        });
        line = mine.catch(() => {});
        const note = await mine;
        send(200, { note });
        log(`${job.exercise}: answered in ${((Date.now() - started) / 1000).toFixed(1)} s${note.clear ? '' : ', film not clear enough'}`);
      } finally { inLine--; }
    } catch (e) {
      const why = e instanceof No ? e.why : 'failed';
      if (e.message === 'gone') return log('the phone stopped waiting, clip deleted');
      // Only the kind of trouble is written down. Never the film, the goal or the words.
      log(`no answer: ${why}${why === 'failed' ? ` (${e.name}: ${e.message.slice(0, 80)})` : ''}`);
      send(REASONS[why][0], { why, text: REASONS[why][1] });
      req.resume();
    }
  });
}

/** Folders left by a run that was cut off. */
function sweep() {
  for (const f of readdirSync(tmpdir())) if (f.startsWith(TEMP)) rmSync(join(tmpdir(), f), { recursive: true, force: true });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  sweep();
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(0));
  process.on('exit', () => { stopAll(); sweep(); });
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const server = makeServer({ code });
  server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Something already uses port ${PORT}. The coach may be running in another window.` : e.message); process.exit(1); });
  server.listen(PORT, '0.0.0.0', async () => {
    const ips = Object.values(networkInterfaces()).flat().filter((n) => n.family === 'IPv4' && !n.internal).map((n) => n.address);
    const say = { ready: 'Astra is ready.', 'signed-out': 'Astra is NOT ready: run `codex login` and choose ChatGPT.', 'no-codex': 'Astra is NOT ready: the codex command is missing.', 'no-ffmpeg': 'Astra is NOT ready: ffmpeg is missing (brew install ffmpeg).' };
    console.log(`Code:     ${code}\nAddress:  ${ips.join('  or  ') || 'no network yet'}${hostname().endsWith('.local') ? `  or  ${hostname().toLowerCase()}` : ''}\n${say[await astraState()]}\nKeep this window open. Press Ctrl and C to stop.`);
  });
}
