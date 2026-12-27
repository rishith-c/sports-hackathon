// The phone's own code (mobile/src/coach/coach.ts) talking to the real server, with a stand-in for Astra.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { hostOf, jumpHeader, makeCoach } from '../../mobile/src/coach/coach.ts';
import { makeServer, readJob } from '../server.js';

const NOTE = { good: 'a', fix: 'b', why: 'c', cue: 'd', moments: [{ t: 5, text: 'e' }], clear: true };
const FILM = Buffer.concat([Buffer.from('\0\0\0\u0018ftypmp42'), Buffer.alloc(5000)]);
const CLIP = {
  exercise: 'broadjump', video: 'film', takeoff: 2170, top: 2400, land: 2680, heightError: null, frames: [{ t: 1000 }, { t: 4000 }],
  rep: { n: 1, start: 1500, bottom: 1900, end: 3000, heightCm: 31.2, distanceCm: null, flightMs: 510 },
};
let server, host, work, state, size, coach;
const kept = new Map();
const phone = {
  size: () => size,
  upload: async (_uri, url, headers, onPart, signal) => {
    onPart(0.5); onPart(1);
    const r = await fetch(url, { method: 'POST', headers, body: FILM, signal });
    return { status: r.status, body: await r.text() };
  },
  store: { getItem: async (k) => kept.get(k) ?? null, setItem: async (k, v) => kept.set(k, v), removeItem: async (k) => kept.delete(k) },
};
const send = (clip = CLIP, onState = () => {}) => new Promise((done) => {
  const all = [];
  coach.send(clip, 'jump further', (s) => { all.push(s); onState(s); if (['note', 'none', 'cancelled'].includes(s.k)) done(all); });
});
const start = async (code = '123456') => {
  server = makeServer({ code, work: (...a) => work(...a), state: async () => state, log: () => {} });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  host = `127.0.0.1:${server.address().port}`;
};
before(() => start());
after(() => server.close());
beforeEach(() => { kept.clear(); work = async () => NOTE; state = 'ready'; size = 5000; coach = makeCoach(phone); });

test('pairs, remembers the Mac, sends a film, gets a note', async () => {
  assert.equal(await coach.paired(), null);
  assert.deepEqual(await coach.pair(`http://${host}/`, '123 456'), { ok: true });
  assert.equal(await makeCoach(phone).paired(), host);
  let job;
  work = async (_film, j) => { job = j; return NOTE; };
  const all = await send();
  assert.deepEqual(all.map((s) => s.k), ['sending', 'sending', 'watching', 'note']);
  assert.deepEqual(all.at(-1).note, NOTE);
  assert.deepEqual(job, { exercise: 'broadjump', goal: 'jump further', times: { bottom: 900, takeoff: 1170, top: 1400, land: 1680 }, numbers: { heightCm: 31.2, flightMs: 510 } });
});

test('says why pairing did not work', async () => {
  assert.equal((await coach.pair('not an address!', '123456')).why, 'bad-address');
  assert.equal((await coach.pair(host, '12345')).why, 'bad-code');
  assert.equal((await coach.pair(host, '000000')).why, 'wrong-code');
  assert.equal(await coach.paired(), null);
});

test('says why there is no note', async () => {
  const why = async (clip) => (await send(clip)).at(-1).why;
  assert.equal(await why(), 'not-paired');
  await coach.pair(host, '123456');
  assert.equal(await why({ ...CLIP, video: null }), 'no-film');
  size = 21 * 1024 * 1024;
  assert.equal(await why(), 'too-big');
  size = 5000;
  work = async () => { throw new Error('no'); };
  assert.equal(await why(), 'failed');
  work = async () => ({ good: 1 });
  assert.equal(await why(), 'failed');
  kept.set('somatic.coach', JSON.stringify({ address: host, code: '000000' }));
  assert.equal(await why(), 'wrong-code');
  kept.set('somatic.coach', JSON.stringify({ address: '127.0.0.1:9', code: '123456' }));
  assert.equal(await why(), 'no-server');
});

test('cancel ends at once, stops the work on the Mac, and says it only once', async () => {
  await coach.pair(host, '123456');
  let ended;
  const stopped = new Promise((r) => { ended = r; });
  work = (_f, _j, signal) => new Promise((_, no) => { signal.addEventListener('abort', () => { ended(true); no(signal.reason); }); setTimeout(coach.cancel, 20); });
  const all = await send();
  assert.equal(all.filter((s) => s.k === 'cancelled').length, 1);
  assert.equal(await stopped, true);
});

test('a new film cancels the one before', async () => {
  await coach.pair(host, '123456');
  work = () => new Promise((r) => setTimeout(() => r(NOTE), 60));
  const first = send(), second = send();
  assert.equal((await first).at(-1).k, 'cancelled');
  assert.equal((await second).at(-1).k, 'note');
});

test('any goal travels: accents, emoji, line breaks', () => {
  const h = jumpHeader(CLIP, 'Más lejos 🦘\n"ya"');
  assert.ok(/^[\x20-\x7e]*$/.test(h));
  assert.equal(readJob(h).goal, 'Más lejos 🦘 "ya"');
});

test('reads addresses the way people type them', () => {
  assert.equal(hostOf(' 172.20.10.2 '), '172.20.10.2:8791');
  assert.equal(hostOf('My-Mac.local'), 'my-mac.local:8791');
  assert.equal(hostOf('http://10.0.0.5:9000/'), '10.0.0.5:9000');
  assert.equal(hostOf('evil.com/path'), null);
});
