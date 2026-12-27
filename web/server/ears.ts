import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import type { IncomingMessage, Server } from 'node:http';
import { createRequire } from 'node:module';
import type { Duplex } from 'node:stream';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { fromOurPage } from './api';

/**
 * The microphone of our own page in, text out, over a WebSocket at /api/ears. One small Mac program (ears/ears.swift) runs for as
 * long as a page listens. The sound goes from the page to that program and nowhere else, and nobody keeps it.
 */

/** The part of ws that is used here. The package has no types of its own. */
interface Socket {
  on(event: 'message', cb: (data: Buffer, binary: boolean) => void): void;
  on(event: 'close' | 'error', cb: () => void): void;
  send(text: string): void;
  close(): void;
}
interface Sockets { handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, cb: (ws: Socket) => void): void }
const { WebSocketServer } = createRequire(import.meta.url)('ws') as { WebSocketServer: new (o: { noServer: true; maxPayload: number }) => Sockets };

export const EARS = '/api/ears';
/** Pages that can listen at the same time. A page that reloads can be here twice for a moment. */
const MOST = 3;

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
let built: Promise<string> | undefined;
/** Compiles the program on first use. */
export function buildEars(): Promise<string> {
  return built ??= (async () => {
    const source = here('./ears/ears.swift');
    const dir = here('../node_modules/.cache/somatic/'), program = `${dir}ears-${createHash('sha256').update(readFileSync(source)).digest('hex').slice(0, 12)}`;
    if (existsSync(program)) return program;
    mkdirSync(dir, { recursive: true });
    const draft = `${program}.${randomUUID()}`;
    await promisify(execFile)('swiftc', ['-O', '-swift-version', '5', '-parse-as-library', source, '-o', draft]);
    renameSync(draft, program);
    return program;
  })().catch((e) => { built = undefined; throw e; });
}

/** Adds the ears to a server. Gives back a function that stops them all. */
export function listenOn(server: Pick<Server, 'on' | 'off'>, open: () => Promise<string> = buildEars): () => void {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  const programs = new Set<ChildProcess>();
  let pages = 0;

  const upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    // Every other address belongs to somebody else, such as Vite's own socket.
    if (req.url?.split('?')[0] !== EARS) return;
    // A socket has no protection of its own against other websites, so the page has to say who it is.
    if (!req.headers.origin || !fromOurPage(req) || pages >= MOST) {
      socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n');
      return;
    }
    pages++;
    socket.once('close', () => { pages--; });
    sockets.handleUpgrade(req, socket, head, serve);
  };

  const serve = (ws: Socket) => {
    let program: ChildProcess | undefined, gone = false;
    const stop = () => { gone = true; program?.kill('SIGKILL'); };
    ws.on('close', stop);
    ws.on('error', stop);
    const fail = (why: string) => { if (!gone) { ws.send(JSON.stringify({ missing: why })); ws.close(); } };
    // The page waits for "ready" before it sends sound. Half a sample would turn the rest into noise.
    ws.on('message', (sound, binary) => { if (binary && sound.length % 2 === 0) program?.stdin!.write(sound); });
    open().then((path) => {
      if (gone) return;
      const p = program = spawn(path, { stdio: ['pipe', 'pipe', 'ignore'] });
      programs.add(p);
      p.on('error', () => fail('The listening program did not start.'));
      p.on('close', () => { programs.delete(p); fail('The listening program stopped.'); });
      p.stdin!.on('error', () => {});
      createInterface({ input: p.stdout! }).on('line', (line) => { if (!gone) ws.send(line); });
    }, (e: Error) => {
      console.warn(`[ears] The Mac helper did not compile.\n${e.message.slice(0, 600)}`);
      fail('The listening program could not be made on this computer.');
    });
  };

  const stopAll = () => { server.off('upgrade', upgrade); for (const p of programs) p.kill('SIGKILL'); };
  server.on('upgrade', upgrade);
  server.on('close', stopAll);
  // A server that is cut off must not leave a program behind. It would also stop by itself, because its stdin closes.
  return stopAll;
}
