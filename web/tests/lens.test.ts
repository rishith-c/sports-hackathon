import { expect, it } from 'vitest';
import { J, type PoseFrame } from '../src/types';
import { layout, look, pack, Spring, Track } from '../src/ui/lens';

/** A player side on to the camera, in picture heights: 0.6 tall, feet at 0.85. */
function player(change: (p: number[][]) => void = () => {}): number[] {
  const p = Array.from({ length: 33 }, () => [0.8, 0.3, 0.95]);
  const put = (i: number, x: number, y: number) => { p[i] = [x, y, 0.95]; p[i + 1] = [x + 0.01, y, 0.95]; };
  p[J.nose] = [0.84, 0.28, 0.95];
  put(J.leftEar, 0.8, 0.27); put(J.leftShoulder, 0.8, 0.36); put(J.leftHip, 0.8, 0.54); put(J.leftKnee, 0.81, 0.69); put(J.leftAnkle, 0.8, 0.82); put(J.leftHeel, 0.79, 0.84); put(J.leftFoot, 0.86, 0.85);
  change(p);
  return p.flat();
}
const all = (p: number[][], f: (q: number[]) => void) => p.forEach(f), WIDE = 16 / 9;
const frame: PoseFrame = { t: 0, joints: new Array(99).fill(0), footHeight: 0 };

it('locks on to a whole player and says the one thing to change', () => {
  expect(look(player(), WIDE, 0.4)).toEqual({ seen: true, word: null });
  expect(look(null, WIDE, 0.4)).toEqual({ seen: false, word: 'Step into the picture' });
  expect(look(null, WIDE, 0.05).word).toBe('It is too dark, turn on a light');
  expect(look(player((p) => all(p, (q) => { q[1] += 0.2; })), WIDE, 0.4).word).toBe('Show me your feet, step back a little');
  const turned = player((p) => { p[J.leftShoulder][0] = 0.73; p[J.rightShoulder][0] = 0.88; });
  expect(look(turned, WIDE, 0.4).word).toBe('Turn your side to the camera');
  expect(look(turned, WIDE, 0.4, false).word).toBeNull();
  expect(look(player((p) => all(p, (q) => { q[2] = 0.2; })), WIDE, 0.4).seen).toBe(false);
});

it('asks a boxer at the laptop only for the shoulders and arms', () => {
  // The hips and legs are under the table: out of the picture, and only guessed.
  const desk = (change: (p: number[][]) => void = () => {}) => player((p) => { for (let i = J.leftHip; i < 33; i++) p[i] = [0.8, 1.3, 0.1]; p[J.leftElbow] = p[J.rightElbow] = [0.7, 0.6, 0.95]; p[J.leftWrist] = p[J.rightWrist] = [0.8, 0.4, 0.95]; change(p); });
  const arms = (p: number[]) => look(p, WIDE, 0.4, false, false, 'arms');
  expect(arms(desk())).toEqual({ seen: true, word: null });
  expect(look(desk(), WIDE, 0.4, false).word).not.toBeNull();
  // One hand is enough: from the side the other one hides.
  expect(arms(desk((p) => { p[J.leftWrist] = [0.8, 1.2, 0.2]; })).word).toBeNull();
  expect(arms(desk((p) => { p[J.leftWrist] = p[J.rightWrist] = [0.8, 1.2, 0.2]; })).word).toBe('Show me your hands, step back a little');
  expect(arms(desk((p) => { p[J.leftShoulder][0] = p[J.rightShoulder][0] = 0.01; })).word).toBe('Come closer to the middle');
});

it('keeps a player it has when the tracker is less sure for a moment', () => {
  const blurred = player((p) => all(p, (q) => { q[2] = 0.4; }));
  expect(look(blurred, WIDE, 0.4).seen).toBe(false);
  expect(look(blurred, WIDE, 0.4, true, true).seen).toBe(true);
});

it('never calls a joint outside the picture seen', () => {
  const v = pack(frame, player((p) => { p[J.leftFoot][1] = 1.04; p[J.leftWrist][0] = -0.1; }), WIDE);
  expect(v[J.leftFoot * 3 + 2]).toBe(0);
  expect(v[J.leftWrist * 3 + 2]).toBe(0);
  expect(v[J.leftKnee * 3 + 2]).toBeCloseTo(0.95);
});

it('holds a still point still and stays on a fast one', () => {
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.008;
  const at = (t: number) => (t < 2000 ? 0.5 : 0.5 + ((t - 2000) / 1000) * 1.5), track = new Track(), still: number[] = [], raw: number[] = [];
  let worst = 0;
  for (let t = 0; t <= 2600; t += 1000 / 30) {
    const x = at(t) + noise();
    track.push(t, pack(frame, player((p) => all(p, (q) => { q[0] = x; })), WIDE));
    // The picture on show is one picture behind the newest points.
    const shown = t - 1000 / 30, v = track.at(shown);
    if (!v || shown < 300) continue;
    if (shown < 1800) { still.push(v[0]); raw.push(x); }
    if (shown > 2100) worst = Math.max(worst, Math.abs(v[0] - at(shown)));
  }
  const shake = (a: number[]) => Math.sqrt(a.slice(1).reduce((s, v, i) => s + (v - a[i]) ** 2, 0) / (a.length - 1));
  expect(shake(still)).toBeLessThan(shake(raw) * 0.4);
  expect(worst).toBeLessThan(0.006);
});

it('gives no points for a moment nobody was tracked', () => {
  const track = new Track();
  track.push(1000, pack(frame, player(), WIDE));
  expect(track.at(1010)).not.toBeNull();
  expect(track.at(1400)).toBeNull();
});

it('fits the picture in the window in every shape', () => {
  for (const [W, H] of [[1440, 900], [1728, 1080], [1024, 700]]) for (const aspect of [16 / 9, 4 / 3, 1, 9 / 16]) for (const size of ['big', 'small'] as const) for (const closer of [false, true]) {
    const r = layout(size, W, H, aspect, closer);
    expect(r.w / r.h).toBeCloseTo(aspect, 5);
    expect(Math.min(r.x, r.y, W - r.x - r.w, H - r.y - r.h)).toBeGreaterThan(15);
  }
});

it('glides without a jump when its goal changes on the way', () => {
  const s = new Spring(0, 0.78, 0.84);
  s.to = 100;
  let last = 0, step = 0;
  for (let i = 0; i < 90; i++) { if (i === 12) s.to = 40; const x = s.step(1 / 60); step = Math.max(step, Math.abs(x - last)); last = x; }
  expect(step).toBeLessThan(12);
  expect(last).toBeCloseTo(40, 0);
});
