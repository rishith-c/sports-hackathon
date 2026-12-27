import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { FootJumps } from '../src/air/foot';
import { madeUpFoot } from '../src/air/madeup-foot';
import { DoubleTap } from '../src/head';
import { api } from '../server/api';
import { captionFor, type Known } from '../src/ui/pods';

const known = (k: Partial<Known> = {}): Known => ({ reach: true, spot: 'foot', off: true, felt: false, foot: 'ready', jump: null, blind: false, opening: 'no', ...k });

it('says the one thing to do now, for the foot and for the fist', () => {
  expect(captionFor('no-bridge', known())).toMatchObject({ title: 'Start your AirPods', go: 'start' });
  expect(captionFor('no-bridge', known({ opening: 'failed' })).lead).toContain('did not open');
  expect(captionFor('no-bridge', known({ reach: false })).go).toBeUndefined();
  for (const status of ['paused', 'moving'] as const) expect(captionFor(status, known({ off: false }))).toMatchObject({ title: 'Turn off Automatic Ear Detection', go: 'off' });
  expect(captionFor('paused', known()).note).toContain('Automatic Ear Detection');
  expect(captionFor('moving', known({ spot: 'ears', off: false })).title).toBe('Tap it twice');
  expect(captionFor('paused', known({ spot: 'ears' })).title).toBe('Put them in your ears');
  expect(captionFor('moving', known()).title).toBe('Stamp twice');
  expect(captionFor('moving', known({ spot: 'wrist' })).title).toBe('Punch twice');
  expect(captionFor('moving', known({ felt: true })).title).toBe('Jump once');
  // Two stamps leave the foot in 'landed'. That is not a jump.
  expect(captionFor('moving', known({ felt: true, foot: 'landed' }))).toMatchObject({ title: 'Jump once', go: 'play' });
  expect(captionFor('moving', known({ spot: 'wrist', felt: true }))).toMatchObject({ title: 'Ready to box', go: 'play' });
  expect(captionFor('moving', known({ felt: true, blind: true })).lead).toContain('no direction');
});

it('a made-up jump at 25 readings a second gives its time in the air, and is not two stamps', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const foot = new FootJumps({ madeUp: true }), found = madeUpFoot({}, { seed }).map((s) => foot.push(s)).filter((j) => j !== null);
    expect(found).toHaveLength(1);
    const { value, off } = found[0].airMs!;
    expect(Math.abs(value - 440)).toBeLessThanOrEqual(off);
    expect(captionFor('moving', known({ felt: true, foot: 'stand still', jump: found[0] })).title).toBe(`${(value / 1000).toFixed(2)} s in the air`);
  }
  const taps = DoubleTap.stamps();
  expect(madeUpFoot({}, { seed: 1 }).filter((s) => taps.feel(s)).length).toBeLessThanOrEqual(1);
});

it('only our own page can open the Mac app, and nothing it sends gets through', async () => {
  const opened: unknown[][] = [];
  const handle = api({ bridge: async (...a: unknown[]) => { opened.push(a); }, state: async () => 'ready', log: () => {} });
  const server = createServer((req, res) => void handle(req, res, () => res.end()));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  const ask = (method: string, headers: Record<string, string>) => new Promise<number>((done, no) => { const q = request(`http://${base}/api/airpods?app=/bin/sh`, { method, headers }, (r) => { r.resume(); done(r.statusCode!); }); q.on('error', no); q.end(method === 'POST' ? 'open something else' : undefined); });
  try {
    expect(await ask('POST', { origin: 'https://example.com' })).toBe(403);
    expect(await ask('POST', {})).toBe(403);
    expect(await ask('GET', {})).toBe(400);
    expect(opened).toEqual([]);
    expect(await ask('POST', { origin: `http://${base}` })).toBe(200);
    expect(opened).toEqual([[]]);
  } finally { server.close(); }
});
