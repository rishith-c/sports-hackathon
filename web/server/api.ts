// Our own server, inside `npm run dev` and `npm run preview`: a film or the pictures of one try in, Astra's note out, and a goal in, a path out.
// Nothing is kept. A film, its pictures and its answer are gone as soon as the answer is sent.
import { readdirSync, rmSync, statSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Plugin, PreviewServer, ViteDevServer } from 'vite';
import type { AstraNote } from '../src/coach';
import { EXERCISES } from '../src/contract';
import { openBridge } from './airpods';
import { nameIt, warmAny } from './anymove';
import { askAstra, astraState, check, KINDS, MEASURED, shotsFor, warmAstra, type AstraState, type Job } from './astra';
import { readMoments, twin, warmBody } from './body';
import { cutFilm } from './cut';
import { listenOn } from './ears';
import { astraOnSheets, MAX_LOOK, readSheets, type SheetIn } from './look';
import { astraOnSet, readReps } from './set';
import { astraOnStudy, MAX_STUDY, readStudy } from './study';
import { warmPath, writePath } from './path';
import { StoppedError, stopAll } from './run';
import { warmTalk, writeTalk } from './talk';
import { hasVoice, readLine, sayLine, stopVoice, warmVoice } from './voice';

const MAX_FILM = 20 * 1024 * 1024;
const MAX_GOAL = 64 * 1024;
const MAX_LINE = 4 * 1024;
/** From the moment a film or a goal is here, waiting in line included. */
const NOTE_MS = 50_000;
const PATH_MS = 60_000;
const TALK_MS = 30_000;
const BODY_MS = 10_000;
/** Films waiting behind the one Astra is looking at. */
const WAITING = 3;
const TEMP = 'somatic-coach-';

const REASONS = {
  'not-ours': [403, 'Only the Somatic page on this Mac can ask this.'],
  'bad-request': [400, 'That could not be read.'],
  'too-big': [413, 'This film is too big to send.'],
  busy: [503, 'Others are waiting. Try again in a minute.'],
  'too-slow': [504, 'That took too long. Try again.'],
  'astra-off': [503, 'Astra is not signed in on this Mac.'],
  failed: [502, 'That did not work this time. Try again.'],
} as const;
type Why = keyof typeof REASONS;
class No extends Error { constructor(readonly why: Why) { super(why); } }

/**
 * True only for our own page in a browser on this Mac. Another website open in that browser can send requests here too, but
 * it cannot hide its own address in Origin, and a name that was pointed at this Mac shows in Host.
 */
export function fromOurPage(req: Pick<IncomingMessage, 'method' | 'headers'> & { socket: { remoteAddress?: string } }): boolean {
  const { host = '', origin } = req.headers;
  if (!/^(::1|(::ffff:)?127\.\d+\.\d+\.\d+)$/.test(req.socket.remoteAddress ?? '')) return false;
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return false;
  if (origin !== undefined) return origin === `http://${host}`;
  // Browsers leave Origin out of a plain read from the same page.
  return req.method === 'GET' && ['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'] as string | undefined);
}

/** Reads the header that says what the film is. Only what we know, nothing else. */
export function readJob(header: unknown): Job {
  let j: Record<string, unknown> | null = null;
  try { if (typeof header === 'string' && header.length < 6000) j = JSON.parse(header); } catch { /* said below */ }
  const exercise = EXERCISES.find((e) => e === j?.exercise);
  if (!j || !exercise) throw new No('bad-request');
  const pick = <K extends string>(from: unknown, keys: readonly K[]) => Object.fromEntries(keys.flatMap((k) => {
    const v = (from as Record<string, unknown> | null)?.[k];
    return typeof v === 'number' && Number.isFinite(v) ? [[k, v]] : [];
  })) as Partial<Record<K, number>>;
  // Angle brackets go, so the words cannot close their own marks in the prompt.
  const plain = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]+/g, ' ').trim().slice(0, 200);
  return {
    exercise, kind: KINDS.find((k) => k === j.kind), goal: plain(j.goal) || 'get better at this', teaches: plain(j.teaches),
    times: pick(j.times, ['start', 'bottom', 'takeoff', 'top', 'land', 'end'] as const),
    numbers: pick(j.numbers, MEASURED),
    before: (Array.isArray(j.before) ? j.before : []).slice(-2).flatMap((b: { fix?: unknown; cue?: unknown } | null) => (b?.fix ? [{ fix: plain(b.fix), cue: plain(b.cue).slice(0, 60) }] : [])),
  };
}

