// The way in for the public page, and nothing else. A Vercel function passes a question on through a tunnel, Astra answers here on this
// Mac with the sign-in that stays on it, and the checked answer goes back. No films, no files, and nothing is kept: up to three small
// pictures of one try, only when a player sent them, are in a private folder until Astra has answered. The coach's voice is made here
// too, with VoiceStudio. Its last sentences stay in memory, so the same line is not made twice.
// SOMATIC_RELAY_SECRET_FILE=<file> npx --no-install tsx server/relay.ts
import { execFile } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { AstraNote } from '../src/coach';
import { readJob } from './api';
import { warmAstra } from './astra';
import { GoalPath } from './goal/path';
import { astraOnSheets, MAX_LOOK, readSheets } from './look';
import { warmPath, writePath } from './path';
import { astraOnSet, readReps, type SetJob } from './set';
import { BETTER } from './say';
import { readAsk, TalkAnswer } from './talk/coach';
import type { Codex } from './talk/codex';
import { warmTalk, writeTalk } from './talk';
import { hasVoice, readLine, sayLine, stopVoice, warmVoice } from './voice';

const PORT = Number(process.env.SOMATIC_RELAY_PORT) || 5199;
/** A goal can bring the first jumps with it: numbers, and what Astra said about them. */
const MAX_BODY: Record<string, number> = { path: 12 * 1024, talk: 4 * 1024, look: MAX_LOOK, set: MAX_LOOK, say: 4 * 1024 }, MAX_GOAL = 200, MAX_LINE = 200;
/** So many questions are answered at a time. Each has a conversation of its own in Codex. */
const SIDE = 3;
/** Questions waiting behind those that are being answered, both kinds in one line. */
const WAITING = 4;
/** A visitor is an address, so everybody in one room is one visitor: enough for ten people. The hour protects the ChatGPT plan behind it. */
const HOUR = 300, MINUTE = 40;
/** Pictures have a line and a count of their own, so nobody waits for them with a goal. */
const LOOKS_WAITING = 6, LOOKS_HOUR = 200, LOOKS_MINUTE = 20;
/** New sentences for the voice: in all, and for one visitor. */
const LINES_HOUR = 300, LINES_EACH = 60, LINES_MINUTE = 12;
/** So many visitors at once can wait for a sentence: each has one being made at a time, one takes about 3 s, and the page waits 9 s. */
const LISTENERS = 3;
/** The rest of an answer can wait longer, while its beginning is being said. A sentence older than this has nobody left who waits for it. */
const LINE_MS = 20_000;
/** Sentences that stay in memory, about 20 KB each. */
const KEPT = 300;
/** From the moment a question is here, waiting in line included. */
const LIMIT_MS = 45_000;

const REASONS = {
  'bad-request': [400, 'That could not be read.'],
  'too-big': [413, 'That is too long.'],
  busy: [503, 'Many people are asking right now. Try again in a minute.'],
  'too-slow': [504, 'That took too long. Try again.'],
  failed: [502, 'That did not work this time. Try again.'],
} as const;
type Why = keyof typeof REASONS;
class No extends Error { constructor(readonly why: Why) { super(why); } }

const hash = (s: string) => createHash('sha256').update(s).digest();
/** Hashed first, so both have the same length and the time says nothing about either. */
const same = (a: string, b: string) => timingSafeEqual(hash(a), hash(b));

function readBody(req: IncomingMessage, max: number): Promise<string> {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > max) return reject(new No('too-big'));
    const parts: Buffer[] = [];
    let size = 0;
    req.on('data', (b: Buffer) => { size += b.length; if (size > max) { parts.length = 0; reject(new No('too-big')); } else parts.push(b); });
    req.on('end', () => resolve(Buffer.concat(parts).toString()));
    req.on('error', reject);
    req.on('close', () => reject(new Error('gone')));
  });
}

