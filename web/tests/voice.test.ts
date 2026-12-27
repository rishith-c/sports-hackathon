import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../server/api';
import { finish, readLine } from '../server/voice';

describe('a line for the voice', () => {
  it('is plain words on one line', () => {
    expect(readLine({ text: ' Push your hips back.\n\nThen <|jump|> go. ' })).toBe('Push your hips back. Then jump go.');
  });
  it('is refused when it is empty, too long or no text', () => {
    for (const bad of [null, {}, { text: 5 }, { text: ' .. ' }, { text: 'go '.repeat(46) }, { text: 'a'.repeat(401) }]) expect(readLine(bad)).toBeNull();
    expect(readLine({ text: 'go '.repeat(45) })).not.toBeNull();
  });
});

describe('the sound', () => {
  const tone = (loud: number) => {
    // A second of quiet, half a second of sound, a second of quiet.
    const pcm = Buffer.alloc(60000 * 2);
    for (let i = 24000; i < 36000; i++) pcm.writeInt16LE(Math.round(Math.sin(i / 20) * loud), i * 2);
    return pcm;
  };
  it('loses its quiet ends, gets a WAV header with a length, and is as loud whatever came in', () => {
    const levels = [500, 20000].map((loud) => {
      const wav = finish(tone(loud)), n = (wav.length - 44) / 2;
      expect(wav.toString('latin1', 0, 4)).toBe('RIFF');
      expect(wav.readUInt32LE(40)).toBe(wav.length - 44);
      expect(n / 24000).toBeGreaterThan(0.5);
      expect(n / 24000).toBeLessThan(0.58);
      let top = 0;
      for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(wav.readInt16LE(44 + i * 2)));
      return top / 32768;
    });
    expect(levels[0]).toBeCloseTo(levels[1], 1);
    expect(Math.max(...levels)).toBeLessThan(0.86);
  });
  it('is an error when there is none', () => {
    expect(() => finish(Buffer.alloc(4800))).toThrow();
  });
});

describe('/api/say', () => {
  let server: Server;
  afterEach(() => { server.close(); });
  const open = async (say: (text: string) => Promise<Buffer>) => {
    const middle = api({ voice: { here: () => true, warm: vi.fn(), say }, log: () => {} });
    server = createServer((req, res) => void middle(req, res, () => res.end()));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  it('gives a WAV to our own page, and nothing to another one', async () => {
    const say = vi.fn(async () => Buffer.from('RIFF')), at = await open(say), ask = (origin: string, text = 'Go.') => fetch(`${at}/api/say`, { method: 'POST', headers: { origin }, body: JSON.stringify({ text }) });
    const answer = await ask(at);
    expect(answer.headers.get('content-type')).toBe('audio/wav');
    expect(await answer.text()).toBe('RIFF');
    expect((await ask('https://example.com')).status).toBe(403);
    expect((await ask(at, 'go '.repeat(60))).status).toBe(400);
    expect(say).toHaveBeenCalledTimes(1);
    expect(await (await fetch(`${at}/api/say`)).json()).toEqual({ ready: true });
  });
  it('says it plainly when the voice breaks', async () => {
    const at = await open(() => Promise.reject(new Error('the voice stopped')));
    expect((await fetch(`${at}/api/say`, { method: 'POST', headers: { origin: at }, body: '{"text":"Go."}' })).status).toBe(502);
  });
});
