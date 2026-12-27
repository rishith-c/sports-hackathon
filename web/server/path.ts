import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chooseWithCodex, warmCodex } from './goal/codex';
import { buildPath, careFor, type GoalPath, hintFor, type RawPath } from './goal/path';
import { wantsMix } from './goal/mix';
import { readSaw, type Saw } from './goal/saw';
import { movementHint, newId, NOTES, savedPath, tidyGoal, type Why } from './goal/saved';

/**
 * A goal in, a path of lessons out. Astra chooses the lessons. When Astra cannot, a model on this computer does: Apple's, or one in
 * Ollama where there is no Apple model. api.ts serves it as POST /api/path.
 */

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

let built: Promise<string | null> | undefined;
/** Compiles the program on first use. Null when this computer cannot. */
function build(): Promise<string | null> {
  return built ??= (async () => {
    const sources = ['PathPlanner.swift', 'main.swift'].map((f) => here(`./goal/${f}`));
    const version = createHash('sha256').update(sources.map((f) => readFileSync(f, 'utf8')).join('\n')).digest('hex').slice(0, 12);
    const dir = here('../node_modules/.cache/somatic/'), program = `${dir}goal-${version}`;
    if (existsSync(program)) return program;
    mkdirSync(dir, { recursive: true });
    await promisify(execFile)('swiftc', ['-O', '-swift-version', '5', ...sources, '-o', `${program}.${process.pid}`]);
    renameSync(`${program}.${process.pid}`, program);
    return program;
  })().catch((e: Error) => {
    console.warn(`[goal] The Mac helper did not compile, so every path is a saved one.\n${e.message.slice(0, 600)}`);
    return null;
  });
}

async function start(): Promise<ChildProcess | null> {
  // SOMATIC_MODEL names a model in Ollama, so a Mac without Apple Intelligence can use that too.
  const program = process.platform === 'darwin' && !process.env.SOMATIC_MODEL ? await build() : null;
  const child = program ? spawn(program, { stdio: ['pipe', 'pipe', 'ignore'] }) : spawn(process.execPath, [here('./goal/local.mjs')], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  child.on('error', () => {});
  child.stdin!.on('error', () => {});
  return child;
}

/** One program is always waiting with the model loaded. Kept on globalThis, so a restart of the dev server does not leave the old one behind. */
const waiting = globalThis as { somaticGoal?: Promise<ChildProcess | null> };
const alive = (c: ChildProcess) => c.exitCode === null && c.signalCode === null;

async function take(): Promise<ChildProcess | null> {
  const ready = waiting.somaticGoal;
  waiting.somaticGoal = undefined;
  const child = await ready;
  return child && alive(child) ? child : start();
}

/** Compiles and loads everything early, so the first goal is not slow. Returns at once and never throws. */
export function warmPath(): void {
  waiting.somaticGoal ??= start(); warmCodex();
}

const LIMIT_MS = 12_000;

/** Never throws. onPart gets the path so far each time a lesson is finished. */
export async function planPath(goal: string, onPart: (soFar: GoalPath) => void, signal?: AbortSignal, open = take, limitMs = LIMIT_MS, saw: Saw | null = null): Promise<GoalPath> {
  const id = newId(), words = tidyGoal(goal), saved = (why: Why) => savedPath(words, NOTES[why], id, saw);
  if (!words) return saved('empty');
  // Apple's model only knows our own four movements. For a sport the list written by hand is better than what it chose.
  if (!careFor(words).hurts && wantsMix(words)) return savedPath(words, undefined, id, saw);

  let child: ChildProcess | null = null, last: RawPath | null = null, shown = 0, over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const answer = await new Promise<{ done?: RawPath; error?: Why }>((resolve) => {
    const end = (a: { done?: RawPath; error?: Why }) => { over = true; resolve(a); };
    timer = setTimeout(() => end({ error: 'slow' }), limitMs);
    if (signal?.aborted) end({ error: 'failed' });
    signal?.addEventListener('abort', () => end({ error: 'failed' }), { once: true });
    open().then((c) => {
      child = c;
      if (!c) return end({ error: 'missing' });
      if (over) { c.kill(); return; }
      createInterface({ input: c.stdout! }).on('line', (line) => {
        if (over) return;
        try {
          const said = JSON.parse(line) as { part?: RawPath; done?: RawPath; error?: Why };
          if (!said.part) return end(said);
          last = said.part;
          const built = buildPath(last, words, id, false);
          if (built && built.path.lessons.length > shown) {
            shown = built.path.lessons.length;
            onPart(built.path);
          }
        } catch { end({ error: 'failed' }); }
      }).on('close', () => end({ error: 'failed' }));
      c.stdin!.write(`${JSON.stringify({ goal: words, hint: hintFor(careFor(words)) || movementHint(words) })}\n`);
    }).catch(() => end({ error: 'failed' }));
  });
  clearTimeout(timer);
  // Cast because TypeScript does not see that the callbacks above set them.
  const c = child as ChildProcess | null, draft = last as RawPath | null;
  if (c && alive(c)) c.kill();
  if (open === take) warmPath();

  try {
    // Too late, but the skills were already chosen: finish the path the player has been watching.
    const raw = answer.done ?? ((draft?.skills?.length ?? 0) >= 3 ? draft : null);
    const path = raw && buildPath(raw, words, id, true, 'on-device-ai', undefined, saw)?.path;
    if (path) return path;
  } catch { /* It did not pass the checks. */ }
  return saved(answer.error && answer.error in NOTES ? answer.error : 'failed');
}

/** For api.ts. `ask` is the body of the request, from anyone. */
export async function writePath(ask: unknown, onPart: (soFar: unknown) => void, signal: AbortSignal): Promise<unknown> {
  const goal = (ask as { goal?: unknown } | null)?.goal;
  if (typeof goal !== 'string') throw new Error('bad-request');
  // Both start at once. Apple's answer waits in case Astra has none, so nobody waits longer than before.
  const saw = readSaw((ask as { saw?: unknown }).saw);
  const words = tidyGoal(goal), local = planPath(goal, () => {}, signal, undefined, undefined, saw), raw = words ? await chooseWithCodex(words, 9000, signal, saw) : null;
  try { const path = raw && buildPath(raw, words, newId(), true, 'codex', undefined, saw)?.path; if (path) return path; } catch { /* It did not pass the checks. */ }
  const path = await local; onPart(path); return path;
}