/** How many questions are let through: so many in an hour, and for one visitor so many in a minute and `each` in an hour. */
export function gate(now = Date.now, hour = HOUR, minute = MINUTE, each = hour) {
  let past: { who: string; at: number }[] = [];
  return (visitor: string) => {
    const t = now();
    past = past.filter((x) => t - x.at < 3_600_000);
    const mine = past.filter((x) => x.who === visitor);
    if (past.length >= hour || mine.length >= each || mine.filter((x) => t - x.at < 60_000).length >= minute) return false;
    past.push({ who: visitor, at: t });
    return true;
  };
}

/** What may go out about a try. check() has read every word of it already. */
const words = z.string().max(200), Note = z.object({
  // `say` is up to 340 letters, or `why` and `fix` together when the pictures are not clear.
  good: words, fix: words, why: words, drill: words, cue: words, say: z.string().max(401), better: z.enum(BETTER),
  moments: z.array(z.object({ t: z.number(), text: z.string().max(100) })).max(2), clear: z.boolean(),
  reps: z.array(z.object({ n: z.number().int().positive().max(999), real: z.boolean().nullable(), clean: z.boolean().nullable(), reason: z.string().max(90) })).max(12).optional(),
}) satisfies z.ZodType<AstraNote>;

/** `side` questions at a time, and the others one after the other behind them. */
function line(waiting = WAITING, side = 1) {
  const next: (() => void)[] = [];
  let here = 0;
  return {
    full: () => here >= side + waiting,
    empty: () => !here,
    async take<T>(gone: AbortSignal, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
      const late = AbortSignal.timeout(LIMIT_MS);
      if (here++ >= side) await new Promise<void>((go) => next.push(go));
      try {
        gone.throwIfAborted();
        if (late.aborted) throw new No('too-slow');
        try { return await work(AbortSignal.any([gone, late])); } catch (e) { throw late.aborted ? new No('too-slow') : e; }
      } finally { here--; next.shift()?.(); }
    },
  };
}

