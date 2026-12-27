import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { MOVES } from '../../src/moves';

/** Fills in a small form with Apple's model on this Mac. Nothing leaves the computer. */

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** Compiles the helper on first use, which takes a few seconds. */
async function build(): Promise<string> {
  const source = here('./apple.swift'), version = createHash('sha256').update(readFileSync(source)).digest('hex').slice(0, 12);
  const dir = here('../../node_modules/.cache/somatic/'), program = `${dir}talk-${version}`;
  if (existsSync(program)) return program;
  mkdirSync(dir, { recursive: true });
  await promisify(execFile)('swiftc', ['-O', '-swift-version', '5', source, '-o', `${program}.${process.pid}`]);
  renameSync(`${program}.${process.pid}`, program);
  return program;
}

let built: Promise<string> | undefined;
/** For warming up. */
export const buildApple = () => built ??= build();

/** One question, in a program of its own that ends with the answer. */
export async function askApple(instructions: string, question: string, signal: AbortSignal): Promise<string> {
  const program = await buildApple();
  signal.throwIfAborted();
  const child: ChildProcess = spawn(program, { stdio: ['pipe', 'pipe', 'ignore'] });
  const stop = () => child.kill();
  signal.addEventListener('abort', stop, { once: true });
  try {
    return await new Promise<string>((resolve, reject) => {
      child.on('error', reject);
      child.stdin!.on('error', () => {});
      createInterface({ input: child.stdout! }).on('line', (line) => {
        try {
          const said = JSON.parse(line) as { done?: string; error?: string };
          if (said.done) resolve(said.done); else reject(new Error(`apple: ${said.error}`));
        } catch (e) { reject(e as Error); }
      }).on('close', () => reject(new Error('apple stopped')));
      child.stdin!.end(`${JSON.stringify({ instructions, question, ids: Object.keys(MOVES) })}\n`);
    });
  } finally { signal.removeEventListener('abort', stop); child.kill(); }
}
