// @vitest-environment node
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { api, type Parts } from '../server/api';

const WORDS = { clear: true, name: 'side kick, left leg', sure: 'sure' as const, fix: 'Turn your hip over further.', good: 'Your knee comes up first.' };
const jpeg = () => { const b = Buffer.alloc(4000); b.writeUInt16BE(0xffd8, 0); b.writeUInt16BE(0xffc0, 2); b.writeUInt16BE(17, 4); b[6] = 8; b.writeUInt16BE(900, 7); b.writeUInt16BE(1500, 9); b.writeUInt16BE(0xffd9, 3998); return b.toString('base64'); };
const ask = { hint: { name: 'kick', facts: ['left leg led'] }, sheets: [{ jpeg: jpeg(), pictures: [{ t: 0 }, { t: 80 }] }] };
let server: Server, base = '', any: NonNullable<Parts['any']>, state: 'ready' | 'signed-out' = 'ready';
beforeAll(async () => {
  // A new one each time, because it remembers the sign-in for a while.
  const handle = () => api({ any: (...a) => any(...a), state: async () => state, log: () => {} });
  server = createServer((req, res) => void handle()(req, res, () => res.end('vite')));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });
const post = (body: unknown, origin = `http://${base}`) => new Promise<{ status: number; lines: unknown[] }>((resolve, reject) => {
  const req = request(`http://${base}/api/anymove`, { method: 'POST', headers: { origin, 'content-type': 'application/json' } }, (res) => { let text = ''; res.on('data', (b) => { text += b; }).on('end', () => resolve({ status: res.statusCode!, lines: text.trim().split('\n').map((l) => JSON.parse(l)) })); });
  req.on('error', reject); req.end(typeof body === 'string' ? body : JSON.stringify(body));
});

it('gives the name first, and then all the words', async () => {
  let got: unknown;
  any = async (raw, onName) => { got = raw; onName(WORDS.name); return WORDS; };
  expect(await post(ask)).toEqual({ status: 200, lines: [{ name: WORDS.name }, { words: WORDS }] });
  expect(got).toEqual(ask);
});

it('asks nobody without pictures, without the sign-in, or from another page', async () => {
  let asked = 0;
  any = async () => { asked++; return WORDS; };
  for (const b of ['{', 'null', {}, { ...ask, sheets: [] }, { ...ask, sheets: [{ jpeg: '../../etc/passwd', pictures: [{ t: 0 }] }] }]) expect((await post(b)).status).toBe(400);
  state = 'signed-out'; expect((await post(ask)).status).toBe(503); state = 'ready';
  expect((await post(ask, 'https://evil.example')).status).toBe(403);
  expect(asked).toBe(0);
});