interface Sound { type: 'audio/mp4' | 'audio/wav'; bytes: Buffer }
/** A WAV as AAC, five times smaller, with the converter that is on every Mac. When that does not work it stays a WAV. */
async function toAac(wav: Buffer): Promise<Sound> {
  const dir = await mkdtemp(join(tmpdir(), 'somatic-voice-')), from = join(dir, 'a.wav'), to = join(dir, 'a.m4a');
  try {
    await writeFile(from, wav);
    await promisify(execFile)('/usr/bin/afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '48000', from, to], { timeout: 5000 });
    return { type: 'audio/mp4', bytes: await readFile(to) };
  } catch { return { type: 'audio/wav', bytes: wav }; } finally { await rm(dir, { recursive: true, force: true }); }
}

/** Sentences for the voice. One visitor has one of them made at a time, so nobody fills the line for the others. */
function speaker(make: (text: string, signal: AbortSignal) => Promise<Sound>, now = Date.now) {
  const kept = new Map<string, Promise<Sound>>(), lines = new Map<string, ReturnType<typeof line>>(), allowed = gate(now, LINES_HOUR, LINES_MINUTE, LINES_EACH);
  return async (visitor: string, text: string, gone: AbortSignal): Promise<{ sound: Sound; from: 'made' | 'kept' }> => {
    // Also one that is being made right now. When whoever asked for it left, it is made again.
    const had = await kept.get(text)?.catch(() => null);
    if (had) return { sound: had, from: 'kept' };
    if ((!lines.has(visitor) && lines.size >= LISTENERS) || !allowed(visitor)) throw new No('busy');
    const mine = lines.get(visitor) ?? line(), asked = now();
    lines.set(visitor, mine);
    const made = mine.take(gone, async (signal) => { if (now() - asked > LINE_MS) throw new No('too-slow'); return make(text, signal); });
    kept.set(text, made);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
    try { return { sound: await made, from: 'made' }; } catch (e) { if (kept.get(text) === made) kept.delete(text); throw e; } finally { if (mine.empty()) lines.delete(visitor); }
  };
}

/** The parts that ask an AI or make the voice. Tests put stand-ins here. */
export interface Parts { path?: typeof writePath; talk?: typeof writeTalk; look?: typeof astraOnSheets; set?: typeof astraOnSet; voice?: { here: () => boolean; warm: () => unknown; say: typeof sayLine }; small?: typeof toAac; ready?: () => Promise<boolean>; log?: (text: string) => void; now?: () => number }

export function relay(secret: string, { path: write = writePath, talk = writeTalk, look = astraOnSheets, set = astraOnSet, voice = { here: hasVoice, warm: warmVoice, say: sayLine }, small = toAac, ready = astraUp, log = print, now }: Parts = {}): Server {
  if (secret.length < 32) throw new Error('The secret is missing or too short.');
  const questions = { work: line(WAITING, SIDE), allowed: gate(now) }, looks = { work: line(LOOKS_WAITING, SIDE), allowed: gate(now, LOOKS_HOUR, LOOKS_MINUTE) };
  const speak = speaker(async (text, signal) => small(await voice.say(text, signal)), now);
  let known: { at: number; is: Promise<boolean> } | null = null;

  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    // Before anything else is looked at, so without the secret nobody learns what is here or uses up a turn.
    const given = req.headers['x-somatic-relay'], what = `${req.method} ${req.url}`;
    if (!same(typeof given === 'string' ? given : '', secret) || !['GET /health', 'GET /say', 'POST /path', 'POST /talk', 'POST /look', 'POST /set', 'POST /say'].includes(what)) return void res.writeHead(404, { connection: 'close' }).end();

    const head = (status: number, type = 'application/json') => { if (!res.headersSent) res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); };
    const say = (o: unknown) => { if (res.destroyed) return; head(200, 'application/x-ndjson'); res.write(`${JSON.stringify(o)}\n`); };
    if (what === 'GET /health') {
      if (!known || Date.now() - known.at > 15_000) known = { at: Date.now(), is: ready().catch(() => false) };
      const is = await known.is;
      head(200);
      return void res.end(JSON.stringify({ astra: is }));
    }
    if (what === 'GET /say') {
      // Loading takes about 13 s, so it starts when the page opens. The voice ends by itself when nobody asked for a while: it takes 1.6 GB.
      void voice.warm();
      head(200);
      return void res.end(JSON.stringify({ ready: voice.here() }));
    }
    const kind = what.slice(6), started = Date.now(), done = (result: string) => log(`${kind} ${((Date.now() - started) / 1000).toFixed(1)} s ${result}`);
    const gone = new AbortController();
    res.on('close', () => { if (!res.writableEnded) gone.abort(new Error('gone')); });
    try {
      const visitor = req.headers['x-somatic-visitor'];
      if (typeof visitor !== 'string' || !/^[0-9a-f]{16,64}$/.test(visitor)) throw new No('bad-request');
      const { work, allowed } = kind === 'look' || kind === 'set' ? looks : questions, text = await readBody(req, MAX_BODY[kind]);
      let ask: unknown;
      try {
        const body = JSON.parse(text);
        if (kind === 'talk') ask = readAsk(body);
        else if (kind === 'look') ask = { job: readJob(JSON.stringify(body.job)), sheets: readSheets(body.sheets) };
        else if (kind === 'set') {
          const job = readJob(JSON.stringify(body.job)), sheets = readSheets(body.sheets, true);
          if (!['pushup', 'squat', 'punch'].includes(job.exercise)) throw new No('bad-request');
          ask = { job: { ...job, reps: readReps(body.job.reps, sheets) }, sheets };
        }
        else if (kind === 'say') ask = typeof body?.text === 'string' && body.text.length <= MAX_LINE && !/\p{Cc}/u.test(body.text) && readLine(body);
        else if (typeof body?.goal === 'string') ask = { goal: body.goal.slice(0, MAX_GOAL), saw: body.saw }; // writePath reads both as from a stranger.
      } catch (e) { if ((e as Error).message === 'too-big') throw new No('too-big'); }
      if (!ask) throw new No('bad-request');
      if (kind === 'say') {
        const { sound, from } = await speak(visitor, ask as string, gone.signal);
        head(200, sound.type);
        res.end(sound.bytes);
        return done(from);
      }
      if (work.full() || !allowed(visitor)) throw new No('busy');
      const from = await work.take(gone.signal, async (signal) => {
        if (kind === 'talk') {
          const t = TalkAnswer.parse(await talk(ask, (words) => say({ say: String(words).slice(0, 400) }), signal));
          say({ talk: t });
          return t.source;
        }
        if (kind === 'set') {
          const { job, sheets } = ask as { job: SetJob; sheets: ReturnType<typeof readSheets> };
          const note = Note.parse(await set(job, sheets, (fix) => say({ fix: words.parse(fix) }), signal));
          say({ note });
          return note.clear ? 'astra' : 'not clear';
        }
        if (kind === 'look') {
          const { job, sheets } = ask as { job: ReturnType<typeof readJob>; sheets: ReturnType<typeof readSheets> }, note = Note.parse(await look(job, sheets, (fix) => say({ fix: words.parse(fix) }), signal));
          say({ note });
          return note.clear ? 'astra' : 'not clear';
        }
        const p = GoalPath.parse(await write(ask, (part) => say({ part: GoalPath.parse(part) }), signal));
        // Its note is about the settings of this Mac, which is nobody's business out there.
        say({ path: p.note ? { ...p, note: 'Astra could not write this one, so this is a saved path.' } : p });
        return p.source;
      });
      res.end();
      done(from);
    } catch (e) {
      if (gone.signal.aborted) return done('left');
      // Only the kind of trouble goes out or is written down. An error can have a piece of an answer in it.
      const why: Why = e instanceof No ? e.why : (e as Error).message === 'bad-request' ? 'bad-request' : 'failed', [status, words] = REASONS[why];
      done(why);
      if (!res.headersSent) res.setHeader('connection', 'close');
      head(status);
      res.end(`${JSON.stringify({ why, text: words })}\n`);
      req.resume();
    }
  };
  const server = createServer((req, res) => void answer(req, res).catch(() => res.destroy()));
  Object.assign(server, { headersTimeout: 5000, requestTimeout: 20_000, maxConnections: 64 });
  return server;
}

