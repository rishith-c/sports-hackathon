import { spawn } from 'node:child_process';

const running = new Set<() => void>();
/** Stops every program started with run(). For when the dev server itself stops. */
export const stopAll = () => { for (const kill of running) kill(); };

export interface RunOptions {
  cwd?: string;
  /** Goes in through stdin, so it never shows in this Mac's list of running programs. */
  input?: string;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
  /** Also give back what it wrote as errors. */
  errors?: boolean;
}

/** More than this from one program, in bytes, is a mistake. */
const MAX = 64e6;

/** Runs a program and gives back what it wrote. Kills it, and everything it started, when the signal fires. */
export function run(cmd: string, args: string[], { cwd, input, signal, env, errors }: RunOptions = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    // Its own process group, because codex is a script that starts the real program.
    const p = spawn(cmd, args, { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let size = 0;
    const kill = () => { try { process.kill(-p.pid!, 'SIGKILL'); } catch { /* already gone */ } };
    const over = () => { running.delete(kill); signal?.removeEventListener('abort', kill); };
    running.add(kill);
    signal?.addEventListener('abort', kill, { once: true });
    const keep = (b: Buffer) => { size += b.length; if (size > MAX) kill(); else out.push(b); };
    p.stdout.on('data', keep);
    if (errors) p.stderr.on('data', keep); else p.stderr.resume();
    p.on('error', (e) => { over(); reject(e); });
    p.on('close', (code) => {
      over();
      if (signal?.aborted) reject(signal.reason);
      else if (code !== 0) reject(new StoppedError(cmd, code));
      else resolve(Buffer.concat(out));
    });
    p.stdin.on('error', () => {});
    p.stdin.end(input ?? '');
  });
}

/** The program ran and gave up. */
export class StoppedError extends Error {
  constructor(cmd: string, code: number | null) { super(`${cmd} stopped with ${code}`); }
}
