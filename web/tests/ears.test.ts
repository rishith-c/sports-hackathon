// @vitest-environment node
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { listenOn } from '../server/ears';
import { Commands, commandIn } from '../src/commands';
import { BLOCK, END, Gate } from '../src/ears';

const { WebSocket: Ws } = createRequire(import.meta.url)('ws') as { WebSocket: new (url: string, o: { origin?: string }) => any };
const dir = mkdtempSync(join(tmpdir(), 'ears-test-')), program = join(dir, 'program');
let server: Server, base = '';
beforeAll(async () => {
  // Stands in for the Mac program: it is ready, and hears "Stop." when any sound comes.
  writeFileSync(program, '#!/bin/sh\necho \'{"ready":true}\'\nhead -c 2 >/dev/null\necho \'{"text":"Stop.","final":true}\'\ncat >/dev/null\n');
  chmodSync(program, 0o755);
  server = createServer((_, res) => res.end('vite'));
  listenOn(server, async () => program);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });

it('gives sound to the program and its words to our page only', async () => {
  const said: string[] = [], ws = new Ws(`ws://${base}/api/ears`, { origin: `http://${base}` });
  await new Promise<void>((done) => ws.on('message', (m: Buffer) => { said.push(String(m)); if (said.length === 1) ws.send(Buffer.alloc(640)); else done(); }));
  expect(said).toEqual(['{"ready":true}', '{"text":"Stop.","final":true}']);
  ws.close();
  for (const origin of ['https://evil.example', undefined]) {
    const bad = new Ws(`ws://${base}/api/ears`, { origin });
    expect(await new Promise((r) => { bad.on('error', (e: Error) => r(e.message)); bad.on('open', () => r('open')); })).toContain('403');
  }
});

/** Loudness from 0 to 1 for a number of milliseconds, as noise. */
function hear(...parts: [ms: number, loud: number][]) {
  const out: { at: number; end: boolean }[] = [];
  let at = 0;
  const gate = new Gate((p) => out.push({ at, end: p[0] === END }));
  for (const [ms, loud] of parts) for (let t = 0; t < ms; t += 20) { at += 20; gate.push(Float32Array.from({ length: BLOCK }, () => (Math.random() * 2 - 1) * loud)); }
  return { ends: out.filter((o) => o.end).map((o) => o.at), sent: out.filter((o) => !o.end).length };
}

it('cuts out what is said, soon after it ends', () => {
  const { ends } = hear([3000, 0.002], [500, 0.1], [1500, 0.002]);
  expect(ends).toHaveLength(1);
  expect(ends[0] - 3500).toBeLessThan(400);
  // A click is over again at once. A quiet room and a fan are not speech.
  expect(hear([3000, 0.002], [20, 0.02], [1000, 0.002]).sent).toBeLessThan(40);
  expect(hear([5000, 0.002]).sent).toBe(0);
  expect(hear([5000, 0.05]).sent).toBe(0);
});

it('keeps a long sentence with a pause in one piece, and hears the next one', () => {
  expect(hear([3000, 0.002], [2000, 0.1], [400, 0.002], [1500, 0.1], [1000, 0.002], [400, 0.1], [1000, 0.002]).ends).toHaveLength(2);
});

it('knows a command only when nothing else was said', () => {
  expect(['Start.', 'Okay, start please!', 'How was that?', 'One more time.', 'Go back.', 'Louder!'].map(commandIn)).toEqual(['start', 'start', 'how', 'again', 'back', 'louder']);
  for (const no of ['Stop signs are red.', 'I want to start over there', 'The bus stop', 'No.', 'Hold still.', 'please', '']) expect(commandIn(no), no).toBeNull();
});

it('does commands at once, asks whole sentences, and lets our own voice start nothing', () => {
  vi.useFakeTimers();
  const did: string[] = [], c = new Commands({ do: (x) => did.push(x), ask: (x) => did.push(`ask ${x}`) });
  c.heard('Again.', true);
  expect(did).toEqual(['again']);
  c.heard('I think we should', true);
  vi.advanceTimersByTime(400);
  c.heard('Stop.', true);
  vi.advanceTimersByTime(1000);
  expect(did).toEqual(['again', 'ask I think we should Stop.']);
  for (const t of ['Again.', 'Go.', 'Hold still.', 'Bend your knees more.', 'Stop.']) c.heard(t, true, true);
  vi.advanceTimersByTime(1000);
  expect(did.slice(2)).toEqual(['stop']);
  vi.useRealTimers();
});
