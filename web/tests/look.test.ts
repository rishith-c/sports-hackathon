// @vitest-environment node
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { api, type Parts } from '../server/api';
import { readSheets, sizeOf } from '../server/look';

const NOTE = { good: 'a', fix: 'b', why: 'c', drill: 'e', cue: 'd', say: 'f', better: 'first' as const, moments: [], clear: true };
/** The parts of a JPEG that are looked at, with this size in it. */
const jpeg = (w = 1560, h = 967, bytes = 4000) => {
  const b = Buffer.alloc(bytes);
  b.writeUInt16BE(0xffd8, 0);
  b.writeUInt16BE(0xffe0, 2); b.writeUInt16BE(16, 4);
  b.writeUInt16BE(0xffc0, 20); b.writeUInt16BE(17, 22); b[24] = 8; b.writeUInt16BE(h, 25); b.writeUInt16BE(w, 27);
  b.writeUInt16BE(0xffd9, bytes - 2);
  return b.toString('base64');
};
const sheet = (from = 0, n = 12, j = jpeg()) => ({ jpeg: j, pictures: Array.from({ length: n }, (_, i) => ({ t: from + i * 50 })) });
const job = { exercise: 'broadjump', goal: 'jump further', times: {}, numbers: {} };

let server: Server, base = '', look: NonNullable<Parts['look']>, state: 'ready' | 'no-ffmpeg' | 'signed-out' = 'ready';
beforeAll(async () => {
  const handle = () => api({ look: (...a) => look(...a), state: async () => state, log: () => {} });
  server = createServer((req, res) => void handle()(req, res, () => res.end('vite')));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });
const post = (body: unknown, origin = `http://${base}`) => new Promise<{ status: number; lines: any[] }>((resolve, reject) => {
  const req = request(`http://${base}/api/look`, { method: 'POST', headers: { origin, 'content-type': 'application/json' } }, (res) => {
    let text = '';
    res.on('data', (b) => { text += b; }).on('end', () => resolve({ status: res.statusCode!, lines: text.trim().split('\n').map((l) => JSON.parse(l)) }));
  });
  req.on('error', reject);
  req.end(typeof body === 'string' ? body : JSON.stringify(body));
});

it('takes sheets instead of a film: the fix first, then the note', async () => {
  let got: any[] = [];
  look = async (j, sheets, onFix) => { got = [j, sheets]; onFix('b'); return NOTE; };
  expect(await post({ job, sheets: [sheet(), sheet(600)] })).toEqual({ status: 200, lines: [{ fix: 'b' }, { note: NOTE }] });
  expect(got[0].exercise).toBe('broadjump');
  expect(got[1].map((s: any) => [s.jpeg.length, s.pictures.length])).toEqual([[4000, 12], [4000, 12]]);
});

it('works on a Mac without ffmpeg, and not without the sign-in', async () => {
  look = async () => NOTE;
  state = 'no-ffmpeg'; expect((await post({ job, sheets: [sheet()] })).status).toBe(200);
  state = 'signed-out'; expect((await post({ job, sheets: [sheet()] })).lines[0].why).toBe('astra-off');
  state = 'ready';
});

it('refuses what is no picture, too much of it, and other pages', async () => {
  let asked = 0;
  look = async () => { asked++; return NOTE; };
  const bad = [{ job, sheets: [] }, { job, sheets: [1, 2, 3, 4].map((i) => sheet(i * 600)) }, { job, sheets: [sheet(0, 13)] }, { job, sheets: [sheet(), sheet()] },
    { job, sheets: [sheet(0, 2, Buffer.alloc(5000, 1).toString('base64'))] }, { job, sheets: [sheet(0, 2, '../../etc/passwd')] }, { job: { exercise: 'x' }, sheets: [sheet()] }, { sheets: [sheet()] }, '{', 'null'];
  for (const b of bad) expect((await post(b)).status, JSON.stringify(b).slice(0, 80)).toBe(400);
  expect((await post({ job, sheets: [sheet(0, 2, jpeg(4000, 900))] })).status).toBe(413);
  expect((await post({ job, sheets: [sheet(0, 12, jpeg(100, 100, 500_000))] })).status).toBe(413);
  expect((await post({ job, sheets: [sheet()] }, 'https://evil.example')).status).toBe(403);
  expect(asked).toBe(0);
});

it('reads the size out of the picture, also behind other parts', () => {
  expect(sizeOf(Buffer.from(jpeg(320, 200), 'base64'))).toEqual({ w: 320, h: 200 });
  expect(() => readSheets('x')).toThrow('bad-request');
});

it('lets a set take minutes, and fast punches overlap', () => {
  const two = (a: number, b: number) => [{ jpeg: jpeg(), pictures: [{ t: a }, { t: b }, { t: 170_000 }] }];
  expect(readSheets(two(300, 200), true)[0].pictures[1].t).toBe(200);
  expect(() => readSheets(two(300, 200))).toThrow('bad-request');
  expect(() => readSheets(two(200, 300))).toThrow('bad-request');
  expect(() => readSheets(two(-5, 300), true)).toThrow('bad-request');
});