function readBody(req: IncomingMessage, max: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > max) return reject(new No('too-big'));
    const parts: Buffer[] = [];
    let size = 0;
    req.on('data', (b: Buffer) => { size += b.length; if (size > max) { parts.length = 0; reject(new No('too-big')); } else parts.push(b); });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
    req.on('close', () => reject(new Error('gone')));
  });
}

const folders = new Set<string>();

/** Real work for one film, in its own empty folder. */
async function coach(film: Buffer, job: Job, signal: AbortSignal, onFix: (fix: string) => void): Promise<AstraNote> {
  const dir = await mkdtemp(join(tmpdir(), TEMP));
  folders.add(dir);
  try {
    await writeFile(join(dir, 'clip.mp4'), film);
    const cut = await cutFilm(dir, (ms) => shotsFor(job, ms), signal).catch((e) => { throw signal.aborted ? e : new No('bad-request'); });
    for (let left = 2; ; left--) {
      // A second try only when Astra's words broke a rule, never when the time is up.
      try { return check(await askAstra(job, cut, left === 2 ? onFix : () => {}, signal), cut); } catch (e) { if (left === 1 || signal.aborted || e instanceof StoppedError) throw e; }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
    folders.delete(dir);
  }
}

/** One piece of work at a time. The time limit starts at once, so waiting counts. */
function line(waiting: number, ms: number) {
  let last: Promise<unknown> = Promise.resolve(), here = 0;
  return {
    async take<T>(gone: AbortSignal, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
      if (here > waiting) throw new No('busy');
      here++;
      const late = AbortSignal.timeout(ms);
      const mine = last.then(async () => {
        gone.throwIfAborted();
        if (late.aborted) throw new No('too-slow');
        try { return await work(AbortSignal.any([gone, late])); } catch (e) { throw late.aborted ? new No('too-slow') : e; }
      });
      last = mine.catch(() => {});
      try { return await mine; } finally { here--; }
    },
  };
}

/** The parts that ask an AI. Tests put stand-ins here. */
export interface Parts {
  work?: (film: Buffer, job: Job, signal: AbortSignal, onFix: (fix: string) => void) => Promise<AstraNote>;
  /** The same for a try that the page has cut into sheets itself. */
  look?: (job: Job, sheets: SheetIn[], onFix: (fix: string) => void, signal: AbortSignal) => Promise<AstraNote>;
  /** A whole set of push-ups or squats, with a verdict for each repetition. */
  set?: typeof astraOnSet;
  /** Names any movement from its sheets. */
  any?: typeof nameIt;
  /** All jumps of one film, compared. */
  study?: typeof astraOnStudy;
  state?: () => Promise<AstraState>;
  path?: typeof writePath;
  log?: (text: string) => void;
  talk?: typeof writeTalk;
  /** The coach's voice: is it on this Mac, and one line as a WAV. */
  voice?: { here: () => boolean; warm: () => unknown; say: typeof sayLine };
  /** Opens the Mac app for the AirPods. */
  bridge?: () => Promise<void>;
}

/** Answers /api/ and leaves everything else to Vite. */
export function api({ work = coach, any = nameIt, look = astraOnSheets, set = astraOnSet, study = astraOnStudy, state = astraState, path: write = writePath, talk = writeTalk, voice = { here: hasVoice, warm: warmVoice, say: sayLine }, bridge = openBridge, log = console.log }: Parts = {}) {
  const notes = line(WAITING, NOTE_MS), names = line(WAITING, NOTE_MS), paths = line(WAITING, PATH_MS), talks = line(WAITING, TALK_MS), bodies = line(0, BODY_MS);
  let known: { at: number; is: Promise<AstraState> } | null = null;
  const astra = () => { if (!known || Date.now() - known.at > 15_000) known = { at: Date.now(), is: state() }; return known.is; };

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = req.url?.split('?')[0] ?? '';
    if (!path.startsWith('/api/')) return next();
    const head = (status: number, type = 'application/json') => { if (!res.headersSent) res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); };
    const send = (status: number, body: unknown) => { if (!res.destroyed) { head(status); res.end(JSON.stringify(body)); } };
    const gone = new AbortController();
    res.on('close', () => { if (!res.writableEnded) gone.abort(new Error('gone')); });
    const started = Date.now(), took = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
    try {
      if (!fromOurPage(req)) throw new No('not-ours');
      switch (`${req.method} ${path}`) {
        case 'GET /api/health': {
          const is = await astra();
          return send(200, { ready: is === 'ready', astra: is });
        }
        case 'GET /api/say': {
          // Loaded only when a page wants to speak: it takes 1.6 GB, and several of these servers can run on one Mac.
          void voice.warm();
          return send(200, { ready: voice.here() });
        }
        case 'POST /api/say': {
          let ask: unknown;
          try { ask = JSON.parse(String(await readBody(req, MAX_LINE))); } catch (e) { throw e instanceof SyntaxError ? new No('bad-request') : e; }
          const text = readLine(ask);
          if (!text) throw new No('bad-request');
          const wav = await voice.say(text, gone.signal);
          if (res.destroyed) return;
          head(200, 'audio/wav');
          res.end(wav);
          return log(`Voice: ${text.split(' ').length} words, ${took()}`);
        }
        case 'POST /api/airpods': {
          await bridge();
          send(200, { open: true });
          return log(`AirPods app: ${took()}`);
        }
        case 'POST /api/note': {
          const job = readJob(req.headers['x-try']);
          const film = await readBody(req, MAX_FILM);
          if (film.length < 1000 || film.toString('latin1', 4, 8) !== 'ftyp') throw new No('bad-request');
          if (await astra() !== 'ready') throw new No('astra-off');
          // The fix goes out as soon as it is there, on a line of its own. The last line is the note, or why there is none.
          const say = (o: unknown) => { if (res.destroyed) return; head(200, 'application/x-ndjson'); res.write(`${JSON.stringify(o)}\n`); };
          const note = await notes.take(gone.signal, (signal) => work(film, job, signal, (fix) => say({ fix })));
          say({ note });
          res.end();
          return log(`Astra: ${job.exercise}, ${took()}${note.clear ? '' : ', film not clear enough'}`);
        }
        case 'POST /api/look': {
          let ask: { job?: unknown; sheets?: unknown } | null;
          try { ask = JSON.parse(String(await readBody(req, MAX_LOOK))); } catch (e) { throw e instanceof SyntaxError ? new No('bad-request') : e; }
          const job = readJob(JSON.stringify(ask?.job));
          const sheets = readSheets(ask?.sheets);
          if (!['ready', 'no-ffmpeg'].includes(await astra())) throw new No('astra-off');
          const say = (o: unknown) => { if (res.destroyed) return; head(200, 'application/x-ndjson'); res.write(`${JSON.stringify(o)}\n`); };
          const note = await notes.take(gone.signal, (signal) => look(job, sheets, (fix) => say({ fix }), signal));
          say({ note });
          res.end();
          return log(`Astra: ${job.exercise}, ${took()}${note.clear ? '' : ', pictures not clear enough'}`);
        }
        case 'POST /api/set': {
          let ask: { job?: { reps?: unknown }; sheets?: unknown } | null;
          try { ask = JSON.parse(String(await readBody(req, MAX_LOOK))); } catch (e) { throw e instanceof SyntaxError ? new No('bad-request') : e; }
          const sheets = readSheets(ask?.sheets, true), job = { ...readJob(JSON.stringify(ask?.job)), reps: readReps(ask?.job?.reps, sheets) };
          if (!['ready', 'no-ffmpeg'].includes(await astra())) throw new No('astra-off');
          const say = (o: unknown) => { if (res.destroyed) return; head(200, 'application/x-ndjson'); res.write(`${JSON.stringify(o)}\n`); };
          const note = await notes.take(gone.signal, (signal) => set(job, sheets, (fix) => say({ fix }), signal));
          say({ note });
          res.end();
          return log(`Astra: a set of ${job.reps.length} (${job.exercise}), ${took()}${note.clear ? '' : ', pictures not clear enough'}`);
        }
        case 'POST /api/anymove': {
          let ask: unknown;
          try { ask = JSON.parse(String(await readBody(req, MAX_LOOK))); } catch (e) { throw e instanceof SyntaxError ? new No('bad-request') : e; }
          readSheets((ask as { sheets?: unknown } | null)?.sheets);
          if (!['ready', 'no-ffmpeg'].includes(await astra())) throw new No('astra-off');
          const say = (o: unknown) => { if (res.destroyed) return; head(200, 'application/x-ndjson'); res.write(`${JSON.stringify(o)}\n`); };
          say({ words: await names.take(gone.signal, (signal) => any(ask, (name) => say({ name }), signal)) });
          res.end();
          return log(`Astra named a movement, ${took()}`);
        }
        case 'POST /api/study': {
          let ask: unknown;
          try { ask = JSON.parse(String(await readBody(req, MAX_STUDY))); } catch (e) { throw e instanceof SyntaxError ? new No('bad-request') : e; }
          const jumps = readStudy(ask);
          if (!['ready', 'no-ffmpeg'].includes(await astra())) throw new No('astra-off');
          send(200, { study: await notes.take(gone.signal, (signal) => study(jumps, signal)) });
          return log(`Astra: ${jumps.length} jumps compared, ${took()}`);
        }
        case 'POST /api/path': {
          let ask: unknown;
          try { ask = JSON.parse(String(await readBody(req, MAX_GOAL))); } catch (e) { throw e instanceof SyntaxError ? new No('bad-request') : e; }
          // One JSON object a line, so the page can show the path while it grows.
          const say = (o: unknown) => { if (res.destroyed) return; head(200, 'application/x-ndjson'); res.write(`${JSON.stringify(o)}\n`); };
          const done = await paths.take(gone.signal, (signal) => write(ask, (part) => say({ part }), signal));
          say({ path: done });
          res.end();
          return log(`Path: ${took()}`);
        }
        case 'POST /api/talk': {
          let ask: unknown;
          try { ask = JSON.parse(String(await readBody(req, MAX_GOAL))); } catch (e) { throw e instanceof SyntaxError ? new No('bad-request') : e; }
          const say = (o: unknown) => { if (res.destroyed) return; head(200, 'application/x-ndjson'); res.write(`${JSON.stringify(o)}\n`); };
          const done = await talks.take(gone.signal, (signal) => talk(ask, (words) => say({ say: words }), signal));
          say({ talk: done });
          res.end();
          return log(`Talk: ${took()}, ${done.source}`);
        }
        case 'POST /api/body': {
          const moments = readMoments(req.headers['x-moments']);
          const film = await readBody(req, MAX_FILM);
          if (film.length < 1000 || film.toString('latin1', 4, 8) !== 'ftyp') throw new No('bad-request');
          const body = await bodies.take(gone.signal, (signal) => twin(film, moments, signal));
          send(200, body);
          return log(`Body: ${took()}`);
        }
        default: throw new No('bad-request');
      }
    } catch (e) {
      const { message, name } = e as Error;
      if (gone.signal.aborted) return log('The page stopped waiting');
      const why: Why = e instanceof No ? e.why : message === 'bad-request' || message === 'too-big' ? message : 'failed';
      // Only the kind of trouble is written down. Never the film, the goal or the words.
      log(`${path}: ${why}${why === 'failed' ? ` (${name}: ${message.slice(0, 80)})` : ''}`);
      const [status, text] = REASONS[why];
      // The rest of a refused film may still be on its way, and must not be taken for the next request.
      if (!res.headersSent) res.setHeader('connection', 'close');
      send(status, { why, text });
      req.resume();
    }
  };
}

