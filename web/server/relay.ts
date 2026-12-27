// The way in for the public page, and nothing else. A Vercel function passes a question on through a tunnel, Astra answers here on this
// Mac with the sign-in that stays on it, and the checked answer goes back. No films, no files, and nothing is kept: up to three small
// pictures of one try, only when a player sent them, are in a private folder until Astra has answered.
// SOMATIC_RELAY_SECRET_FILE=<file> npx --no-install tsx server/relay.ts
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import type { AstraNote } from '../src/coach';
import { readJob } from './api';
import { warmAstra } from './astra';
import { GoalPath } from './goal/path';
import { astraOnSheets, MAX_LOOK, readSheets } from './look';
import { warmPath, writePath } from './path';
import { BETTER } from './say';
import { readAsk, TalkAnswer } from './talk/coach';
import type { Codex } from './talk/codex';
import { warmTalk, writeTalk } from './talk';

const PORT = Number(process.env.SOMATIC_RELAY_PORT) || 5199;
/** A goal can bring the first jumps with it: numbers, and what Astra said about them. */
const MAX_BODY: Record<string, number> = { path: 12 * 1024, talk: 4 * 1024, look: MAX_LOOK }, MAX_GOAL = 200;
/** Questions waiting behind the one that is being answered, both kinds in one line. */
const WAITING = 4;
const HOUR = 60, MINUTE = 6;
/** Pictures have a line and a count of their own, so nobody waits for them with a goal. */
const LOOKS_WAITING = 2, LOOKS_HOUR = 20, LOOKS_MINUTE = 3;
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

/** How many questions are let through: so many in an hour, and so many in a minute for one visitor. */
export function gate(now = Date.now, hour = HOUR, minute = MINUTE) {
  let all: number[] = [];
  const by = new Map<string, number[]>();
  return (visitor: string) => {
    const t = now();
    all = all.filter((x) => t - x < 3_600_000);
    for (const [who, times] of by) { const left = times.filter((x) => t - x < 60_000); if (left.length) by.set(who, left); else by.delete(who); }
    const mine = by.get(visitor) ?? [];
    if (all.length >= hour || mine.length >= minute) return false;
    all.push(t);
    by.set(visitor, [...mine, t]);
    return true;
  };
}

/** What may go out about a try. check() has read every word of it already. */
const words = z.string().max(200), Note = z.object({
  // `say` is up to 340 letters, or `why` and `fix` together when the pictures are not clear.
  good: words, fix: words, why: words, drill: words, cue: words, say: z.string().max(401), better: z.enum(BETTER),
  moments: z.array(z.object({ t: z.number(), text: z.string().max(100) })).max(2), clear: z.boolean(),
}) satisfies z.ZodType<AstraNote>;

/** One question at a time. */
function line(waiting = WAITING) {
  let last: Promise<unknown> = Promise.resolve(), here = 0;
  return {
    full: () => here > waiting,
    async take<T>(gone: AbortSignal, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
      here++;
      const late = AbortSignal.timeout(LIMIT_MS);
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
export interface Parts { path?: typeof writePath; talk?: typeof writeTalk; look?: typeof astraOnSheets; ready?: () => Promise<boolean>; log?: (text: string) => void; now?: () => number }

export function relay(secret: string, { path: write = writePath, talk = writeTalk, look = astraOnSheets, ready = astraUp, log = print, now }: Parts = {}): Server {
  if (secret.length < 32) throw new Error('The secret is missing or too short.');
  const questions = { work: line(), allowed: gate(now) }, looks = { work: line(LOOKS_WAITING), allowed: gate(now, LOOKS_HOUR, LOOKS_MINUTE) };
  let known: { at: number; is: Promise<boolean> } | null = null;

  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    // Before anything else is looked at, so without the secret nobody learns what is here or uses up a turn.
    const given = req.headers['x-somatic-relay'], what = `${req.method} ${req.url}`;
    if (!same(typeof given === 'string' ? given : '', secret) || !['GET /health', 'POST /path', 'POST /talk', 'POST /look'].includes(what)) return void res.writeHead(404, { connection: 'close' }).end();

    const head = (status: number, type = 'application/json') => { if (!res.headersSent) res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); };
    const say = (o: unknown) => { if (res.destroyed) return; head(200, 'application/x-ndjson'); res.write(`${JSON.stringify(o)}\n`); };
    if (what === 'GET /health') {
      if (!known || Date.now() - known.at > 15_000) known = { at: Date.now(), is: ready().catch(() => false) };
      const is = await known.is;
      head(200);
      return void res.end(JSON.stringify({ astra: is }));
    }
    const kind = what.slice(6), started = Date.now(), done = (result: string) => log(`${kind} ${((Date.now() - started) / 1000).toFixed(1)} s ${result}`);
    const gone = new AbortController();
    res.on('close', () => { if (!res.writableEnded) gone.abort(new Error('gone')); });
    try {
      const visitor = req.headers['x-somatic-visitor'];
      if (typeof visitor !== 'string' || !/^[0-9a-f]{16,64}$/.test(visitor)) throw new No('bad-request');
      const { work, allowed } = kind === 'look' ? looks : questions, text = await readBody(req, MAX_BODY[kind]);
      let ask: unknown;
      try {
        const body = JSON.parse(text);
        if (kind === 'talk') ask = readAsk(body);
        else if (kind === 'look') ask = { job: readJob(JSON.stringify(body.job)), sheets: readSheets(body.sheets) };
        else if (typeof body?.goal === 'string') ask = { goal: body.goal.slice(0, MAX_GOAL), saw: body.saw }; // writePath reads both as from a stranger.
      } catch (e) { if ((e as Error).message === 'too-big') throw new No('too-big'); }
      if (!ask) throw new No('bad-request');
      if (work.full() || !allowed(visitor)) throw new No('busy');
      const from = await work.take(gone.signal, async (signal) => {
        if (kind === 'talk') {
          const t = TalkAnswer.parse(await talk(ask, (words) => say({ say: String(words).slice(0, 400) }), signal));
          say({ talk: t });
          return t.source;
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
  for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(s, () => { server.closeAllConnections(); setTimeout(() => process.exit(0), 500); });
  server.listen(PORT, '127.0.0.1', () => { warmPath(); warmTalk(); warmAstra(); print(`relay on 127.0.0.1:${PORT}`); });
}
