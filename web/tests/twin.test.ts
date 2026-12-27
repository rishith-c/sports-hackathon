// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { readMoments, twin } from '../server/body';
import { madeUpJump } from '../src/cloud/moves';
import { FAKE_JUMPS } from '../src/fixtures';
import { join, momentsOf, type BodyFilm } from '../src/twin';
import { J, type PoseFrame } from '../src/types';

const START = 500, WIDE = 16 / 9, clip = madeUpJump('broadjump', FAKE_JUMPS[0]);
const JOINTS = ['leftShoulder', 'rightShoulder', 'leftWrist', 'rightWrist', 'leftHip', 'rightHip', 'leftKnee', 'rightKnee', 'leftAnkle', 'rightAnkle'] as const;
/** The made-up jump as a camera at the side sees it, in picture heights. */
const frames: PoseFrame[] = clip.frames.filter((_, i) => i % 4 === 0).map((f) => ({ ...f, t: f.t + START, picture: Array.from({ length: 33 }, (_, i) => [f.joints[i * 3] * 0.3 + 0.5, 0.9 - f.joints[i * 3 + 1] * 0.3, 1]).flat() }));
/** The same jump as Apple sees it: `late` ms ahead of the tracked frames, and moved to one side. */
const apple = (late: number, list = frames, aside = 0): BodyFilm => ({
  width: 1280, height: 720, ms: {}, cutouts: [{ what: 'top', t: 900, png: 'iVBORw', box: [0.1, 0.2, 0.3, 0.4] }],
  flat: list.map((f) => ({ t: f.t - START - late, points: Object.fromEntries(JOINTS.map((n) => [n, [f.picture![J[n] * 3] / WIDE + aside, f.picture![J[n] * 3 + 1], 0.9]])) })),
});

it('measures how far the tracked frames trail the film', () => {
  for (const late of [0, 30, -20]) expect(join(frames, apple(late), START)!.late).toBe(late);
});

it('does not guess the delay of a player who stands still, or without places in the picture', () => {
  const still = frames.map((f) => ({ ...f, picture: frames[0].picture }));
  expect(join(still, apple(0, still), START)!.late).toBeNull();
  expect(join(frames.map((f) => ({ ...f, picture: undefined })), apple(0), START)!.late).toBeNull();
});

it('gives nothing when Apple followed somebody else, or found nobody', () => {
  expect(join(frames, apple(0, frames, 0.3), START)).toBeNull();
  expect(join(frames, { ...apple(0), cutouts: [] }, START)).toBeNull();
});

it('puts the cut-outs on the clock of the page', () => {
  expect(join(frames, apple(0), START)!.cutouts).toEqual([{ what: 'top', t: 900 + START, url: 'data:image/png;base64,iVBORw', box: [0.1, 0.2, 0.3, 0.4] }]);
});

it('reads only the moments it knows', () => {
  expect(readMoments(JSON.stringify(momentsOf({ ...clip, rep: { ...clip.rep, start: -50, bottom: 1000.4 } }, 0)))).toEqual({ dip: 1000, takeoff: 1320, top: Math.round(clip.top), land: 1820 });
  expect(readMoments('{"top":5,"x":1,"land":"1; rm"}')).toEqual({ top: 5 });
  for (const bad of [undefined, 'no', '1'.repeat(500)]) expect(() => readMoments(bad)).toThrow('bad-request');
});

const mac = process.platform === 'darwin';
it.runIf(mac)('refuses something that is not a film, and leaves no folder behind', async () => {
  const before = readdirSync(tmpdir()).filter((f) => f.startsWith('somatic-coach-body-'));
  await expect(twin(Buffer.from('not a film'), {}, new AbortController().signal)).rejects.toThrow('bad-request');
  expect(readdirSync(tmpdir()).filter((f) => f.startsWith('somatic-coach-body-'))).toEqual(before);
}, 60_000);

// A real film: TWIN_FILM=/path/to/jump.mp4 npx vitest run tests/twin.test.ts
const film = process.env.TWIN_FILM ?? '';
it.runIf(existsSync(film))('reads a real film', async () => {
  const bytes = readFileSync(film), began = Date.now();
  const a = await twin(bytes, { stand: 300, dip: 1500, takeoff: 1950, top: 2200, land: 2500 }, new AbortController().signal);
  console.log(`${Date.now() - began} ms`, a.ms, `${a.flat.length} pictures, ${a.cutouts.length} cut-outs`);
  expect(a.cutouts.length).toBe(5);
}, 60_000);