const print = (text: string) => process.stdout.write(`${new Date().toTimeString().slice(0, 8)} ${text}\n`);

/** Is the Codex of the coach there, signed in and without tools? If it stopped, as it does when somebody makes Astra reach for a tool, it is started again. */
async function astraUp(): Promise<boolean> {
  const up = async () => { const c = await (globalThis as { somaticCodex?: Promise<Codex> }).somaticCodex?.catch(() => null); return !!c && !c.dead; };
  if (await up()) return true;
  warmTalk();
  return up();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // What the other files warn about can have a piece of an answer in it, so none of it is written down.
  console.log = console.warn = console.error = () => {};
  process.on('uncaughtException', (e) => { print(`stopped by an error ${(e as NodeJS.ErrnoException).code ?? ''}`); process.exit(1); }).on('unhandledRejection', () => print('something failed'));
  // From a file, so it is never in the environment that Codex and the Mac helpers get from us.
  const secret = readFileSync(process.env.SOMATIC_RELAY_SECRET_FILE ?? '', 'utf8').trim();
  const server = relay(secret);
  // Ending the questions first empties the folder with the pictures of the last one.
  for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(s, () => { server.closeAllConnections(); stopVoice(); setTimeout(() => process.exit(0), 500); });
  server.listen(PORT, '127.0.0.1', () => { warmPath(); warmTalk(); warmAstra(); void warmVoice(); print(`relay on 127.0.0.1:${PORT}`); });
}
