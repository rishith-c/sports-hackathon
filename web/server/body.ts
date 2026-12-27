// Apple's own body models, inside macOS: a jump film in, the body in 3D and the player cut out of the picture back.
// A small Swift program does the looking (body/body.swift). It is compiled on first use. Nothing is kept.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';
import { MOMENTS, type BodyFilm, type Moments } from '../src/twin';
import { run } from './run';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

let built: Promise<string> | undefined;
/** Compiles the program, or finds the one from last time. Call it early, so the first jump does not wait for it. */
export function warmBody(): Promise<string> {
  return built ??= (async () => {
    const source = here('./body/body.swift'), version = createHash('sha256').update(readFileSync(source)).digest('hex').slice(0, 12);
    const dir = here('../node_modules/.cache/somatic/'), program = `${dir}body-${version}`;
    if (existsSync(program)) return program;
    mkdirSync(dir, { recursive: true });
    await promisify(execFile)('swiftc', ['-O', '-swift-version', '5', source, '-o', `${program}.${process.pid}`]);
    renameSync(`${program}.${process.pid}`, program);
    // macOS prepares the models once for every new program. That takes 5 to 17 seconds, so not while a player waits.
    await run(program, ['warm']);
    return program;
  })().catch((e: Error) => { built = undefined; throw new Error(`The body reader did not compile: ${e.message.slice(0, 200)}`); });
}

const share = z.number().min(-2).max(3), metres = z.number().min(-5).max(5), time = z.number().min(0).max(60_000);
const Answer = z.object({
  width: z.number().positive(), height: z.number().positive(),
  flat: z.array(z.object({ t: time, points: z.record(z.string(), z.tuple([share, share, share])) })),
  deep: z.array(z.object({ t: time, joints: z.record(z.string(), z.tuple([metres, metres, metres, share, share])) })),
  cutouts: z.array(z.object({ what: z.enum(MOMENTS), t: time, png: z.string().regex(/^iVBOR[\w+/=]+$/), box: z.tuple([share, share, share, share]) })),
  ms: z.record(z.string(), z.number()),
});

/** Reads the header with the moments of the jump, in ms from the start of the film. Only what we know, nothing else. */
export function readMoments(header: unknown): Moments {
  let m: Record<string, unknown> | null = null;
  try { if (typeof header === 'string' && header.length < 400) m = JSON.parse(header); } catch { /* said below */ }
  if (!m || typeof m !== 'object') throw new Error('bad-request');
  return Object.fromEntries(MOMENTS.flatMap((k) => { const v = m![k]; return typeof v === 'number' && v >= 0 && v < 60_000 ? [[k, v]] : []; }));
}

/** One film. An unreadable one is a bad request; a film without a person gives an empty answer. */
export async function twin(film: Buffer, moments: Moments, signal: AbortSignal): Promise<BodyFilm> {
  const program = await warmBody();
  // Begins like the coach's folders, so api.ts also sweeps up what a stopped server left behind.
  const dir = await mkdtemp(join(tmpdir(), 'somatic-coach-body-'));
  try {
    const clip = join(dir, 'clip.mp4');
    await writeFile(clip, film);
    const said = await run(program, [clip, JSON.stringify(moments)], { signal }).catch((e) => { throw signal.aborted ? e : new Error('bad-request'); });
    return Answer.parse(JSON.parse(String(said)));
  } finally { await rm(dir, { recursive: true, force: true }); }
}
