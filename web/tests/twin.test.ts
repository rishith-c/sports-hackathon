// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { readMoments, twin } from '../server/body';
import { madeUpJump } from '../src/cloud/moves';
import { FAKE_JUMPS } from '../src/fixtures';
import { join, merge, momentsOf, type BodyFilm } from '../src/twin';
import { J, type PoseFrame } from '../src/types';

const START = 500, clip = madeUpJump('broadjump', FAKE_JUMPS[0]);
const frames = clip.frames.filter((_, i) => i % 4 === 0).map((f) => ({ ...f, t: f.t + START }));
const mid = (f: PoseFrame, a: number, b: number, k: number) => (f.joints[a * 3 + k] + f.joints[b * 3 + k]) / 2;
const DEEP = ['leftShoulder', 'rightShoulder', 'leftElbow', 'rightElbow', 'leftWrist', 'rightWrist', 'leftHip', 'rightHip', 'leftKnee', 'rightKnee', 'leftAnkle', 'rightAnkle'] as const;

/** The same jump the way Apple would tell it: another size, leaning, measured from the hips. */
function apple(list: PoseFrame[], tilt = 0.4, size = 1.2): BodyFilm {
  const c = Math.cos(tilt), s = Math.sin(tilt);
  return {
    width: 1280, height: 720, cutouts: [], ms: {},
    flat: list.map((f) => ({ t: f.t - START, points: { leftKnee: [0.4, 0.5, 0.9] } })),
    deep: list.filter((_, i) => i % 2 === 0).map((f) => ({ t: f.t - START, joints: Object.fromEntries(DEEP.map((n) => {
      const [x, y, z] = [0, 1, 2].map((k) => (f.joints[J[n] * 3 + k] - mid(f, J.leftHip, J.rightHip, k)) * size);
      return [n, [x, y * c - z * s, z * c + y * s, 0.5, 0.5]];
    })) })),
  };
}
/** Flat like a bad tracker: every depth at a third. */
const flat = frames.map((f) => ({ ...f, joints: f.joints.map((v, i) => (i % 3 === 2 ? v / 3 : v)) }));
const wide = (f: PoseFrame, a: number, b: number) => Math.hypot(...[0, 1, 2].map((k) => f.joints[a * 3 + k] - f.joints[b * 3 + k]));

it('takes the depth from Apple and keeps the time, the place and the height of the tracker', () => {
  const out = merge(flat, apple(frames), START)!;
  expect(out.map((f) => f.t)).toEqual(frames.map((f) => f.t));
  out.forEach((f, i) => {
    expect(mid(f, J.leftHip, J.rightHip, 0)).toBeCloseTo(mid(flat[i], J.leftHip, J.rightHip, 0), 5);
    const feet = [J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot].map((k) => f.joints[k * 3 + 1]);
    expect(Math.min(...feet)).toBeCloseTo(f.footHeight, 5);
    // The shoulders of a player seen from the side point straight at the camera.
    expect(Math.abs(f.joints[J.rightShoulder * 3 + 2] - f.joints[J.leftShoulder * 3 + 2]) / wide(f, J.leftShoulder, J.rightShoulder)).toBeGreaterThan(0.97);
  });
});

it('never changes the length of a bone', () => {
  const out = merge(flat, apple(frames), START)!;
  for (const [a, b] of [[J.leftHip, J.leftKnee], [J.rightKnee, J.rightAnkle], [J.leftShoulder, J.leftElbow], [J.rightElbow, J.rightWrist]]) {
    const l = out.map((f) => wide(f, a, b));
    expect(Math.max(...l) - Math.min(...l)).toBeLessThan(0.002);
  }
});

it('puts both feet on the floor of a player who stands', () => {
  const crooked = frames.map((f) => ({ ...f, joints: f.joints.map((v, i) => ([J.leftAnkle, J.leftHeel, J.leftFoot].some((k) => k * 3 + 1 === i) ? v + 0.04 : v)) }));
  const f = merge(crooked, apple(frames), START)![0], low = (l: number[]) => Math.min(...l.map((k) => f.joints[k * 3 + 1]));
  expect(low([J.leftHeel, J.leftFoot])).toBeCloseTo(0, 3);
  expect(low([J.rightHeel, J.rightFoot])).toBeCloseTo(0, 3);
});

it('leaves the tracker alone where Apple saw nobody, and gives up when it saw almost nothing', () => {
  const half = apple(frames);
  half.deep = half.deep.filter((d) => d.t < 1000);
  const f = merge(flat, half, START)!.at(-1)!, was = flat.at(-1)!;
  expect((f.joints[J.leftKnee * 3 + 2] - f.joints[J.leftHip * 3 + 2]) / wide(f, J.leftKnee, J.leftHip)).toBeCloseTo((was.joints[J.leftKnee * 3 + 2] - was.joints[J.leftHip * 3 + 2]) / wide(was, J.leftKnee, J.leftHip), 5);
  expect(merge(flat, { ...half, deep: half.deep.slice(0, 5) }, START)).toBeNull();
});

it('puts the joints in the picture and the cut-outs on the clock of the page', () => {
  const t = join(frames, { ...apple(frames), cutouts: [{ what: 'top', t: 900, png: 'iVBORw', box: [0.1, 0.2, 0.3, 0.4] }] }, START)!;
  expect(t.pictures[0].t).toBe(frames[0].t);
  expect(t.pictures[0].points.slice(J.leftKnee * 3, J.leftKnee * 3 + 3)).toEqual([0.4, 0.5, 0.9]);
  expect(t.cutouts[0]).toEqual({ what: 'top', t: 900 + START, url: 'data:image/png;base64,iVBORw', box: [0.1, 0.2, 0.3, 0.4] });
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
  console.log(`${Date.now() - began} ms`, a.ms, `${a.flat.length} in 2D, ${a.deep.length} in 3D, ${a.cutouts.length} cut-outs`);
  expect(a.deep.length).toBeGreaterThan(15);
}, 60_000);