/** Folders left by a server that was cut off. Not the young ones: another dev server on this Mac may be using them. */
function sweep() {
  for (const f of readdirSync(tmpdir())) {
    if (!f.startsWith(TEMP)) continue;
    const dir = join(tmpdir(), f);
    try { if (Date.now() - statSync(dir).mtimeMs > 10 * 60_000) rmSync(dir, { recursive: true, force: true }); } catch { /* gone already */ }
  }
}

export function somatic(): Plugin {
  const start = (server: ViteDevServer | PreviewServer) => {
    sweep();
    const clean = () => { stopAll(); stopVoice(); for (const dir of folders) rmSync(dir, { recursive: true, force: true }); };
    const quit = () => process.exit(0);
    process.on('exit', clean).on('SIGINT', quit).on('SIGHUP', quit);
    // Vite starts a new server whenever a file of this one is saved.
    server.httpServer?.once('close', () => { clean(); process.off('exit', clean).off('SIGINT', quit).off('SIGHUP', quit); });
    warmPath();
    warmTalk();
    warmAstra();
    warmAny();
    void warmBody().catch((e) => console.warn(e.message));
    server.middlewares.use(api());
    listenOn(server.httpServer);
  };
  // Only this Mac can reach it, and no other page gets to read an answer.
  const own = { host: '127.0.0.1', cors: false };
  return {
    name: 'somatic',
    apply: (_, { mode }) => mode !== 'test',
    config: () => ({ server: own, preview: own }),
    configureServer: start,
    configurePreviewServer: start,
  };
}
